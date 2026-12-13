from __future__ import annotations

import asyncio
import contextlib
import json
import time
from pathlib import Path
from typing import Any, Dict, Optional

from fastapi import Depends, FastAPI, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.ext.asyncio import AsyncSession

from .auth import (
    authenticate_user,
    enroll_user_face,
    get_current_user,
    get_optional_user,
    issue_token,
    register_user,
    to_user_profile,
    verify_face_login,
)
from .config import DATABASE_URL, TOKEN_TTL_SECONDS
from .cv_auth import analyze_face_image, generate_demo_face_image
from .cv_vision import analyze_parking_frame
from .db import async_session_factory, get_db_session, init_db_and_seed
from .models import (
    AcquireLockRequest,
    AddMallCameraRequest,
    AuthorisePaymentRequest,
    AuthResponse,
    CreateBookingRequest,
    CreateOrganizerEventRequest,
    FaceAuthRequest,
    FaceCheckRequest,
    ForgotRequest,
    LoginRequest,
    PublishGovtZoneRequest,
    RegisterRequest,
    SaveCapturedZoneRequest,
    ToggleSlotBlockRequest,
    UpdateMallPricingRequest,
    VisionAnalyzeRequest,
    WalletTopUpRequest,
)
from .qr_service import resolve_public_base_url
from .redis_layer import redis_layer
from .routes_private import router as private_network_router
from .routes_b2b_events import router as b2b_events_router
from .routes_concerts import router as concerts_router
from .services.booking_service import BookingService
from .services.role_service import RoleService
from .ws import SlotWebSocketManager

ws_manager = SlotWebSocketManager()


async def _broadcast_event(event_type: str, data: Dict[str, Any]) -> None:
    """Broadcast to local WebSocket clients and publish to Redis Pub/Sub."""
    await redis_layer.publish_event(event_type, data)
    await ws_manager.broadcast(event_type, data)


async def _lock_expiry_reaper() -> None:
    """Background task expiring temporary locks & arrival holds in PostgreSQL + Redis."""
    while True:
        try:
            async with async_session_factory() as session:
                expired = await BookingService.reap_expired_locks(session)
            for item in expired:
                await _broadcast_event(
                    "lock_expired",
                    {
                        "lock": item,
                        "locationId": item["locationId"],
                        "zoneId": item["zoneId"],
                        "slotId": item["slotId"],
                        "status": "available",
                    },
                )
        except Exception:
            pass
        await asyncio.sleep(1.0)


@contextlib.asynccontextmanager
async def lifespan(_: FastAPI):
    await init_db_and_seed()
    await redis_layer.connect()
    async with async_session_factory() as session:
        await RoleService.sync_all_locations_to_redis(session)

    reaper_task = asyncio.create_task(_lock_expiry_reaper())
    try:
        yield
    finally:
        reaper_task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await reaper_task
        await redis_layer.close()


app = FastAPI(
    title="ParkView API",
    version="2.0.0",
    description=(
        "ParkView Backend: FastAPI REST + WebSocket + OpenCV Auth/Vision + "
        "PostgreSQL Persistent Storage + Redis Live Availability & Slot Locks"
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(private_network_router)
app.include_router(b2b_events_router)
app.include_router(concerts_router)


@app.get("/api/v1/health")
async def health() -> Dict[str, Any]:
    active_locks = await redis_layer.list_active_locks()
    db_kind = "postgresql" if DATABASE_URL.startswith("postgresql") else "sqlite"
    return {
        "status": "ok",
        "service": "parkview-fastapi",
        "db_backend": db_kind,
        "redis_backend": redis_layer.backend_kind,
        "active_locks": len(active_locks),
        "ws_clients": ws_manager.active_count,
    }


# ---------------------------------------------------------------------------
# AUTHENTICATION + OPENCV FACE VERIFICATION
# ---------------------------------------------------------------------------


@app.post("/api/v1/auth/login", response_model=AuthResponse)
async def login(
    payload: LoginRequest, session: AsyncSession = Depends(get_db_session)
) -> AuthResponse:
    user, cv_result = await authenticate_user(
        session,
        role=payload.role,
        identifier=payload.identifier,
        secret=payload.secret,
        use_otp=payload.use_otp,
        full_name=payload.full_name,
        face_image_b64=payload.face_image_b64,
    )
    return AuthResponse(
        access_token=issue_token(user),
        expires_in=TOKEN_TTL_SECONDS,
        user=to_user_profile(user),
        cv_verification=cv_result,
    )


@app.post("/api/v1/auth/register", response_model=AuthResponse)
async def register(
    payload: RegisterRequest, session: AsyncSession = Depends(get_db_session)
) -> AuthResponse:
    user, cv_result = await register_user(
        session,
        role=payload.role,
        identifier=payload.identifier,
        secret=payload.secret,
        full_name=payload.full_name,
        face_image_b64=payload.face_image_b64,
    )
    return AuthResponse(
        access_token=issue_token(user),
        expires_in=TOKEN_TTL_SECONDS,
        user=to_user_profile(user),
        cv_verification=cv_result,
    )


@app.post("/api/v1/auth/forgot")
async def forgot_password(payload: ForgotRequest) -> Dict[str, Any]:
    return {
        "ok": True,
        "message": f"Recovery OTP dispatched for {payload.role} ({payload.identifier})",
    }


@app.get("/api/v1/auth/me")
async def auth_me(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return {"user": to_user_profile(user).model_dump()}


@app.post("/api/v1/auth/face-check")
async def face_check(payload: FaceCheckRequest) -> Dict[str, Any]:
    res = analyze_face_image(payload.face_image_b64)
    res.pop("descriptor", None)
    return res


@app.get("/api/v1/auth/demo-face")
async def get_demo_face(seed: str = Query(default="parkview-driver")) -> Dict[str, str]:
    return {"face_image_b64": generate_demo_face_image(seed)}


@app.post("/api/v1/auth/face-verify", response_model=AuthResponse)
async def face_verify_login(
    payload: FaceAuthRequest, session: AsyncSession = Depends(get_db_session)
) -> AuthResponse:
    user, cv_result = await verify_face_login(
        session,
        role=payload.role,
        identifier=payload.identifier,
        face_image_b64=payload.face_image_b64,
        full_name=payload.full_name,
    )
    return AuthResponse(
        access_token=issue_token(user),
        expires_in=TOKEN_TTL_SECONDS,
        user=to_user_profile(user),
        cv_verification=cv_result,
    )


@app.post("/api/v1/auth/face-enroll")
async def face_enroll(
    payload: FaceCheckRequest,
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    updated_user, cv_result = await enroll_user_face(
        session, user["id"], payload.face_image_b64
    )
    return {
        "ok": True,
        "cv_verification": cv_result,
        "user": to_user_profile(updated_user).model_dump(),
    }


# ---------------------------------------------------------------------------
# LIVE PARKING AVAILABILITY (REDIS) & LOCATIONS (POSTGRESQL)
# ---------------------------------------------------------------------------


@app.get("/api/v1/availability")
async def live_availability(
    location_id: Optional[str] = Query(default=None),
    user: Optional[Dict[str, Any]] = Depends(get_optional_user),
    role: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    effective_role = user["role"] if user else role
    items = await redis_layer.get_live_availability(location_id)
    if effective_role in ("organizer", "mall"):
        items = [x for x in items if x.get("visibleTo") != "drivers_only"]
    return {
        "source": redis_layer.backend_kind,
        "availability": items,
    }


@app.get("/api/v1/locations")
async def list_locations(
    user: Optional[Dict[str, Any]] = Depends(get_optional_user),
    role: Optional[str] = Query(default=None),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    effective_role = user["role"] if user else role
    locations = await RoleService.list_locations_for_role(session, effective_role)
    active_locks = await redis_layer.list_active_locks()
    return {"locations": locations, "activeLocks": active_locks}


@app.get("/api/v1/locations/{location_id}")
async def get_location(
    location_id: str,
    user: Optional[Dict[str, Any]] = Depends(get_optional_user),
    role: Optional[str] = Query(default=None),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    effective_role = user["role"] if user else role
    loc = await RoleService.get_location(session, location_id, role=effective_role)
    return {"location": loc}


# ---------------------------------------------------------------------------
# BOOKING SERVICE: TEMPORARY SLOT LOCKS, SLOT VALIDATION & EXPIRY
# ---------------------------------------------------------------------------


@app.get("/api/v1/locks")
async def list_locks() -> Dict[str, Any]:
    return {"locks": await redis_layer.list_active_locks()}


@app.post("/api/v1/locks")
async def acquire_lock(
    payload: AcquireLockRequest,
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    lock_rec = await BookingService.acquire_temporary_lock(
        session,
        location_id=payload.location_id,
        zone_id=payload.zone_id,
        slot_id=payload.slot_id,
        holder_id=user["id"],
        user_role=user["role"],
        ttl_seconds=payload.ttl_seconds,
        lock_type="checkout",
    )
    await _broadcast_event(
        "slot_locked",
        {
            "lock": lock_rec,
            "locationId": payload.location_id,
            "zoneId": payload.zone_id,
            "slotId": payload.slot_id,
            "status": "taken",
            "heldUntil": lock_rec["expiresAt"],
        },
    )
    return {"lock": lock_rec}


@app.delete("/api/v1/locks/{lock_id}")
async def release_lock(
    lock_id: str,
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    released = await BookingService.release_temporary_lock(
        session, lock_id=lock_id, holder_id=user["id"]
    )
    if not released:
        return {"ok": True, "released": False}
    await _broadcast_event(
        "slot_unlocked",
        {
            "lock": released,
            "locationId": released["locationId"],
            "zoneId": released["zoneId"],
            "slotId": released["slotId"],
            "status": "available",
        },
    )
    return {"ok": True, "released": True, "lock": released}


@app.post("/api/v1/bookings")
async def create_booking(
    payload: CreateBookingRequest,
    request: Request,
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    booking, lock_rec = await BookingService.create_and_confirm_booking(
        session,
        holder_id=user["id"],
        user_role=user["role"],
        location_id=payload.location_id,
        zone_id=payload.zone_id,
        slot_id=payload.slot_id,
        payment_method=payload.payment_method,
        hold_speed_multiplier=payload.hold_speed_multiplier,
        lock_id=payload.lock_id,
        booking_date=payload.booking_date,
        time_slot=payload.time_slot,
        duration_hours=payload.duration_hours,
        vehicle_number=payload.vehicle_number,
        vehicle_category=payload.vehicle_category,
        total_amount=payload.total_amount,
        payment_auth_id=payload.payment_auth_id,
        event_id=payload.event_id,
        event_name=payload.event_name,
        event_venue=payload.event_venue,
        event_date=payload.event_date,
        event_time=payload.event_time,
        public_base_url=resolve_public_base_url(request),
    )
    await _broadcast_event(
        "slot_locked",
        {
            "lock": lock_rec,
            "bookingId": booking["id"],
            "locationId": payload.location_id,
            "zoneId": payload.zone_id,
            "slotId": payload.slot_id,
            "status": "taken",
            "heldUntil": lock_rec["expiresAt"],
        },
    )
    return {"booking": booking, "lock": lock_rec}


@app.get("/api/v1/bookings/active")
async def get_active_booking(
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    data = await RoleService.get_driver_bookings(session, user["id"])
    return {"booking": data["active"]}


@app.get("/api/v1/bookings/history")
async def booking_history(
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    data = await RoleService.get_driver_bookings(session, user["id"])
    return {"history": data["history"]}


@app.post("/api/v1/bookings/{booking_id}/arrive")
async def arrive_booking(
    booking_id: str,
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    booking = await BookingService.mark_arrived(
        session, booking_id=booking_id, holder_id=user["id"]
    )
    await _broadcast_event(
        "slot_updated",
        {
            "locationId": booking["locationId"],
            "zoneId": booking["zoneId"],
            "slotId": booking["slotId"],
            "status": "taken",
            "booking": booking,
        },
    )
    return {"booking": booking}


@app.post("/api/v1/bookings/{booking_id}/expire")
async def expire_booking(
    booking_id: str,
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    booking = await BookingService.expire_booking_hold(
        session, booking_id=booking_id, holder_id=user["id"]
    )
    await _broadcast_event(
        "lock_expired",
        {
            "locationId": booking["locationId"],
            "zoneId": booking["zoneId"],
            "slotId": booking["slotId"],
            "status": "available",
            "booking": booking,
        },
    )
    return {"booking": booking}


@app.get("/api/v1/h3/nearest")
async def get_uber_h3_nearest_parking(
    lat: float = Query(..., ge=-90, le=90),
    lng: float = Query(..., ge=-180, le=180),
    mode: str = Query(default="all"),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    import h3
    import math

    def _haversine(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
        r = 6371.0
        dlat = math.radians(lat2 - lat1)
        dlon = math.radians(lon2 - lon1)
        a = (
            math.sin(dlat / 2.0) ** 2
            + math.cos(math.radians(lat1))
            * math.cos(math.radians(lat2))
            * math.sin(dlon / 2.0) ** 2
        )
        return r * 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))

    GEO_COORDS = {
        "quest-mall": (22.5390, 88.3650),
        "south-city-mall": (22.5015, 88.3615),
        "navratri-milan-mela": (22.5410, 88.3980),
        "nicco-park-concert": (22.5710, 88.4230),
        "priv-pv-kol-001": (22.5280, 88.3640),
    }

    resolution = 8
    driver_cell = h3.latlng_to_cell(lat, lng, resolution)
    tatkal_disk = set(h3.grid_disk(driver_cell, 1))

    locations = await RoleService.list_locations_for_role(session, "driver")
    non_govt = [l for l in locations if l.get("category") != "govt"]

    matches = []
    for loc in non_govt:
        loc_coords = loc.get("coordinates") or {}
        loc_lat = loc_coords.get("lat")
        loc_lng = loc_coords.get("lng")
        if loc_lat is None or loc_lng is None:
            fallback = GEO_COORDS.get(loc.get("id"), (22.5400, 88.3600))
            loc_lat, loc_lng = fallback
        loc_cell = h3.latlng_to_cell(loc_lat, loc_lng, resolution)
        try:
            ring_dist = h3.grid_distance(driver_cell, loc_cell)
            if ring_dist < 0:
                ring_dist = 99
        except Exception:
            ring_dist = 99

        dist_km = _haversine(lat, lng, loc_lat, loc_lng)
        spots = loc.get("availableSpots") or 0
        is_tatkal = (ring_dist <= 1 or loc_cell in tatkal_disk) and dist_km <= 1.0

        score = (ring_dist * 1000) + (dist_km * 500) - (min(spots, 15) * 12)
        matches.append({
            "location": loc,
            "h3Cell": loc_cell,
            "h3Ring": ring_dist,
            "distanceKm": round(dist_km, 3),
            "drivingMinutes": max(1, math.ceil(dist_km / 0.3)),
            "isTatkalEligible": is_tatkal,
            "uberDispatchScore": round(score, 1),
        })

    matches.sort(key=lambda m: m["uberDispatchScore"])
    filtered = matches
    if mode == "tatkal":
        filtered = [m for m in matches if m["isTatkalEligible"]]

    return {
        "driverH3Cell": driver_cell,
        "resolution": resolution,
        "tatkalVicinityCellsCount": len(tatkal_disk),
        "nearestMatch": filtered[0] if filtered else None,
        "rankedMatches": filtered,
    }


@app.post("/api/v1/bookings/{booking_id}/cancel")
async def cancel_booking(
    booking_id: str,
    reason: str = Query(default="Driver requested advance cancellation"),
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    res = await BookingService.cancel_advance_booking(
        session,
        booking_id=booking_id,
        holder_id=user["id"],
        reason=reason,
    )
    booking = res["booking"]
    await _broadcast_event(
        "slot_updated",
        {
            "locationId": booking["locationId"],
            "zoneId": booking["zoneId"],
            "slotId": booking["slotId"],
            "status": "available",
            "booking": booking,
        },
    )
    return res


@app.post("/api/v1/bookings/{booking_id}/exit")
async def exit_booking(
    booking_id: str,
    extra_demo_minutes: int = Query(default=0, ge=0),
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    booking = await BookingService.complete_session(
        session,
        booking_id=booking_id,
        holder_id=user["id"],
        extra_demo_minutes=extra_demo_minutes,
    )
    await _broadcast_event(
        "slot_updated",
        {
            "locationId": booking["locationId"],
            "zoneId": booking["zoneId"],
            "slotId": booking["slotId"],
            "status": "available",
            "booking": booking,
        },
    )
    return {"booking": booking}


# ---------------------------------------------------------------------------
# DRIVER WALLET + ORGANIZER + MALL + GOVERNMENT + OPENCV VISION
# ---------------------------------------------------------------------------


@app.post("/api/v1/payments/authorise")
async def authorise_payment(
    payload: AuthorisePaymentRequest,
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return await RoleService.authorise_payment(
        session, user_id=user["id"], payload=payload
    )


@app.get("/api/v1/wallet")
async def get_wallet(
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return await RoleService.get_wallet(session, user["id"])


@app.post("/api/v1/wallet/topup")
async def wallet_topup(
    payload: WalletTopUpRequest,
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return await RoleService.top_up_wallet(session, user["id"], payload.amount)


@app.get("/api/v1/organizer/events")
async def list_organizer_events(
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {"events": await RoleService.list_organizer_events(session)}


@app.post("/api/v1/organizer/events")
async def create_organizer_event(
    payload: CreateOrganizerEventRequest,
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    result = await RoleService.create_organizer_event(
        session,
        owner_user_id=user["id"],
        name=payload.name,
        date=payload.date,
        time_str=payload.time,
        location_name=payload.location_name,
        price_per_hour=payload.price_per_hour,
    )
    await _broadcast_event("location_added", {"location": result["location"]})
    return result


@app.put("/api/v1/organizer/events/{location_id}/zone")
async def save_captured_zone(
    location_id: str,
    payload: SaveCapturedZoneRequest,
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    loc = await RoleService.save_captured_zone(session, location_id, payload.zone)
    await _broadcast_event("location_updated", {"location": loc})
    return {"location": loc}


@app.post("/api/v1/organizer/slots/toggle-block")
async def toggle_slot_block(
    payload: ToggleSlotBlockRequest,
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    slot = await RoleService.toggle_slot_blocked(
        session, payload.location_id, payload.zone_id, payload.slot_id
    )
    await _broadcast_event(
        "slot_updated",
        {
            "locationId": payload.location_id,
            "zoneId": payload.zone_id,
            "slotId": payload.slot_id,
            "status": slot["status"],
        },
    )
    return {"slot": slot}


@app.get("/api/v1/mall/cameras")
async def list_mall_cameras(
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {"cameras": await RoleService.list_mall_cameras(session)}


@app.post("/api/v1/mall/cameras")
async def add_mall_camera(
    payload: AddMallCameraRequest,
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    cam = await RoleService.add_mall_camera(
        session,
        owner_user_id=user["id"],
        name=payload.name,
        zone_label=payload.zone_label,
        rtsp_url=payload.rtsp_url,
        status=payload.status,
        total_bays=payload.total_bays,
    )
    return {"camera": cam}


@app.post("/api/v1/mall/pricing")
async def update_mall_pricing(
    payload: UpdateMallPricingRequest,
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    loc = await RoleService.update_mall_pricing(
        session,
        location_id=payload.location_id,
        price_per_hour=payload.price_per_hour,
        peak_multiplier=payload.peak_multiplier,
    )
    await _broadcast_event(
        "pricing_updated",
        {
            "locationId": payload.location_id,
            "pricePerHour": payload.price_per_hour,
            "peakMultiplier": payload.peak_multiplier,
        },
    )
    return {"location": loc}


@app.post("/api/v1/vision/detect-slots")
async def vision_detect_slots(
    payload: VisionAnalyzeRequest,
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    slot_ids = None
    if payload.location_id and payload.zone_id:
        loc = await RoleService.get_location(session, payload.location_id)
        zone = next((z for z in loc["zones"] if z["id"] == payload.zone_id), None)
        if zone:
            slot_ids = [s["id"] for s in zone["slots"]]

    result = analyze_parking_frame(
        payload.image_b64,
        rows=payload.rows,
        cols=payload.cols,
        slot_ids=slot_ids,
    )

    if payload.apply_to_zone and payload.location_id and payload.zone_id:
        updated_loc = await RoleService.apply_vision_detections(
            session,
            location_id=payload.location_id,
            zone_id=payload.zone_id,
            boxes=result["boxes"],
        )
        await _broadcast_event(
            "vision_update",
            {
                "locationId": payload.location_id,
                "zoneId": payload.zone_id,
                "location": updated_loc,
                "occupiedBays": result["occupied_bays"],
                "availableBays": result["available_bays"],
            },
        )
    return result


@app.get("/api/v1/govt/cameras")
async def list_govt_cameras(
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {"cameras": await RoleService.list_traffic_cams(session)}


@app.post("/api/v1/govt/zones")
async def publish_govt_zone(
    payload: PublishGovtZoneRequest,
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    if user["role"] != "government":
        from fastapi import HTTPException

        raise HTTPException(
            status_code=403,
            detail="Only Traffic Authority accounts may publish govt zones",
        )
    loc = await RoleService.publish_govt_zone(
        session,
        owner_user_id=user["id"],
        name=payload.name,
        neighborhood=payload.neighborhood,
        capacity=payload.capacity,
        price_per_hour=payload.price_per_hour,
        open_hours=payload.open_hours,
        coordinates=payload.coordinates,
    )
    await _broadcast_event("location_added", {"location": loc})
    return {"location": loc}


# ---------------------------------------------------------------------------
# REAL-TIME WEBSOCKET FOR SLOTS, TEMPORARY LOCKS & LIVE AVAILABILITY
# ---------------------------------------------------------------------------


@app.websocket("/ws/slots")
async def slots_websocket(websocket: WebSocket) -> None:
    await ws_manager.connect(websocket)
    try:
        active_locks = await redis_layer.list_active_locks()
        availability = await redis_layer.get_live_availability()
        await ws_manager.send_personal(
            websocket,
            {
                "event": "snapshot",
                "data": {
                    "activeLocks": active_locks,
                    "availability": availability,
                    "timestamp": int(time.time() * 1000),
                },
            },
        )
        while True:
            msg = await websocket.receive_text()
            if msg == "ping":
                await ws_manager.send_personal(
                    websocket,
                    {"event": "pong", "data": {"ts": int(time.time() * 1000)}},
                )
    except WebSocketDisconnect:
        await ws_manager.disconnect(websocket)
    except Exception:
        await ws_manager.disconnect(websocket)


# ---------------------------------------------------------------------------
# PARKVIEW AI / ML PARKING DETECTION ENDPOINTS (CNN & YOLO TRACKER)
# ---------------------------------------------------------------------------

try:
    import importlib.util as _importlib_util

    _ai_main_path = Path(__file__).resolve().parents[1] / "main.py"
    _ai_spec = _importlib_util.spec_from_file_location("parkview_ai_ml", _ai_main_path)
    if _ai_spec and _ai_spec.loader:
        ai_ml_module = _importlib_util.module_from_spec(_ai_spec)
        _ai_spec.loader.exec_module(ai_ml_module)
        app.add_api_route("/parking-status", ai_ml_module.parking_status, methods=["GET"])
        app.add_api_route("/predict", ai_ml_module.predict, methods=["POST"])
        app.add_api_route("/reset-video", ai_ml_module.reset_video, methods=["POST"])
        print("[ParkView ML] Mounted AI endpoints: /parking-status, /predict, /reset-video")
except Exception as _ml_err:
    print(f"[ParkView ML] Warning: could not mount ML routes: {_ml_err}")


# ---------------------------------------------------------------------------
# SINGLE-PORT FRONTEND SPA SERVING (http://localhost:8000)
# ---------------------------------------------------------------------------

_FRONTEND_DIST = Path(__file__).resolve().parents[2] / "dist"
if (_FRONTEND_DIST / "assets").is_dir():
    app.mount(
        "/assets",
        StaticFiles(directory=str(_FRONTEND_DIST / "assets")),
        name="frontend-assets",
    )


@app.get("/{full_path:path}", include_in_schema=False)
async def serve_frontend_spa(full_path: str) -> Any:
    if full_path.startswith("api/") or full_path == "api" or full_path.startswith("ws/"):
        raise HTTPException(status_code=404, detail="Not found")
    index_file = _FRONTEND_DIST / "index.html"
    if not index_file.is_file():
        return {
            "service": "parkview-fastapi",
            "docs": "/docs",
            "health": "/api/v1/health",
            "note": "Build frontend with `npm run build` to serve SPA on this port.",
        }
    if full_path:
        candidate = (_FRONTEND_DIST / full_path).resolve()
        if (
            _FRONTEND_DIST.resolve() in candidate.parents
            and candidate.is_file()
        ):
            return FileResponse(candidate)
    return FileResponse(index_file)

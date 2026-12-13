from __future__ import annotations

import uuid
from typing import Any, Dict, List, Optional
from urllib.parse import parse_qs, urlparse

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .auth import get_current_user, get_optional_user
from .db import get_db_session
from .db_models import BookingModel, ParkingLocationModel, UserModel
from .qr_service import (
    build_pass_url,
    decode_qr_image_b64,
    generate_qr_data_url,
    generate_qr_png_bytes,
)
from .services.booking_service import BookingService
from .private_models import (
    AutoCareBookingModel,
    AutoCareProviderModel,
    AutoCareServiceModel,
    MonthlySubscriptionModel,
    OwnerCompensationRateModel,
    OwnerPayoutModel,
    OwnerSettlementModel,
    ParkingSessionModel,
    PrivateBookingModel,
    PrivatePropertyModel,
    PropertyOwnerModel,
    SubscriptionPlanModel,
)
from .private_schemas import (
    AttendantAssignRequest,
    AttendantCreateRequest,
    AttendantShiftCreateRequest,
    AutoCareBookingCreateRequest,
    AutoCareBookingStatusRequest,
    AutoCareProviderCreateRequest,
    AutoCareServiceCreateRequest,
    CompensationRateRequest,
    DocumentUploadItem,
    IncidentReportRequest,
    OperatingExpenseRequest,
    ParkingSessionEntryRequest,
    ParkingSessionExitRequest,
    PartnerSupportRequest,
    PrivateBookingCancelRequest,
    PrivateBookingCreateRequest,
    PropertyApplyRequest,
    PropertyInspectionRequest,
    PropertyStatusUpdateRequest,
    QrScanRequest,
    SettlementCalculateRequest,
    SettlementPayRequest,
    SubscriptionCreateRequest,
    SubscriptionPlanCreateRequest,
)
from .rbac import canonical_role, record_audit_log, require_roles
from .services.private_network_service import PrivateNetworkService

router = APIRouter(tags=["ParkView Private Parking Network"])


# ---------------------------------------------------------------------------
# 1. PROPERTY PARTNER ONBOARDING & VERIFICATION
# ---------------------------------------------------------------------------


@router.post("/api/private-properties/apply")
async def apply_private_property(
    payload: PropertyApplyRequest,
    user: Optional[Dict[str, Any]] = Depends(get_optional_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return await PrivateNetworkService.apply_property(
        session, payload=payload, applicant_user=user
    )


@router.patch("/api/private-properties/{property_id}/application")
async def update_private_property_application(
    property_id: str,
    payload: PropertyApplyRequest,
    user: Dict[str, Any] = Depends(require_roles("PROPERTY_OWNER")),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return await PrivateNetworkService.update_property_application(
        session, property_id=property_id, payload=payload, applicant=user
    )


@router.get("/api/private-properties/my-properties")
async def my_private_properties(
    user: Dict[str, Any] = Depends(
        require_roles("PROPERTY_OWNER", "OPERATIONS_MANAGER", "FINANCE_MANAGER")
    ),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {"properties": await PrivateNetworkService.list_my_properties(session, user)}


@router.get("/api/private-properties")
async def list_private_properties(
    status: Optional[str] = Query(default=None),
    user: Dict[str, Any] = Depends(
        require_roles("OPERATIONS_MANAGER", "FINANCE_MANAGER", "PARKING_ATTENDANT")
    ),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "properties": await PrivateNetworkService.list_all_properties(
            session, status_filter=status
        )
    }


@router.get("/api/private-properties/{property_id}")
async def get_private_property(
    property_id: str,
    user: Dict[str, Any] = Depends(
        require_roles(
            "PROPERTY_OWNER",
            "OPERATIONS_MANAGER",
            "FINANCE_MANAGER",
            "PARKING_ATTENDANT",
        )
    ),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return await PrivateNetworkService.get_property_detail(session, property_id, user)


@router.patch("/api/private-properties/{property_id}/status")
async def update_private_property_status(
    property_id: str,
    payload: PropertyStatusUpdateRequest,
    user: Dict[str, Any] = Depends(require_roles("OPERATIONS_MANAGER")),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return await PrivateNetworkService.update_property_status(
        session, property_id=property_id, payload=payload, actor=user
    )


@router.post("/api/private-properties/{property_id}/documents")
async def upload_property_documents(
    property_id: str,
    documents: List[DocumentUploadItem],
    user: Dict[str, Any] = Depends(
        require_roles("PROPERTY_OWNER", "OPERATIONS_MANAGER")
    ),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    created = await PrivateNetworkService.add_documents(
        session, property_id=property_id, docs=documents, actor=user
    )
    return {"documents": created}


@router.post("/api/private-properties/{property_id}/inspection")
async def inspect_private_property(
    property_id: str,
    payload: PropertyInspectionRequest,
    user: Dict[str, Any] = Depends(require_roles("OPERATIONS_MANAGER")),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return await PrivateNetworkService.record_inspection(
        session, property_id=property_id, payload=payload, inspector=user
    )


@router.post("/api/private-properties/support-request")
async def raise_partner_support(
    payload: PartnerSupportRequest,
    user: Dict[str, Any] = Depends(require_roles("PROPERTY_OWNER")),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    inc = await PrivateNetworkService.report_incident(
        session,
        session_id=None,
        payload=IncidentReportRequest(
            property_id=payload.property_id,
            severity="low",
            category=payload.category,
            description=payload.description,
        ),
        actor=user,
    )
    return {"request": inc}


# ---------------------------------------------------------------------------
# 2. CUSTOMER SEARCH & PRIVATE PARKING BOOKINGS
# ---------------------------------------------------------------------------


@router.get("/api/private-parking/search")
async def search_private_parking(
    q: Optional[str] = Query(default=None),
    vehicle_type: Optional[str] = Query(default=None),
    covered: Optional[bool] = Query(default=None),
    security: Optional[bool] = Query(default=None),
    lat: Optional[float] = Query(default=None),
    lng: Optional[float] = Query(default=None),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "properties": await PrivateNetworkService.search_private_parking(
            session,
            q=q,
            vehicle_type=vehicle_type,
            covered=covered,
            security=security,
            lat=lat,
            lng=lng,
        )
    }


@router.get("/api/private-parking/{property_id}/availability")
async def private_property_availability(
    property_id: str, session: AsyncSession = Depends(get_db_session)
) -> Dict[str, Any]:
    return await PrivateNetworkService.get_property_availability(session, property_id)


@router.post("/api/private-parking/bookings")
async def create_private_booking(
    payload: PrivateBookingCreateRequest,
    request: Request,
    user: Dict[str, Any] = Depends(
        require_roles("CUSTOMER", "OPERATIONS_MANAGER")
    ),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    booking = await PrivateNetworkService.create_private_booking(
        session, payload=payload, customer=user
    )
    pass_url = build_pass_url(booking["id"], request)
    priv_row = await session.get(PrivateBookingModel, booking["id"])
    if priv_row:
        priv_row.qr_payload = pass_url
        await session.commit()
        await session.refresh(priv_row)
        booking = priv_row.to_dict()
    return {"booking": booking}


@router.get("/api/private-parking/bookings/my")
async def my_private_bookings(
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    rows = (
        await session.scalars(
            select(PrivateBookingModel)
            .where(PrivateBookingModel.customer_user_id == user["id"])
            .order_by(PrivateBookingModel.created_at_ms.desc())
        )
    ).all()
    return {"bookings": [r.to_dict() for r in rows]}


@router.get("/api/private-parking/bookings/{booking_id}")
async def get_private_booking(
    booking_id: str,
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    booking = await session.get(PrivateBookingModel, booking_id)
    if not booking:
        raise HTTPException(status_code=404, detail="Booking not found")
    canon = canonical_role(user["role"])
    if (
        booking.customer_user_id != user["id"]
        and canon not in ("SUPER_ADMIN", "OPERATIONS_MANAGER", "PARKING_ATTENDANT")
    ):
        raise HTTPException(status_code=403, detail="Not authorized to view this booking")
    return {"booking": booking.to_dict()}


@router.get("/api/qr/generate")
async def generate_qr_code(payload: str = Query(..., min_length=1, max_length=512)) -> Dict[str, Any]:
    return {
        "payload": payload,
        "qrImageDataUrl": generate_qr_data_url(payload),
    }


@router.get("/api/qr/image")
async def generate_qr_png(payload: str = Query(..., min_length=1, max_length=512)) -> Response:
    return Response(content=generate_qr_png_bytes(payload), media_type="image/png")


@router.get("/api/private-parking/bookings/{booking_id}/qr")
async def get_private_booking_qr(
    booking_id: str,
    request: Request,
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    booking = await session.get(PrivateBookingModel, booking_id)
    if not booking:
        raise HTTPException(status_code=404, detail="Booking not found")
    canon = canonical_role(user["role"])
    if (
        booking.customer_user_id != user["id"]
        and canon not in ("SUPER_ADMIN", "OPERATIONS_MANAGER", "PARKING_ATTENDANT", "PROPERTY_OWNER")
    ):
        raise HTTPException(status_code=403, detail="Not authorized to access this booking QR")
    if not (booking.qr_payload or "").startswith(("http://", "https://")):
        booking.qr_payload = build_pass_url(booking.id, request)
        await session.commit()
        await session.refresh(booking)
    prop = await session.get(PrivatePropertyModel, booking.property_id)
    return {
        "booking": booking.to_dict(),
        "propertyCode": prop.property_code if prop else None,
        "propertyName": prop.property_name if prop else None,
        "bookingPin": booking.booking_pin,
        "qrPayload": booking.qr_payload,
        "qrImageDataUrl": generate_qr_data_url(booking.qr_payload),
    }


async def _build_standard_venue_pass(
    session: AsyncSession, std: BookingModel, priv: Optional[PrivateBookingModel] = None
) -> Dict[str, Any]:
    loc = await session.get(ParkingLocationModel, std.location_id)
    holder = await session.get(UserModel, std.holder_id)
    duration_hrs = getattr(std, "duration_hours", 1) or 1
    amount_paid = (
        std.total_amount
        if getattr(std, "total_amount", None) is not None
        else std.min_prepaid_amount
    )
    return {
        "bookingType": "Advance M-Ticket",
        "bookingId": std.id,
        "bookingCode": std.booking_code or f"BMS-PV-{std.id.replace('PV-', '')}",
        "bookingPin": priv.booking_pin if priv else std.id[-6:].upper(),
        "venueName": std.location_name,
        "venueAddress": loc.address if loc else std.zone_label,
        "neighborhood": loc.neighborhood if loc else "Kolkata",
        "zoneLabel": std.zone_label,
        "slotId": std.slot_id,
        "driverName": holder.full_name if holder else "ParkView Driver",
        "driverContact": holder.identifier if holder else "",
        "vehicleNumber": std.vehicle_number or (priv.vehicle_reg if priv else "WB-02-AK-9142"),
        "vehicleType": priv.vehicle_type if priv else "Cars / Standard",
        "bookingDate": std.booking_date or "Today, 28 Nov",
        "timeSlot": std.time_slot or f"06:00 PM – {duration_hrs} hrs",
        "durationHours": duration_hrs,
        "amountPaid": amount_paid,
        "overtimeRate": std.rate_per_hour,
        "paymentMethod": std.payment_method.upper(),
        "nonCancellable": True,
        "status": "checked_in" if std.phase == "active" else std.phase,
        "entryTimestamp": std.arrived_at_ms,
        "qrPayload": std.qr_payload
        or (priv.qr_payload if priv else f"PARKVIEW:MTICKET:{std.id}:{std.location_id}:{std.slot_id}"),
    }


async def _build_private_venue_pass(
    session: AsyncSession,
    booking: PrivateBookingModel,
    prop: Optional[PrivatePropertyModel] = None,
    entry_ts: Optional[int] = None,
) -> Dict[str, Any]:
    if prop is None:
        prop = await session.get(PrivatePropertyModel, booking.property_id)
    holder = await session.get(UserModel, booking.customer_user_id)
    duration_hrs = max(1, round((booking.end_time_ms - booking.start_time_ms) / 3600_000))
    return {
        "bookingType": "Private Partner Booking",
        "bookingId": booking.id,
        "bookingCode": prop.property_code if prop and prop.property_code else booking.id,
        "bookingPin": booking.booking_pin,
        "venueName": prop.property_name if prop else "ParkView Private Garage",
        "venueAddress": prop.full_address if prop else "",
        "neighborhood": prop.neighborhood if prop else "Kolkata",
        "zoneLabel": prop.property_type if prop else "Private Bay",
        "slotId": booking.slot_id,
        "driverName": holder.full_name if holder else "ParkView Driver",
        "driverContact": holder.identifier if holder else "",
        "vehicleNumber": booking.vehicle_reg,
        "vehicleType": booking.vehicle_type,
        "bookingDate": "Active Window",
        "timeSlot": f"{booking.booking_mode.capitalize()} Pass ({duration_hrs} hrs)",
        "durationHours": duration_hrs,
        "amountPaid": booking.amount_paid,
        "overtimeRate": prop.hourly_rate if prop else 50,
        "paymentMethod": booking.payment_status.upper(),
        "nonCancellable": False,
        "status": booking.status,
        "entryTimestamp": entry_ts,
        "qrPayload": booking.qr_payload,
    }


def _mask_contact(contact: str) -> str:
    val = (contact or "").strip()
    if len(val) <= 4:
        return val
    if "@" in val:
        local, domain = val.split("@", 1)
        return f"{local[:2]}***@{domain}"
    return f"{val[:4]} •••• {val[-4:]}"


@router.get("/api/v1/bookings/pass/{lookup_id}")
async def get_public_scanned_pass(
    lookup_id: str,
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    """Public pass view opened when scanning the entry QR with any phone camera."""
    clean_id = lookup_id.strip()
    std = await session.scalar(
        select(BookingModel).where(
            (BookingModel.id == clean_id) | (BookingModel.booking_code == clean_id)
        )
    )
    if std:
        priv = await session.scalar(
            select(PrivateBookingModel)
            .where(
                PrivateBookingModel.location_id == std.location_id,
                PrivateBookingModel.slot_id == std.slot_id,
                PrivateBookingModel.status.in_(("confirmed", "checked_in")),
            )
            .order_by(PrivateBookingModel.created_at_ms.desc())
        )
        venue_pass = await _build_standard_venue_pass(session, std, priv)
        venue_pass["driverContact"] = _mask_contact(venue_pass.get("driverContact", ""))
        return {"venuePass": venue_pass}

    priv_direct = await session.scalar(
        select(PrivateBookingModel).where(
            (PrivateBookingModel.id == clean_id)
            | (PrivateBookingModel.booking_pin == clean_id)
        )
    )
    if priv_direct:
        venue_pass = await _build_private_venue_pass(session, priv_direct)
        venue_pass["driverContact"] = _mask_contact(venue_pass.get("driverContact", ""))
        return {"venuePass": venue_pass}

    raise HTTPException(status_code=404, detail=f"Parking pass '{lookup_id}' not found.")


@router.get("/api/v1/bookings/{booking_id}/qr")
async def get_standard_booking_qr(
    booking_id: str,
    request: Request,
    user: Dict[str, Any] = Depends(get_optional_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    std = await session.get(BookingModel, booking_id)
    if not std:
        std = await session.scalar(
            select(BookingModel).where(BookingModel.booking_code == booking_id)
        )
    if std:
        if not (std.qr_payload or "").startswith(("http://", "https://")):
            std.qr_payload = build_pass_url(std.id, request)
            await session.commit()
            await session.refresh(std)
        # Check if linked PrivateBooking exists for same slot & user
        priv = await session.scalar(
            select(PrivateBookingModel)
            .where(
                PrivateBookingModel.location_id == std.location_id,
                PrivateBookingModel.slot_id == std.slot_id,
                PrivateBookingModel.status.in_(("confirmed", "checked_in")),
            )
            .order_by(PrivateBookingModel.created_at_ms.desc())
        )
        venue_pass = await _build_standard_venue_pass(session, std, priv)
        qr_payload = venue_pass["qrPayload"]
        return {
            "bookingId": std.id,
            "privateBookingId": priv.id if priv else None,
            "locationId": std.location_id,
            "locationName": std.location_name,
            "slotId": std.slot_id,
            "bookingPin": venue_pass["bookingPin"],
            "bookingCode": venue_pass["bookingCode"],
            "qrPayload": qr_payload,
            "qrImageDataUrl": generate_qr_data_url(qr_payload),
            "venuePass": venue_pass,
        }

    # Fallback: booking_id might be a PrivateBookingModel id directly
    priv_direct = await session.get(PrivateBookingModel, booking_id)
    if priv_direct:
        venue_pass = await _build_private_venue_pass(session, priv_direct)
        return {
            "bookingId": priv_direct.id,
            "privateBookingId": priv_direct.id,
            "locationId": priv_direct.location_id,
            "slotId": priv_direct.slot_id,
            "bookingPin": priv_direct.booking_pin,
            "bookingCode": venue_pass["bookingCode"],
            "qrPayload": priv_direct.qr_payload,
            "qrImageDataUrl": generate_qr_data_url(priv_direct.qr_payload),
            "venuePass": venue_pass,
        }

    raise HTTPException(status_code=404, detail="A saved booking is required to generate its entry QR.")


@router.post("/api/private-parking/bookings/{booking_id}/cancel")
async def cancel_private_booking(
    booking_id: str,
    payload: PrivateBookingCancelRequest,
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    booking = await PrivateNetworkService.cancel_private_booking(
        session,
        booking_id=booking_id,
        actor=user,
        reason=payload.reason or "Cancelled by customer",
    )
    return {"booking": booking}


# ---------------------------------------------------------------------------
# 3. ATTENDANTS & VEHICLE ENTRY/EXIT SESSIONS
# ---------------------------------------------------------------------------


@router.post("/api/attendants")
async def create_attendant(
    payload: AttendantCreateRequest,
    user: Dict[str, Any] = Depends(require_roles("OPERATIONS_MANAGER")),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "attendant": await PrivateNetworkService.register_attendant(
            session, payload=payload, actor=user
        )
    }


@router.get("/api/attendants")
async def list_attendants(
    user: Dict[str, Any] = Depends(
        require_roles("OPERATIONS_MANAGER", "PARKING_ATTENDANT", "FINANCE_MANAGER")
    ),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {"attendants": await PrivateNetworkService.list_attendants(session)}


@router.post("/api/attendants/{attendant_id}/assign")
async def assign_attendant(
    attendant_id: str,
    payload: AttendantAssignRequest,
    user: Dict[str, Any] = Depends(require_roles("OPERATIONS_MANAGER")),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "attendant": await PrivateNetworkService.assign_attendant(
            session,
            attendant_id=attendant_id,
            property_id=payload.property_id,
            actor=user,
        )
    }


@router.post("/api/attendants/{attendant_id}/shifts")
async def create_attendant_shift(
    attendant_id: str,
    payload: AttendantShiftCreateRequest,
    user: Dict[str, Any] = Depends(require_roles("OPERATIONS_MANAGER")),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "shift": await PrivateNetworkService.create_shift(
            session, attendant_id=attendant_id, payload=payload, actor=user
        )
    }


@router.get("/api/parking-sessions")
async def list_parking_sessions(
    property_id: Optional[str] = Query(default=None),
    user: Dict[str, Any] = Depends(
        require_roles("PARKING_ATTENDANT", "OPERATIONS_MANAGER")
    ),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    stmt = select(ParkingSessionModel).order_by(ParkingSessionModel.entry_time_ms.desc())
    if property_id:
        stmt = stmt.where(ParkingSessionModel.property_id == property_id)
    rows = (await session.scalars(stmt)).all()
    return {"sessions": [r.to_dict() for r in rows]}


@router.post("/api/parking-sessions/entry")
async def log_parking_entry(
    payload: ParkingSessionEntryRequest,
    user: Dict[str, Any] = Depends(
        require_roles("PARKING_ATTENDANT", "OPERATIONS_MANAGER")
    ),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "session": await PrivateNetworkService.record_entry(
            session, payload=payload, attendant=user
        )
    }


async def _resolve_and_scan_qr(
    session: AsyncSession,
    *,
    payload: QrScanRequest,
    actor: Dict[str, Any],
) -> Dict[str, Any]:
    decoded_payload = (payload.qr_payload or "").strip()
    if not decoded_payload and payload.qr_image_b64:
        decoded_payload = decode_qr_image_b64(payload.qr_image_b64) or ""

    if not decoded_payload:
        raise HTTPException(
            status_code=400,
            detail="Could not decode a valid ParkView QR code. Hold QR steady or paste token.",
        )

    url_lookup_id: Optional[str] = None
    if decoded_payload.startswith(("http://", "https://")):
        parsed = urlparse(decoded_payload)
        qs = parse_qs(parsed.query)
        if qs.get("qr"):
            decoded_payload = qs["qr"][0].strip()
        elif "/pass/" in parsed.path:
            url_lookup_id = parsed.path.rstrip("/").split("/")[-1].strip()

    # 1. Match PrivateBookingModel by qr_payload, url_lookup_id, PVB- id, or PIN
    booking = await session.scalar(
        select(PrivateBookingModel).where(
            PrivateBookingModel.qr_payload == decoded_payload
        )
    )
    if not booking and url_lookup_id:
        booking = await session.get(PrivateBookingModel, url_lookup_id)
    parts = [p.strip() for p in decoded_payload.replace("|", ":").split(":") if p.strip()]
    if not booking:
        candidate_id = next((p for p in parts if p.startswith("PVB-")), None)
        candidate_pin = parts[-1] if parts else decoded_payload
        if candidate_id:
            booking = await session.get(PrivateBookingModel, candidate_id)
        if not booking and candidate_pin and not decoded_payload.startswith(("http://", "https://")):
            stmt = select(PrivateBookingModel).where(
                (PrivateBookingModel.booking_pin == candidate_pin)
                | (PrivateBookingModel.id == decoded_payload)
            )
            if payload.property_id:
                stmt = stmt.where(PrivateBookingModel.property_id == payload.property_id)
            booking = await session.scalar(stmt.order_by(PrivateBookingModel.created_at_ms.desc()))

    if booking:
        if booking.status == "cancelled":
            raise HTTPException(status_code=409, detail="This booking was cancelled and cannot enter.")
        prop = await session.get(PrivatePropertyModel, booking.property_id)
        target_prop_id = payload.property_id or booking.property_id

        if not payload.check_in or booking.status == "checked_in":
            venue_pass = await _build_private_venue_pass(session, booking, prop)
            return {
                "verified": True,
                "checkedIn": booking.status == "checked_in",
                "decodedPayload": decoded_payload,
                "booking": booking.to_dict(),
                "property": prop.to_dict() if prop else None,
                "venuePass": venue_pass,
                "message": f"Verified {venue_pass['vehicleNumber']} • Bay {venue_pass['slotId']} at {venue_pass['venueName']}.",
            }

        session_row = await PrivateNetworkService.record_entry(
            session,
            payload=ParkingSessionEntryRequest(
                property_id=target_prop_id,
                booking_id=booking.id,
                slot_id=booking.slot_id,
                booking_pin=booking.booking_pin,
                qr_payload=decoded_payload,
                vehicle_reg=(payload.vehicle_reg or booking.vehicle_reg).strip().upper(),
                notes=payload.notes or f"QR scanned & verified ({decoded_payload})",
            ),
            attendant=actor,
        )
        await session.refresh(booking)
        venue_pass = await _build_private_venue_pass(
            session, booking, prop, entry_ts=session_row.get("entryTime")
        )
        return {
            "verified": True,
            "checkedIn": True,
            "decodedPayload": decoded_payload,
            "booking": booking.to_dict(),
            "property": prop.to_dict() if prop else None,
            "session": session_row,
            "venuePass": venue_pass,
            "message": f"QR Verified! Vehicle {booking.vehicle_reg} checked into Bay {booking.slot_id}.",
        }

    # 2. Match Advance / Standard BookingModel (`http://.../pass/<id>`, `PARKVIEW:MTICKET:<id>:...`, `BMS-PV-...`, or `PARKVIEW:HOLD:<id>`)
    std = await session.scalar(
        select(BookingModel).where(
            (BookingModel.qr_payload == decoded_payload)
            | (BookingModel.booking_code == decoded_payload)
            | (BookingModel.id == decoded_payload)
            | (BookingModel.id == (url_lookup_id or "__none__"))
            | (BookingModel.booking_code == (url_lookup_id or "__none__"))
        )
    )
    if not std:
        std_id = next((p for p in parts if p.startswith("PV-")), None)
        bms_code = next((p for p in parts if p.startswith("BMS-PV-")), None)
        if std_id:
            std = await session.get(BookingModel, std_id)
        if not std and bms_code:
            std = await session.scalar(
                select(BookingModel).where(BookingModel.booking_code == bms_code)
            )
    if not std and len(parts) >= 3 and parts[1] in ("HOLD", "MTICKET"):
        std = await session.get(BookingModel, parts[2])

    if not std:
        raise HTTPException(
            status_code=404,
            detail=f"No active parking booking found for QR payload '{decoded_payload}'.",
        )
    if std.phase == "expired":
        raise HTTPException(status_code=409, detail="This advance booking pass has expired.")

    checked_in = std.phase == "active"
    if payload.check_in and std.phase == "holding":
        updated = await BookingService.mark_arrived(
            session, booking_id=std.id, holder_id=std.holder_id
        )
        await session.refresh(std)
        checked_in = updated.get("phase") == "active"

    venue_pass = await _build_standard_venue_pass(session, std)
    return {
        "verified": True,
        "checkedIn": checked_in,
        "decodedPayload": decoded_payload,
        "standardBooking": std.to_dict(),
        "venuePass": venue_pass,
        "message": (
            f"Advance M-Ticket Verified! {venue_pass['vehicleNumber']} checked into Bay {std.slot_id} at {std.location_name}."
            if checked_in
            else f"Verified Advance M-Ticket ({venue_pass['bookingCode']}) for Bay {std.slot_id}."
        ),
    }


@router.post("/api/parking-sessions/scan-qr")
async def scan_entry_qr(
    payload: QrScanRequest,
    user: Dict[str, Any] = Depends(
        require_roles("PARKING_ATTENDANT", "OPERATIONS_MANAGER")
    ),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return await _resolve_and_scan_qr(session, payload=payload, actor=user)


@router.post("/api/v1/bookings/scan-qr")
async def scan_venue_booking_qr(
    payload: QrScanRequest,
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return await _resolve_and_scan_qr(session, payload=payload, actor=user)


@router.post("/api/parking-sessions/exit")
async def log_parking_exit(
    payload: ParkingSessionExitRequest,
    user: Dict[str, Any] = Depends(
        require_roles("PARKING_ATTENDANT", "OPERATIONS_MANAGER")
    ),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "session": await PrivateNetworkService.record_exit(
            session, session_id=payload.session_id, notes=payload.notes, attendant=user
        )
    }


@router.post("/api/parking-sessions/{session_id}/incidents")
async def log_session_incident(
    session_id: str,
    payload: IncidentReportRequest,
    user: Dict[str, Any] = Depends(
        require_roles("PARKING_ATTENDANT", "OPERATIONS_MANAGER", "PROPERTY_OWNER")
    ),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "incident": await PrivateNetworkService.report_incident(
            session, session_id=session_id, payload=payload, actor=user
        )
    }


# ---------------------------------------------------------------------------
# 4. OWNER COMPENSATION, SETTLEMENTS & OPERATING EXPENSES
# ---------------------------------------------------------------------------


@router.get("/api/owner-compensation/rates")
async def list_compensation_rates(
    property_id: Optional[str] = Query(default=None),
    user: Dict[str, Any] = Depends(
        require_roles("FINANCE_MANAGER", "OPERATIONS_MANAGER", "PROPERTY_OWNER")
    ),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    stmt = select(OwnerCompensationRateModel).order_by(
        OwnerCompensationRateModel.created_at_ms.desc()
    )
    if property_id:
        stmt = stmt.where(OwnerCompensationRateModel.property_id == property_id)
    rows = (await session.scalars(stmt)).all()
    return {"rates": [r.to_dict() for r in rows]}


@router.post("/api/owner-compensation/rates")
async def set_compensation_rate(
    payload: CompensationRateRequest,
    user: Dict[str, Any] = Depends(require_roles("FINANCE_MANAGER", "OPERATIONS_MANAGER")),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    rate = await PrivateNetworkService.configure_compensation_rate(
        session, payload=payload, actor=user
    )
    return {"rate": rate}


@router.get("/api/owner-payouts")
async def list_owner_payouts(
    property_id: Optional[str] = Query(default=None),
    user: Dict[str, Any] = Depends(
        require_roles("FINANCE_MANAGER", "OPERATIONS_MANAGER", "PROPERTY_OWNER")
    ),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    canon = canonical_role(user["role"])
    if canon == "PROPERTY_OWNER":
        owner = await session.scalar(
            select(PropertyOwnerModel).where(
                (PropertyOwnerModel.user_id == user["id"])
                | (PropertyOwnerModel.email == user["identifier"].lower())
            )
        )
        if not owner:
            return {"settlements": [], "payouts": []}
        s_stmt = select(OwnerSettlementModel).where(OwnerSettlementModel.owner_id == owner.id)
        p_stmt = select(OwnerPayoutModel).where(OwnerPayoutModel.owner_id == owner.id)
    else:
        s_stmt = select(OwnerSettlementModel)
        p_stmt = select(OwnerPayoutModel)

    if property_id:
        s_stmt = s_stmt.where(OwnerSettlementModel.property_id == property_id)
        p_stmt = p_stmt.where(OwnerPayoutModel.property_id == property_id)

    settlements = (
        await session.scalars(s_stmt.order_by(OwnerSettlementModel.created_at_ms.desc()))
    ).all()
    payouts = (
        await session.scalars(p_stmt.order_by(OwnerPayoutModel.paid_at_ms.desc()))
    ).all()
    return {
        "settlements": [s.to_dict() for s in settlements],
        "payouts": [p.to_dict() for p in payouts],
    }


@router.post("/api/owner-settlements/calculate")
async def calculate_owner_settlement(
    payload: SettlementCalculateRequest,
    user: Dict[str, Any] = Depends(require_roles("FINANCE_MANAGER", "OPERATIONS_MANAGER")),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "settlement": await PrivateNetworkService.calculate_settlement(
            session, payload=payload, actor=user
        )
    }


@router.post("/api/owner-settlements/{settlement_id}/approve")
async def approve_owner_settlement(
    settlement_id: str,
    user: Dict[str, Any] = Depends(require_roles("FINANCE_MANAGER")),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "settlement": await PrivateNetworkService.approve_settlement(
            session, settlement_id=settlement_id, actor=user
        )
    }


@router.post("/api/owner-settlements/{settlement_id}/pay")
async def pay_owner_settlement(
    settlement_id: str,
    payload: SettlementPayRequest,
    user: Dict[str, Any] = Depends(require_roles("FINANCE_MANAGER")),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return await PrivateNetworkService.pay_settlement(
        session, settlement_id=settlement_id, payload=payload, actor=user
    )


@router.post("/api/private-network/expenses")
async def record_operating_expense(
    payload: OperatingExpenseRequest,
    user: Dict[str, Any] = Depends(require_roles("FINANCE_MANAGER", "OPERATIONS_MANAGER")),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "expense": await PrivateNetworkService.record_expense(
            session, payload=payload, actor=user
        )
    }


# ---------------------------------------------------------------------------
# 5. PARKVIEW MONTHLY SUBSCRIPTIONS
# ---------------------------------------------------------------------------


@router.get("/api/monthly-parking/plans")
async def list_monthly_plans(
    property_id: Optional[str] = Query(default=None),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    stmt = select(SubscriptionPlanModel).where(SubscriptionPlanModel.active.is_(True))
    if property_id:
        stmt = stmt.where(
            (SubscriptionPlanModel.property_id == property_id)
            | (SubscriptionPlanModel.property_id.is_(None))
        )
    rows = (await session.scalars(stmt)).all()
    return {"plans": [r.to_dict() for r in rows]}


@router.post("/api/monthly-parking/plans")
async def create_monthly_plan(
    payload: SubscriptionPlanCreateRequest,
    user: Dict[str, Any] = Depends(require_roles("OPERATIONS_MANAGER", "FINANCE_MANAGER")),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    plan = SubscriptionPlanModel(
        id=f"plan-{uuid.uuid4().hex[:8]}",
        property_id=payload.property_id,
        name=payload.name,
        duration_months=payload.duration_months,
        price=payload.price,
        vehicle_type=payload.vehicle_type,
        active=True,
    )
    session.add(plan)
    await session.commit()
    await session.refresh(plan)
    return {"plan": plan.to_dict()}


@router.post("/api/monthly-parking/subscriptions")
async def create_monthly_subscription(
    payload: SubscriptionCreateRequest,
    user: Dict[str, Any] = Depends(require_roles("CUSTOMER", "OPERATIONS_MANAGER")),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "subscription": await PrivateNetworkService.subscribe_monthly(
            session, payload=payload, customer=user
        )
    }


@router.get("/api/monthly-parking/subscriptions/my")
async def list_my_subscriptions(
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    rows = (
        await session.scalars(
            select(MonthlySubscriptionModel)
            .where(MonthlySubscriptionModel.customer_user_id == user["id"])
            .order_by(MonthlySubscriptionModel.created_at_ms.desc())
        )
    ).all()
    return {"subscriptions": [r.to_dict() for r in rows]}


@router.post("/api/monthly-parking/subscriptions/{subscription_id}/cancel")
async def cancel_monthly_subscription(
    subscription_id: str,
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "subscription": await PrivateNetworkService.cancel_subscription(
            session, subscription_id=subscription_id, actor=user
        )
    }


@router.post("/api/monthly-parking/subscriptions/{subscription_id}/renew")
async def renew_monthly_subscription(
    subscription_id: str,
    user: Dict[str, Any] = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    sub = await session.get(MonthlySubscriptionModel, subscription_id)
    if not sub:
        raise HTTPException(status_code=404, detail="Subscription not found")
    sub.status = "active"
    sub.auto_renew = True
    await record_audit_log(
        session,
        actor_user_id=user["id"],
        actor_role=user["role"],
        action="MONTHLY_SUBSCRIPTION_RENEWED",
        entity_type="monthly_subscription",
        entity_id=subscription_id,
    )
    await session.commit()
    await session.refresh(sub)
    return {"subscription": sub.to_dict()}


# ---------------------------------------------------------------------------
# 6. PARKVIEW AUTOCARE SERVICES
# ---------------------------------------------------------------------------


@router.get("/api/autocare/services")
async def list_autocare_services(
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    rows = (
        await session.scalars(
            select(AutoCareServiceModel).where(AutoCareServiceModel.active.is_(True))
        )
    ).all()
    return {"services": [r.to_dict() for r in rows]}


@router.post("/api/autocare/services")
async def create_autocare_service(
    payload: AutoCareServiceCreateRequest,
    user: Dict[str, Any] = Depends(require_roles("OPERATIONS_MANAGER", "FINANCE_MANAGER")),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    svc = AutoCareServiceModel(
        id=f"ac-{uuid.uuid4().hex[:8]}",
        tier=payload.tier,
        name=payload.name,
        description=payload.description,
        washes_per_month=payload.washes_per_month,
        interior_cleans_per_month=payload.interior_cleans_per_month,
        price=payload.price,
        active=True,
    )
    session.add(svc)
    await session.commit()
    await session.refresh(svc)
    return {"service": svc.to_dict()}


@router.get("/api/autocare/providers")
async def list_autocare_providers(
    user: Dict[str, Any] = Depends(
        require_roles("OPERATIONS_MANAGER", "AUTOCARE_PROVIDER")
    ),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    rows = (await session.scalars(select(AutoCareProviderModel))).all()
    return {"providers": [r.to_dict() for r in rows]}


@router.post("/api/autocare/providers")
async def create_autocare_provider(
    payload: AutoCareProviderCreateRequest,
    user: Dict[str, Any] = Depends(require_roles("OPERATIONS_MANAGER")),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    prov = AutoCareProviderModel(
        id=f"prov-{uuid.uuid4().hex[:8]}",
        full_name=payload.full_name.strip(),
        mobile=payload.mobile.strip(),
        assigned_property_id=payload.assigned_property_id,
        verified=True,
        rating=5.0,
        active=True,
    )
    session.add(prov)
    await session.commit()
    await session.refresh(prov)
    return {"provider": prov.to_dict()}


@router.post("/api/autocare/bookings")
async def create_autocare_booking(
    payload: AutoCareBookingCreateRequest,
    user: Dict[str, Any] = Depends(require_roles("CUSTOMER", "OPERATIONS_MANAGER")),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "booking": await PrivateNetworkService.book_autocare(
            session, payload=payload, customer=user
        )
    }


@router.get("/api/autocare/bookings")
async def list_autocare_bookings(
    user: Dict[str, Any] = Depends(
        require_roles("CUSTOMER", "AUTOCARE_PROVIDER", "OPERATIONS_MANAGER")
    ),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    canon = canonical_role(user["role"])
    stmt = select(AutoCareBookingModel).order_by(AutoCareBookingModel.created_at_ms.desc())
    if canon == "CUSTOMER":
        stmt = stmt.where(AutoCareBookingModel.customer_user_id == user["id"])
    elif canon == "AUTOCARE_PROVIDER":
        provider = await session.scalar(
            select(AutoCareProviderModel).where(
                AutoCareProviderModel.user_id == user["id"],
                AutoCareProviderModel.active.is_(True),
            )
        )
        if not provider:
            raise HTTPException(status_code=403, detail="No active AutoCare provider profile is linked to this account")
        stmt = stmt.where(AutoCareBookingModel.provider_id == provider.id)
    rows = (await session.scalars(stmt)).all()
    return {"bookings": [r.to_dict() for r in rows]}


@router.patch("/api/autocare/bookings/{booking_id}/status")
async def update_autocare_booking_status(
    booking_id: str,
    payload: AutoCareBookingStatusRequest,
    user: Dict[str, Any] = Depends(
        require_roles("AUTOCARE_PROVIDER", "OPERATIONS_MANAGER", "CUSTOMER")
    ),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "booking": await PrivateNetworkService.update_autocare_status(
            session, booking_id=booking_id, payload=payload, actor=user
        )
    }


# ---------------------------------------------------------------------------
# 7. ADMIN PRIVATE PARKING NETWORK OVERVIEW
# ---------------------------------------------------------------------------


@router.get("/api/private-network/admin/overview")
async def private_network_admin_overview(
    user: Dict[str, Any] = Depends(
        require_roles("OPERATIONS_MANAGER", "FINANCE_MANAGER")
    ),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return await PrivateNetworkService.get_admin_overview(session)

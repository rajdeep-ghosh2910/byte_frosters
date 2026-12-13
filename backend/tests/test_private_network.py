from __future__ import annotations

import time
from datetime import date, timedelta
import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture()
def client() -> TestClient:
    with TestClient(app) as c:
        yield c


def _login(client: TestClient, role: str, identifier: str) -> str:
    resp = client.post(
        "/api/v1/auth/login",
        json={"role": role, "identifier": identifier, "secret": "482910", "use_otp": True},
    )
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


def test_qr_requires_a_saved_booking(client: TestClient) -> None:
    response = client.get("/api/v1/bookings/PV-NOT-SAVED/qr")
    assert response.status_code == 404


def test_private_parking_network_end_to_end(client: TestClient) -> None:
    owner_token = _login(client, "property_owner", "partner@parkview.in")
    ops_token = _login(client, "operations_manager", "ops@parkview.in")
    fin_token = _login(client, "finance_manager", "finance@parkview.in")
    att_token = _login(client, "parking_attendant", "attendant@parkview.in")
    cust_token = _login(client, "driver", "+91 98300 41290")
    autocare_token = _login(client, "autocare_provider", "autocare@parkview.in")

    # 1. Property Owner applies (legal_declaration required, status starts as Submitted)
    apply_resp = client.post(
        "/api/private-properties/apply",
        headers={"Authorization": f"Bearer {owner_token}"},
        json={
            "full_name": "Debashis Ghosh",
            "mobile": "+91 98311 22001",
            "email": "partner@parkview.in",
            "owner_address": "18 Hindustan Park, Kolkata 700029",
            "identity_type": "Aadhaar",
            "identity_ref": "XXXX-XXXX-4419",
            "property_name": "Hindustan Park Courtyard",
            "full_address": "18 Hindustan Park, Gariahat, Kolkata 700029",
            "neighborhood": "Gariahat",
            "lat": 22.5194,
            "lng": 88.3629,
            "property_type": "Private garage",
            "approx_area_sqft": 1800,
            "estimated_capacity": 6,
            "vehicle_types": ["Two-wheelers", "Cars", "SUVs"],
            "facilities": {
                "covered": True,
                "gated": True,
                "cctv": True,
                "lighting": True,
                "electricity": True,
                "water": True,
                "roadAccess": True,
                "security": True,
            },
            "documents": [
                {
                    "doc_type": "ownership_proof",
                    "file_name": "deed.pdf",
                    "mime_type": "application/pdf",
                    "content_data": "data:application/pdf;base64,JVBERi0=",
                }
            ],
            "legal_declaration": True,
        },
    )
    assert apply_resp.status_code == 200, apply_resp.text
    prop = apply_resp.json()["property"]
    prop_id = prop["id"]
    assert prop["status"] == "Submitted"
    assert prop["propertyCode"] is None

    info_request = client.patch(
        f"/api/private-properties/{prop_id}/status",
        headers={"Authorization": f"Bearer {ops_token}"},
        json={
            "status": "More Information Required",
            "verification_notes": "Please attach an updated ownership document.",
        },
    )
    assert info_request.status_code == 200
    assert info_request.json()["property"]["status"] == "More Information Required"

    resubmission = client.patch(
        f"/api/private-properties/{prop_id}/application",
        headers={"Authorization": f"Bearer {owner_token}"},
        json={
            "full_name": "Debashis Ghosh",
            "mobile": "+91 98311 22001",
            "email": "partner@parkview.in",
            "owner_address": "18 Hindustan Park, Kolkata 700029",
            "identity_type": "Aadhaar",
            "identity_ref": "XXXX-XXXX-4419",
            "property_name": "Hindustan Park Courtyard",
            "full_address": "18 Hindustan Park, Gariahat, Kolkata 700029",
            "neighborhood": "Gariahat",
            "lat": 22.5194,
            "lng": 88.3629,
            "property_type": "Private garage",
            "approx_area_sqft": 1800,
            "estimated_capacity": 6,
            "vehicle_types": ["Two-wheelers", "Cars", "SUVs"],
            "facilities": {"covered": True, "gated": True},
            "documents": [
                {
                    "doc_type": "ownership_proof",
                    "file_name": "updated-deed.pdf",
                    "mime_type": "application/pdf",
                    "content_data": "data:application/pdf;base64,JVBERi0=",
                }
            ],
            "legal_declaration": True,
        },
    )
    assert resubmission.status_code == 200, resubmission.text
    assert resubmission.json()["property"]["status"] == "Under Review"
    detail_after_resubmission = client.get(
        f"/api/private-properties/{prop_id}",
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert len(detail_after_resubmission.json()["documents"]) == 2

    # 2. Ops records inspection -> sets verified_capacity and approves with PV-KOL-XXX code
    insp_resp = client.post(
        f"/api/private-properties/{prop_id}/inspection",
        headers={"Authorization": f"Bearer {ops_token}"},
        json={
            "scheduled_date": "2026-11-28",
            "result": "passed",
            "verified_capacity": 6,
            "notes": "Gated courtyard verified, 6 clear car bays.",
        },
    )
    assert insp_resp.status_code == 200, insp_resp.text
    prop_after_insp = insp_resp.json()["property"]
    assert prop_after_insp["status"] == "Approved"
    assert prop_after_insp["propertyCode"].startswith("PV-KOL-")

    # 3. Configure contractual owner compensation rate & activate property
    act_resp = client.patch(
        f"/api/private-properties/{prop_id}/status",
        headers={"Authorization": f"Bearer {ops_token}"},
        json={
            "status": "Active",
            "verified_capacity": 6,
            "hourly_rate": 60,
            "daily_rate": 400,
            "compensation_rate_per_slot_day": 60,
            "verification_notes": "Agreement signed and activated.",
        },
    )
    assert act_resp.status_code == 200, act_resp.text
    assert act_resp.json()["property"]["status"] == "Active"
    assert act_resp.json()["location"]["category"] == "PRIVATE_PROPERTY"

    # 4. Customer discovers approved PRIVATE_PROPERTY in unified search & locations
    search_resp = client.get(
        "/api/private-parking/search?covered=true&security=true&vehicle_type=Cars"
    )
    assert search_resp.status_code == 200
    assert any(p["id"] == prop_id for p in search_resp.json()["properties"])

    locs_resp = client.get("/api/v1/locations")
    assert any(l["category"] == "PRIVATE_PROPERTY" for l in locs_resp.json()["locations"])

    # 5. Customer books slot P-A01; overlapping booking on P-A01 is blocked (409)
    now_ms = int(time.time() * 1000)
    bk_resp = client.post(
        "/api/private-parking/bookings",
        headers={"Authorization": f"Bearer {cust_token}"},
        json={
            "property_id": prop_id,
            "slot_id": "P-A01",
            "vehicle_reg": "WB02AN4821",
            "vehicle_type": "Cars",
            "booking_mode": "hourly",
            "start_time_ms": now_ms + 60_000,
            "end_time_ms": now_ms + 7_260_000,
        },
    )
    assert bk_resp.status_code == 200, bk_resp.text
    booking = bk_resp.json()["booking"]
    assert len(booking["bookingPin"]) == 6

    overlap_resp = client.post(
        "/api/private-parking/bookings",
        headers={"Authorization": f"Bearer {cust_token}"},
        json={
            "property_id": prop_id,
            "slot_id": "P-A01",
            "vehicle_reg": "WB06K1904",
            "vehicle_type": "Cars",
            "booking_mode": "hourly",
            "start_time_ms": now_ms + 120_000,
            "end_time_ms": now_ms + 3_600_000,
        },
    )
    assert overlap_resp.status_code == 409

    # 6. ParkView Monthly subscriber receives dedicated reserved slot (cannot be booked by others)
    plans = client.get("/api/monthly-parking/plans").json()["plans"]
    sub_resp = client.post(
        "/api/monthly-parking/subscriptions",
        headers={"Authorization": f"Bearer {cust_token}"},
        json={
            "plan_id": plans[0]["id"],
            "property_id": prop_id,
            "vehicle_reg": "WB02SUB99",
            "start_date": "2026-11-28",
            "auto_renew": True,
        },
    )
    assert sub_resp.status_code == 200, sub_resp.text
    reserved_slot = sub_resp.json()["subscription"]["reservedSlotId"]

    reserved_conflict = client.post(
        "/api/private-parking/bookings",
        headers={"Authorization": f"Bearer {cust_token}"},
        json={
            "property_id": prop_id,
            "slot_id": reserved_slot,
            "vehicle_reg": "WB02OTHER",
            "vehicle_type": "Cars",
            "booking_mode": "hourly",
            "start_time_ms": now_ms + 10_000_000,
            "end_time_ms": now_ms + 13_600_000,
        },
    )
    assert reserved_conflict.status_code == 409

    # 7. Attendant registration, assignment, entry/exit & RBAC check
    att_create = client.post(
        "/api/attendants",
        headers={"Authorization": f"Bearer {ops_token}"},
        json={
            "full_name": "Raju Das",
            "mobile": "+91 98300 99881",
            "email": "attendant@parkview.in",
            "id_proof_ref": "ID-ATT-01",
            "assigned_property_id": prop_id,
            "monthly_salary": 14000,
        },
    )
    assert att_create.status_code == 200

    # Attendant CANNOT change compensation rates (403)
    att_forbidden = client.post(
        "/api/owner-compensation/rates",
        headers={"Authorization": f"Bearer {att_token}"},
        json={"property_id": prop_id, "rate_per_occupied_slot_day": 100},
    )
    assert att_forbidden.status_code == 403

    # Fetch real PNG QR pass for confirmed booking & verify QR image scan + entry check-in
    qr_resp = client.get(
        f"/api/private-parking/bookings/{booking['id']}/qr",
        headers={"Authorization": f"Bearer {cust_token}"},
    )
    assert qr_resp.status_code == 200, qr_resp.text
    qr_data_url = qr_resp.json()["qrImageDataUrl"]
    assert qr_data_url.startswith("data:image/png;base64,")

    scan_preview = client.post(
        "/api/parking-sessions/scan-qr",
        headers={"Authorization": f"Bearer {att_token}"},
        json={"property_id": prop_id, "qr_image_b64": qr_data_url, "check_in": False},
    )
    assert scan_preview.status_code == 200, scan_preview.text
    assert scan_preview.json()["verified"] is True
    assert scan_preview.json()["decodedPayload"] == booking["qrPayload"]

    entry_resp = client.post(
        "/api/parking-sessions/scan-qr",
        headers={"Authorization": f"Bearer {att_token}"},
        json={
            "property_id": prop_id,
            "qr_image_b64": qr_data_url,
            "check_in": True,
        },
    )
    assert entry_resp.status_code == 200, entry_resp.text
    assert entry_resp.json()["checkedIn"] is True
    session_id = entry_resp.json()["session"]["id"]

    exit_resp = client.post(
        "/api/parking-sessions/exit",
        headers={"Authorization": f"Bearer {att_token}"},
        json={"session_id": session_id, "notes": "Clean exit"},
    )
    assert exit_resp.status_code == 200
    assert exit_resp.json()["session"]["status"] == "completed"

    # 7b. Advance M-Ticket Booking (Aditya's flow): Payment Authorisation + QR generation & full venue scan details
    locs = client.get("/api/v1/locations").json()["locations"]
    quest = next(loc for loc in locs if loc["id"] == "quest-mall")
    quest_zone = quest["zones"][0]
    quest_slot = next(s for s in quest_zone["slots"] if s["status"] == "available")

    # Reject invalid UPI PIN (0000) before authorisation
    bad_pay = client.post(
        "/api/v1/payments/authorise",
        headers={"Authorization": f"Bearer {cust_token}"},
        json={
            "location_id": "quest-mall",
            "zone_id": quest_zone["id"],
            "slot_id": quest_slot["id"],
            "payment_method": "upi",
            "amount": 180,
            "upi_id": "aarav.sen@okaxis",
            "upi_pin": "0000",
        },
    )
    assert bad_pay.status_code == 402

    # Valid ParkView Wallet authorisation + booking confirmation debits wallet balance
    wallet_before = client.get(
        "/api/v1/wallet", headers={"Authorization": f"Bearer {cust_token}"}
    ).json()["balance"]
    if wallet_before < 180:
        topup_resp = client.post(
            "/api/v1/wallet/topup",
            headers={"Authorization": f"Bearer {cust_token}"},
            json={"amount": 500},
        )
        assert topup_resp.status_code == 200
        wallet_before = topup_resp.json()["balance"]
    auth_pay = client.post(
        "/api/v1/payments/authorise",
        headers={"Authorization": f"Bearer {cust_token}"},
        json={
            "location_id": "quest-mall",
            "zone_id": quest_zone["id"],
            "slot_id": quest_slot["id"],
            "payment_method": "wallet",
            "amount": 180,
            "wallet_confirm": True,
        },
    )
    assert auth_pay.status_code == 200, auth_pay.text
    pay_auth_id = auth_pay.json()["authorisation"]["paymentAuthId"]
    assert pay_auth_id.startswith("PAY-AUTH-")

    adv_resp = client.post(
        "/api/v1/bookings",
        headers={"Authorization": f"Bearer {cust_token}"},
        json={
            "location_id": "quest-mall",
            "zone_id": quest_zone["id"],
            "slot_id": quest_slot["id"],
            "payment_method": "wallet",
            "payment_auth_id": pay_auth_id,
            "booking_date": "2026-11-28",
            "time_slot": "04:00 PM",
            "duration_hours": 3,
            "vehicle_number": "WB 02 XY 9090",
            "total_amount": 180,
        },
    )
    assert adv_resp.status_code == 200, adv_resp.text
    adv_booking = adv_resp.json()["booking"]
    assert adv_booking["paymentAuthId"] == pay_auth_id
    wallet_after = client.get(
        "/api/v1/wallet", headers={"Authorization": f"Bearer {cust_token}"}
    ).json()["balance"]
    assert wallet_after == wallet_before - 180
    assert adv_booking["bookingCode"].startswith("BMS-PV-")
    assert adv_booking["vehicleNumber"] == "WB 02 XY 9090"
    assert adv_booking["durationHours"] == 3
    assert adv_booking["totalAmount"] == 180

    adv_qr_resp = client.get(
        f"/api/v1/bookings/{adv_booking['id']}/qr",
        headers={"Authorization": f"Bearer {cust_token}"},
    )
    assert adv_qr_resp.status_code == 200, adv_qr_resp.text
    adv_qr_data = adv_qr_resp.json()
    assert adv_qr_data["qrImageDataUrl"].startswith("data:image/png;base64,")
    assert adv_qr_data["qrPayload"].startswith(("http://", "https://"))
    assert f"/pass/{adv_booking['id']}" in adv_qr_data["qrPayload"]
    assert adv_qr_data["venuePass"]["bookingType"] == "Advance M-Ticket"

    # Public phone-scanned pass lookup returns full driver name, venue, spot & ticket details
    public_pass_resp = client.get(f"/api/v1/bookings/pass/{adv_booking['id']}")
    assert public_pass_resp.status_code == 200, public_pass_resp.text
    pub_vp = public_pass_resp.json()["venuePass"]
    assert pub_vp["driverName"] == "Aarav Sen"
    assert pub_vp["venueName"] == quest["name"]
    assert pub_vp["slotId"] == quest_slot["id"]
    assert pub_vp["vehicleNumber"] == "WB 02 XY 9090"

    adv_scan_resp = client.post(
        "/api/v1/bookings/scan-qr",
        headers={"Authorization": f"Bearer {att_token}"},
        json={"qr_image_b64": adv_qr_data["qrImageDataUrl"], "check_in": True},
    )
    assert adv_scan_resp.status_code == 200, adv_scan_resp.text
    scan_json = adv_scan_resp.json()
    assert scan_json["verified"] is True
    assert scan_json["checkedIn"] is True
    venue_pass = scan_json["venuePass"]
    assert venue_pass["bookingType"] == "Advance M-Ticket"
    assert venue_pass["bookingCode"] == adv_booking["bookingCode"]
    assert venue_pass["vehicleNumber"] == "WB 02 XY 9090"
    assert venue_pass["durationHours"] == 3
    assert venue_pass["amountPaid"] == 180
    assert venue_pass["bookingDate"] == "2026-11-28"
    assert venue_pass["timeSlot"] == "04:00 PM"
    assert venue_pass["overtimeRate"] == quest["pricePerHour"]
    assert venue_pass["nonCancellable"] is True
    assert venue_pass["status"] == "checked_in"

    # 8. AutoCare booking & status update (revenue recorded separately)
    ac_services = client.get("/api/autocare/services").json()["services"]
    ac_book = client.post(
        "/api/autocare/bookings",
        headers={"Authorization": f"Bearer {cust_token}"},
        json={
            "service_id": ac_services[0]["id"],
            "property_id": prop_id,
            "vehicle_reg": "WB02AN4821",
            "scheduled_date": (date.today() + timedelta(days=1)).isoformat(),
        },
    )
    assert ac_book.status_code == 200
    ac_id = ac_book.json()["booking"]["id"]

    invalid_ac_date = client.post(
        "/api/autocare/bookings",
        headers={"Authorization": f"Bearer {cust_token}"},
        json={
            "service_id": ac_services[0]["id"],
            "property_id": prop_id,
            "vehicle_reg": "WB02AN4821",
            "scheduled_date": "2020-01-01",
        },
    )
    assert invalid_ac_date.status_code == 422

    provider_jobs = client.get(
        "/api/autocare/bookings",
        headers={"Authorization": f"Bearer {autocare_token}"},
    )
    assert provider_jobs.status_code == 200
    assert any(job["id"] == ac_id for job in provider_jobs.json()["bookings"])

    ac_start = client.patch(
        f"/api/autocare/bookings/{ac_id}/status",
        headers={"Authorization": f"Bearer {autocare_token}"},
        json={"status": "in_progress"},
    )
    assert ac_start.status_code == 200, ac_start.text
    assert ac_start.json()["booking"]["status"] == "in_progress"

    ac_upd = client.patch(
        f"/api/autocare/bookings/{ac_id}/status",
        headers={"Authorization": f"Bearer {autocare_token}"},
        json={"status": "completed"},
    )
    assert ac_upd.status_code == 200
    assert ac_upd.json()["booking"]["status"] == "completed"

    ac_rating = client.patch(
        f"/api/autocare/bookings/{ac_id}/status",
        headers={"Authorization": f"Bearer {cust_token}"},
        json={"status": "completed", "rating": 5, "feedback": "Sparkling clean!"},
    )
    assert ac_rating.status_code == 200
    assert ac_rating.json()["booking"]["rating"] == 5

    # 9. Occupancy settlement calculation + Finance Manager approval & payout gate
    month_str = time.strftime("%Y-%m", time.gmtime())
    calc = client.post(
        "/api/owner-settlements/calculate",
        headers={"Authorization": f"Bearer {fin_token}"},
        json={"property_id": prop_id, "period_month": month_str, "operating_days": 30},
    )
    assert calc.status_code == 200, calc.text
    settlement = calc.json()["settlement"]
    assert settlement["billableOccupiedSlotDays"] >= 30.0  # includes active monthly sub!
    assert settlement["netPayout"] > 0

    # Cannot pay before finance approval (409)
    premature_pay = client.post(
        f"/api/owner-settlements/{settlement['id']}/pay",
        headers={"Authorization": f"Bearer {fin_token}"},
        json={"payment_method": "IMPS"},
    )
    assert premature_pay.status_code == 409

    # Property owner cannot approve own settlement (403)
    owner_approve_forbidden = client.post(
        f"/api/owner-settlements/{settlement['id']}/approve",
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert owner_approve_forbidden.status_code == 403

    # Finance manager approves and pays
    app_resp = client.post(
        f"/api/owner-settlements/{settlement['id']}/approve",
        headers={"Authorization": f"Bearer {fin_token}"},
    )
    assert app_resp.status_code == 200
    assert app_resp.json()["settlement"]["status"] == "finance_approved"

    pay_resp = client.post(
        f"/api/owner-settlements/{settlement['id']}/pay",
        headers={"Authorization": f"Bearer {fin_token}"},
        json={"payment_method": "NEFT"},
    )
    assert pay_resp.status_code == 200
    assert pay_resp.json()["settlement"]["status"] == "paid"

    # 10. Owner views payouts and admin overview reflects real DB records
    owner_payouts = client.get(
        "/api/owner-payouts",
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert owner_payouts.status_code == 200
    assert len(owner_payouts.json()["payouts"]) >= 1

    overview = client.get(
        "/api/private-network/admin/overview",
        headers={"Authorization": f"Bearer {fin_token}"},
    )
    assert overview.status_code == 200
    kpis = overview.json()["kpis"]
    assert kpis["activeProperties"] >= 1
    assert kpis["autoCareRevenue"] >= ac_services[0]["price"]
    assert kpis["monthlySubscriptionRevenue"] >= plans[0]["price"]


def test_qr_generate_and_booking_code_lookup(client: TestClient) -> None:
    from app.qr_service import decode_qr_image_b64

    cust_token = _login(client, "driver", "+91 98300 41290")
    locs = client.get("/api/v1/locations").json()["locations"]
    quest = next(loc for loc in locs if loc["id"] == "quest-mall")
    zone = quest["zones"][0]
    slot = next(s for s in zone["slots"] if s["status"] == "available")

    booking_resp = client.post(
        "/api/v1/bookings",
        headers={"Authorization": f"Bearer {cust_token}"},
        json={
            "location_id": "quest-mall",
            "zone_id": zone["id"],
            "slot_id": slot["id"],
            "payment_method": "upi",
            "booking_date": "Today, 28 Nov",
            "time_slot": "06:00 PM – 2 hrs",
            "duration_hours": 2,
            "vehicle_number": "WB-02-AK-9142",
            "total_amount": 120,
        },
    )
    assert booking_resp.status_code == 200, booking_resp.text
    booking = booking_resp.json()["booking"]

    # Fetch QR by BMS bookingCode as well as booking ID
    by_code = client.get(f"/api/v1/bookings/{booking['bookingCode']}/qr")
    assert by_code.status_code == 200, by_code.text
    code_data = by_code.json()
    assert code_data["qrImageDataUrl"].startswith("data:image/png;base64,")
    assert decode_qr_image_b64(code_data["qrImageDataUrl"]) == code_data["qrPayload"]

    # Stateless /api/qr/generate fallback endpoint
    payload = f"PARKVIEW:MTICKET:{booking['id']}:quest-mall:{slot['id']}"
    stateless = client.get(f"/api/qr/generate?payload={payload}")
    assert stateless.status_code == 200, stateless.text
    stateless_url = stateless.json()["qrImageDataUrl"]
    assert stateless_url.startswith("data:image/png;base64,")
    assert decode_qr_image_b64(stateless_url) == payload

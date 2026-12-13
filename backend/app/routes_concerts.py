from __future__ import annotations

from datetime import date
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .concert_schemas import (
    AdditionalCapacityRequest,
    ConcertApprovalRequest,
    ConcertCancellationRequest,
    ConcertCreateRequest,
    ConcertUpdateRequest,
    ConcertWorkflowDecision,
    ConcertAllocationRequest,
    CoordinationPaymentRequest,
    CoordinationRefundRequest,
)
from .db import get_db_session
from .private_models import PrivatePropertyModel
from .rbac import require_roles
from .services.concert_service import ConcertService

router = APIRouter(prefix="/api/v1/organizer/concerts", tags=["Concert Organizer"])
organizer_only = require_roles("organizer")
operations_only = require_roles("operations_manager")
finance_or_operations = require_roles("finance_manager", "operations_manager")


@router.get("")
async def list_concerts(
    user: Dict[str, Any] = Depends(organizer_only),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "concerts": await ConcertService.list_concerts(session, user["id"])
    }


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_concert(
    payload: ConcertCreateRequest,
    user: Dict[str, Any] = Depends(organizer_only),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "concert": await ConcertService.create_concert(session, user["id"], payload)
    }


@router.get("/admin/queue")
async def get_operations_queue(
    _: Dict[str, Any] = Depends(operations_only),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "concerts": await ConcertService.list_pending_concerts(session),
        "requests": await ConcertService.list_pending_requests(session),
    }


@router.get("/admin/concerts")
async def list_admin_concerts(
    _: Dict[str, Any] = Depends(finance_or_operations),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {"concerts": await ConcertService.list_admin_concerts(session)}


@router.get("/admin/providers")
async def list_allocatable_providers(
    _: Dict[str, Any] = Depends(operations_only),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    providers = (
        await session.scalars(
            select(PrivatePropertyModel)
            .where(
                PrivatePropertyModel.status == "Active",
                PrivatePropertyModel.linked_location_id.is_not(None),
                PrivatePropertyModel.verified_capacity.is_not(None),
            )
            .order_by(PrivatePropertyModel.property_name)
        )
    ).all()
    return {
        "providers": [
            {
                "id": provider.id,
                "name": provider.property_name,
                "address": provider.full_address,
                "locationId": provider.linked_location_id,
                "verifiedCapacity": provider.verified_capacity,
            }
            for provider in providers
        ]
    }


@router.post("/admin/{concert_id}/approval")
async def review_concert(
    concert_id: str,
    payload: ConcertApprovalRequest,
    user: Dict[str, Any] = Depends(operations_only),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "concert": await ConcertService.review_concert(
            session,
            concert_id,
            approved=payload.approved,
            notes=payload.notes,
            reviewer_id=user["id"],
        )
    }


@router.put("/admin/{concert_id}/allocations")
async def allocate_providers(
    concert_id: str,
    payload: ConcertAllocationRequest,
    user: Dict[str, Any] = Depends(operations_only),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "concert": await ConcertService.allocate_providers(
            session,
            concert_id,
            payload.allocations,
            assigned_by=user["id"],
        )
    }


@router.post("/admin/requests/{request_id}/review")
async def review_workflow_request(
    request_id: str,
    payload: ConcertWorkflowDecision,
    user: Dict[str, Any] = Depends(operations_only),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return await ConcertService.review_workflow_request(
        session,
        request_id,
        approved=payload.approved,
        notes=payload.notes,
        reviewer_id=user["id"],
    )


@router.post("/admin/{concert_id}/refund")
async def refund_coordination_payment(
    concert_id: str,
    payload: CoordinationRefundRequest,
    user: Dict[str, Any] = Depends(finance_or_operations),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "payment": await ConcertService.refund_payment(
            session,
            concert_id,
            payload.amount,
            reviewer_id=user["id"],
            reason=payload.reason,
        )
    }


@router.post("/admin/{concert_id}/complete")
async def complete_concert(
    concert_id: str,
    user: Dict[str, Any] = Depends(operations_only),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "concert": await ConcertService.complete_concert(
            session, concert_id, user["id"]
        )
    }


@router.get("/{concert_id}")
async def get_concert(
    concert_id: str,
    user: Dict[str, Any] = Depends(organizer_only),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "concert": await ConcertService.get_concert(
            session, concert_id, user["id"]
        )
    }


@router.patch("/{concert_id}")
async def update_concert(
    concert_id: str,
    payload: ConcertUpdateRequest,
    user: Dict[str, Any] = Depends(organizer_only),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "concert": await ConcertService.update_concert(
            session, concert_id, user["id"], payload
        )
    }


@router.post("/{concert_id}/submit")
async def submit_for_approval(
    concert_id: str,
    user: Dict[str, Any] = Depends(organizer_only),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "concert": await ConcertService.submit_for_approval(
            session, concert_id, user["id"]
        )
    }


@router.get("/{concert_id}/analytics")
async def get_analytics(
    concert_id: str,
    from_date: Optional[date] = Query(default=None),
    to_date: Optional[date] = Query(default=None),
    vehicle_category: Optional[str] = Query(
        default=None, pattern="^(two_wheeler|four_wheeler)$"
    ),
    provider_id: Optional[str] = Query(default=None),
    user: Dict[str, Any] = Depends(organizer_only),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return await ConcertService.get_analytics(
        session,
        concert_id,
        user["id"],
        from_date=from_date,
        to_date=to_date,
        vehicle_category=vehicle_category,
        provider_id=provider_id,
    )


@router.get("/{concert_id}/payments")
async def list_coordination_payments(
    concert_id: str,
    user: Dict[str, Any] = Depends(organizer_only),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "payments": await ConcertService.list_payments(
            session, concert_id, user["id"]
        )
    }


@router.post("/{concert_id}/payments")
async def initiate_coordination_payment(
    concert_id: str,
    payload: CoordinationPaymentRequest,
    user: Dict[str, Any] = Depends(organizer_only),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return await ConcertService.initiate_payment(
        session, concert_id, user["id"], payload.payment_method
    )


@router.get("/{concert_id}/invoice")
async def get_invoice(
    concert_id: str,
    user: Dict[str, Any] = Depends(organizer_only),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return await ConcertService.get_invoice(session, concert_id, user["id"])


@router.post("/{concert_id}/requests/additional-capacity")
async def request_additional_capacity(
    concert_id: str,
    payload: AdditionalCapacityRequest,
    user: Dict[str, Any] = Depends(organizer_only),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "request": await ConcertService.request_additional_capacity(
            session,
            concert_id,
            user["id"],
            payload.additional_capacity,
            payload.reason,
        )
    }


@router.post("/{concert_id}/requests/cancellation")
async def request_cancellation(
    concert_id: str,
    payload: ConcertCancellationRequest,
    user: Dict[str, Any] = Depends(organizer_only),
    session: AsyncSession = Depends(get_db_session),
) -> Dict[str, Any]:
    return {
        "request": await ConcertService.request_cancellation(
            session, concert_id, user["id"], payload.reason
        )
    }

from __future__ import annotations

import json
import time
import uuid
from typing import Any, Callable, Dict, Iterable, Optional

from fastapi import Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from .auth import get_current_user
from .private_models import PropertyAuditLogModel

# Canonical uppercase role names + mapping from legacy ParkView role strings
LEGACY_TO_CANONICAL = {
    "driver": "CUSTOMER",
    "customer": "CUSTOMER",
    "organizer": "ORGANIZER",
    "mall": "MALL",
    "government": "GOVERNMENT",
    "super_admin": "SUPER_ADMIN",
    "operations_manager": "OPERATIONS_MANAGER",
    "finance_manager": "FINANCE_MANAGER",
    "property_owner": "PROPERTY_OWNER",
    "parking_attendant": "PARKING_ATTENDANT",
    "autocare_provider": "AUTOCARE_PROVIDER",
}


def canonical_role(role: str) -> str:
    return LEGACY_TO_CANONICAL.get(role.strip().lower(), role.strip().upper())


def require_roles(*allowed_roles: str) -> Callable[..., Dict[str, Any]]:
    allowed_set = {canonical_role(r) for r in allowed_roles}

    async def _guard(
        user: Dict[str, Any] = Depends(get_current_user),
    ) -> Dict[str, Any]:
        user_canon = canonical_role(str(user.get("role", "")))
        if user_canon not in allowed_set and user_canon != "SUPER_ADMIN":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Role '{user.get('role')}' does not have permission for this action",
            )
        return user

    return _guard


async def record_audit_log(
    session: AsyncSession,
    *,
    actor_user_id: str,
    actor_role: str,
    action: str,
    entity_type: str,
    entity_id: str,
    details: Optional[Dict[str, Any]] = None,
) -> None:
    session.add(
        PropertyAuditLogModel(
            id=f"aud-{uuid.uuid4().hex[:10]}",
            actor_user_id=actor_user_id,
            actor_role=canonical_role(actor_role),
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            details_json=json.dumps(details or {}),
            created_at_ms=int(time.time() * 1000),
        )
    )

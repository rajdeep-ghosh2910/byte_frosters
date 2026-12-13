import asyncio
import pytest
from app.db import async_session_factory, init_db_and_seed
from app.db_models import ParkingSlotModel
from app.seed_data import build_initial_locations


@pytest.fixture(autouse=True)
def reset_seed_slots():
    async def _reset():
        await init_db_and_seed()
        async with async_session_factory() as session:
            for loc in build_initial_locations():
                for z in loc["zones"]:
                    for s in z["slots"]:
                        pk_id = f"{loc['id']}:{z['id']}:{s['id']}"
                        slot = await session.get(ParkingSlotModel, pk_id)
                        if slot:
                            slot.status = s["status"]
            await session.commit()
    asyncio.run(_reset())
    yield

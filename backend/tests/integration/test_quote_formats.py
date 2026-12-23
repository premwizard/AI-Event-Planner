"""Quotes saved by an older version of the app must still open."""

import uuid

from app.models.client_quote import ClientQuote
from app.models.event import Event

# A saved snapshot as format 1 wrote it. Never edit it: real quotes look like this forever.
SNAPSHOT_V1 = {
    "format": 1,
    "business_name": "Old Name",
    "currency": "INR",
    "client_name": "Old Client",
    "event_name": "Old Event",
    "event_type": "wedding",
    "event_date": "2025-02-03",
    "guest_count": 80,
    "charge_kind": "flat_fee",
    "charge_value": "50.00",
    "client_tax_rate": "10.00",
    "yearly_increase": "5.00",
    "price": {
        "lines": [
            {
                "category": "venue",
                "amount": "100.00",
                "low": "90.00",
                "high": "110.00",
                "basis": "past_events",
                "match_count": 1,
                "low_confidence": True,
            }
        ],
        "cost": "100.00",
        "cost_low": "90.00",
        "cost_high": "110.00",
        "fee": "50.00",
        "subtotal": "150.00",
        "tax": "15.00",
        "total": "165.00",
    },
    "similar_events": [
        {
            "id": "7b0c1f0e-52a5-4c55-9a51-0d3f6a3c9b11",
            "name": "Older Event",
            "guest_count": 75,
            "year": 2024,
            "charged_amount": None,
        }
    ],
}


async def test_version_1_snapshot_still_loads(planner_client, session, event):
    owner = (await session.get(Event, uuid.UUID(event.id))).workspace_id
    quote = ClientQuote(
        workspace_id=owner,
        event_id=uuid.UUID(event.id),
        version=1,
        total=SNAPSHOT_V1["price"]["total"],
        snapshot=SNAPSHOT_V1,
    )
    session.add(quote)
    await session.commit()

    r = await planner_client.get(f"/client-quotes/{quote.id}")
    assert r.status_code == 200
    # Fields added later may appear beside these, but none of these may change.
    assert r.json()["snapshot"].items() >= SNAPSHOT_V1.items()

    body = (await planner_client.get(f"/client-quotes/{quote.id}/print")).json()
    assert body.pop("created_at")
    assert body == {
        "business_name": "Old Name",
        "client_name": "Old Client",
        "event_name": "Old Event",
        "event_date": "2025-02-03",
        "guest_count": 80,
        "currency": "INR",
        "services": ["venue"],
        "planning_fee": "50.00",
        "tax": "15.00",
        "total": "165.00",
        "version": 1,
    }

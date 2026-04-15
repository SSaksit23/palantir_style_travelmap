"""
Agent 6 — Travel Optimization Agent
Calculates optimal routes, builds time-blocked schedules.
"""

import math
import os
from typing import Any

import requests

from .state import (
    DayAttraction,
    DaySchedule,
    OptimizedItinerary,
    TimeBlock,
    TransportLeg,
)

ORS_API_KEY = os.environ.get("OPENROUTESERVICE_API_KEY", "")
MAX_DAILY_HOURS = 10.0


def _haversine(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Distance in km between two points."""
    R = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dlat / 2) ** 2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2) ** 2
    return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def _get_ors_route(coords: list[list[float]]) -> dict:
    """Get driving route from OpenRouteService. coords: [[lng, lat], ...]"""
    if not ORS_API_KEY or len(coords) < 2:
        return {}
    try:
        resp = requests.post(
            "https://api.openrouteservice.org/v2/directions/driving-car/geojson",
            headers={
                "Authorization": ORS_API_KEY,
                "Content-Type": "application/json",
                "Accept": "application/geo+json",
            },
            json={"coordinates": coords},
            timeout=15,
        )
        resp.raise_for_status()
        return resp.json()
    except Exception:
        return {}


def _nearest_neighbor_tsp(attractions: list[dict]) -> list[dict]:
    """Simple nearest-neighbor TSP to order attractions by proximity."""
    if len(attractions) <= 2:
        return attractions

    remaining = list(attractions)
    ordered = [remaining.pop(0)]

    while remaining:
        last = ordered[-1]
        last_attr = last.get("attraction", {})
        last_lat = last_attr.get("latitude", 0)
        last_lng = last_attr.get("longitude", 0)

        best_idx = 0
        best_dist = float("inf")
        for i, cand in enumerate(remaining):
            cand_attr = cand.get("attraction", {})
            d = _haversine(last_lat, last_lng, cand_attr.get("latitude", 0), cand_attr.get("longitude", 0))
            if d < best_dist:
                best_dist = d
                best_idx = i

        ordered.append(remaining.pop(best_idx))

    return ordered


def _two_opt_improve(attractions: list[dict]) -> list[dict]:
    """2-opt improvement on the TSP tour."""
    if len(attractions) <= 3:
        return attractions

    def total_dist(tour):
        d = 0
        for i in range(len(tour) - 1):
            a1 = tour[i].get("attraction", {})
            a2 = tour[i + 1].get("attraction", {})
            d += _haversine(a1.get("latitude", 0), a1.get("longitude", 0),
                            a2.get("latitude", 0), a2.get("longitude", 0))
        return d

    best = list(attractions)
    improved = True
    while improved:
        improved = False
        for i in range(1, len(best) - 1):
            for j in range(i + 1, len(best)):
                new_tour = best[:i] + best[i:j + 1][::-1] + best[j + 1:]
                if total_dist(new_tour) < total_dist(best):
                    best = new_tour
                    improved = True
    return best


def _build_day_schedule(
    day_label: str,
    day_idx: int,
    attractions: list[dict],
    transport_mode: str,
) -> DaySchedule:
    """Build a time-blocked schedule for one day."""
    schedule: list[TimeBlock] = []
    transport_legs: list[TransportLeg] = []
    current_hour = 9.0  # start at 9 AM

    for i, attr_data in enumerate(attractions):
        attr = attr_data.get("attraction", {})
        name = attr.get("name", f"Attraction {i + 1}")
        duration = float(attr.get("visit_duration_hours", 1.0))
        lat = attr.get("latitude", 0)
        lng = attr.get("longitude", 0)

        if i > 0:
            prev_attr = attractions[i - 1].get("attraction", {})
            dist = _haversine(prev_attr.get("latitude", 0), prev_attr.get("longitude", 0), lat, lng)
            travel_min = max(15, dist * 3)  # rough: 20km/h average in city

            start_h = int(current_hour)
            start_m = int((current_hour % 1) * 60)
            travel_end = current_hour + travel_min / 60
            end_h = int(travel_end)
            end_m = int((travel_end % 1) * 60)

            schedule.append(TimeBlock(
                time_start=f"{start_h:02d}:{start_m:02d}",
                time_end=f"{end_h:02d}:{end_m:02d}",
                activity_type="travel",
                location_name=f"{prev_attr.get('name', '')} → {name}",
                notes=f"{dist:.1f} km, ~{travel_min:.0f} min",
            ))
            transport_legs.append(TransportLeg(
                from_name=prev_attr.get("name", ""),
                to_name=name,
                distance_km=round(dist, 1),
                duration_minutes=round(travel_min),
                transport_mode=transport_mode,
                cost_usd=round(dist * 0.5, 2),  # rough estimate
            ))
            current_hour = travel_end

        start_h = int(current_hour)
        start_m = int((current_hour % 1) * 60)
        visit_end = current_hour + duration
        end_h = int(visit_end)
        end_m = int((visit_end % 1) * 60)

        schedule.append(TimeBlock(
            time_start=f"{start_h:02d}:{start_m:02d}",
            time_end=f"{end_h:02d}:{end_m:02d}",
            activity_type="visit",
            location_name=name,
            notes=f"~${attr.get('estimated_cost_usd', 0):.0f}",
        ))
        current_hour = visit_end

        if i == len(attractions) // 2 and len(attractions) > 2:
            lunch_end = current_hour + 1.0
            lh = int(current_hour)
            lm = int((current_hour % 1) * 60)
            leh = int(lunch_end)
            lem = int((lunch_end % 1) * 60)
            schedule.append(TimeBlock(
                time_start=f"{lh:02d}:{lm:02d}",
                time_end=f"{leh:02d}:{lem:02d}",
                activity_type="meal",
                location_name="Lunch break",
            ))
            current_hour = lunch_end

    total_hours = current_hour - 9.0
    warnings = []
    if total_hours > MAX_DAILY_HOURS:
        warnings.append(f"Day {day_idx + 1} exceeds {MAX_DAILY_HOURS}h limit ({total_hours:.1f}h). Consider removing an attraction.")

    total_transport = sum(leg.cost_usd for leg in transport_legs)

    return DaySchedule(
        day_label=day_label,
        schedule=schedule,
        transport_legs=transport_legs,
        total_active_hours=round(total_hours, 1),
        total_transport_cost_usd=round(total_transport, 2),
        warnings=warnings,
    )


def run_optimization_agent(state: dict) -> dict:
    """LangGraph node: optimize routes and build schedules."""
    plan_data = state.get("daily_attraction_plan", {})
    user_req = state.get("user_request", {})

    if isinstance(user_req, dict):
        transport = user_req.get("transport_preference", "public_transit")
    else:
        transport = getattr(user_req, "transport_preference", "public_transit")

    days_data = plan_data.get("days", {}) if isinstance(plan_data, dict) else {}

    state["progress_log"] = state.get("progress_log", []) + [
        f"Optimization Agent: optimizing routes for {len(days_data)} days..."
    ]

    day_schedules: list[DaySchedule] = []
    total_transport = 0.0
    total_attractions = 0.0

    sorted_days = sorted(days_data.keys())
    for day_idx, day_key in enumerate(sorted_days):
        day_attractions = days_data[day_key]

        ordered = _nearest_neighbor_tsp(day_attractions)
        ordered = _two_opt_improve(ordered)

        sched = _build_day_schedule(day_key, day_idx, ordered, transport)
        day_schedules.append(sched)
        total_transport += sched.total_transport_cost_usd

        for a in day_attractions:
            attr = a.get("attraction", {})
            total_attractions += float(attr.get("estimated_cost_usd", 0))

    itinerary = OptimizedItinerary(
        days=[ds.model_dump() for ds in day_schedules],
        total_transport_cost_usd=round(total_transport, 2),
        total_attraction_cost_usd=round(total_attractions, 2),
    )

    state["optimized_itinerary"] = itinerary.model_dump()
    state["current_agent"] = "optimizer"
    state["progress_log"] = state.get("progress_log", []) + [
        f"Optimization Agent: completed {len(day_schedules)} day schedules"
    ]
    return state

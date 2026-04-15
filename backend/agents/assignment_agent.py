"""
Agent 5 — Assignment Agent
Geocodes attractions, clusters by proximity, assigns to days.
"""

import time
from typing import Optional

import numpy as np
from geopy.geocoders import Nominatim
from sklearn.cluster import KMeans

from .state import (
    AttractionItem,
    DailyAttractionPlan,
    DayAttraction,
    DestinationIntelligenceObject,
)

_geocoder: Optional[Nominatim] = None


def _get_geocoder() -> Nominatim:
    global _geocoder
    if _geocoder is None:
        _geocoder = Nominatim(user_agent="travel-palantie-v1")
    return _geocoder


def geocode_attraction(name: str, city: str) -> tuple[float, float]:
    """Return (lat, lng) for an attraction. Returns (0, 0) on failure."""
    geo = _get_geocoder()
    try:
        result = geo.geocode(f"{name}, {city}", timeout=10)
        if result:
            return result.latitude, result.longitude
        result = geo.geocode(f"{name}", timeout=10)
        if result:
            return result.latitude, result.longitude
    except Exception:
        pass
    return 0.0, 0.0


def _cluster_attractions(attractions: list[AttractionItem], num_days: int) -> dict[int, list[AttractionItem]]:
    """Group attractions into day-clusters using KMeans on geocoordinates."""
    valid = [a for a in attractions if a.latitude != 0 and a.longitude != 0]
    if not valid:
        per_day = max(1, len(attractions) // num_days)
        clusters = {}
        for i, a in enumerate(attractions):
            day = min(i // per_day, num_days - 1)
            clusters.setdefault(day, []).append(a)
        return clusters

    coords = np.array([[a.latitude, a.longitude] for a in valid])
    k = min(num_days, len(valid))
    if k < 2:
        return {0: valid}

    kmeans = KMeans(n_clusters=k, random_state=42, n_init=10)
    labels = kmeans.fit_predict(coords)

    clusters: dict[int, list[AttractionItem]] = {}
    for attraction, label in zip(valid, labels):
        clusters.setdefault(int(label), []).append(attraction)

    return clusters


def _score_attraction(a: AttractionItem, interests: list[str]) -> float:
    """Score 0-1 based on interest match and cost."""
    score = 0.5
    category = a.category.lower()
    for interest in interests:
        if interest.lower() in category:
            score += 0.3
            break
    if a.description:
        for interest in interests:
            if interest.lower() in a.description.lower():
                score += 0.1
                break
    return min(score, 1.0)


def run_assignment_agent(state: dict) -> dict:
    """LangGraph node: geocode, cluster, and assign attractions to days."""
    intel_data = state.get("destination_intelligence", {})
    user_req = state.get("user_request", {})

    if isinstance(user_req, dict):
        num_days = user_req.get("num_days", 3)
        interests = user_req.get("interests", [])
        destination = user_req.get("destination", "")
    else:
        num_days = getattr(user_req, "num_days", 3)
        interests = getattr(user_req, "interests", [])
        destination = getattr(user_req, "destination", "")

    if isinstance(intel_data, dict):
        intel = DestinationIntelligenceObject(**intel_data)
    else:
        intel = intel_data

    city = intel.city or destination

    state["progress_log"] = state.get("progress_log", []) + [
        f"Assignment Agent: geocoding {len(intel.attractions)} attractions in {city}..."
    ]

    for attraction in intel.attractions:
        if attraction.latitude == 0 and attraction.longitude == 0:
            lat, lng = geocode_attraction(attraction.name, city)
            attraction.latitude = lat
            attraction.longitude = lng
            time.sleep(1.1)  # Nominatim rate limit

    for a in intel.attractions:
        a.relevance_score = _score_attraction(a, interests)

    sorted_attractions = sorted(intel.attractions, key=lambda x: x.relevance_score, reverse=True)
    max_per_day = 5
    top_attractions = sorted_attractions[:num_days * max_per_day]

    clusters = _cluster_attractions(top_attractions, num_days)

    daily_plan = DailyAttractionPlan()
    for day_idx in range(num_days):
        day_label = f"day_{day_idx + 1}"
        day_attractions = clusters.get(day_idx, [])

        day_items = []
        for order, a in enumerate(day_attractions):
            day_items.append(DayAttraction(
                attraction=a,
                visit_order=order + 1,
            ))
        daily_plan.days[day_label] = [da.model_dump() for da in day_items]

    state["destination_intelligence"] = intel.model_dump()
    state["daily_attraction_plan"] = daily_plan.model_dump()
    state["current_agent"] = "assignment"
    state["progress_log"] = state.get("progress_log", []) + [
        f"Assignment Agent: assigned {len(top_attractions)} attractions across {num_days} days"
    ]
    return state

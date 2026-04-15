"""
Agent 7 — Aggregator Agent
Compiles all pipeline outputs into a unified TravelPlanObject with LLM-generated day narratives.
"""

import json
import os

from openai import OpenAI

from .state import (
    AttractionItem,
    DaySummary,
    DestinationIntelligenceObject,
    OptimizedItinerary,
    TimeBlock,
    TransportLeg,
    TravelPlanObject,
)


def _generate_day_narrative(day_label: str, attractions: list[dict], schedule: list[dict], language: str) -> str:
    """Use GPT to write a 2-3 sentence narrative for a day."""
    client = OpenAI(api_key=os.environ.get("OPENAI_API_KEY", ""))
    model = os.environ.get("OPENAI_MODEL_ANALYSIS", "gpt-4o")

    attraction_names = [a.get("name", "") for a in attractions]
    sched_summary = ", ".join(
        f"{s.get('time_start', '')} {s.get('location_name', '')}"
        for s in schedule if s.get("activity_type") == "visit"
    )

    lang_instruction = ""
    if language == "th":
        lang_instruction = "Write the narrative in Thai language."
    elif language == "zh":
        lang_instruction = "Write the narrative in Chinese language."
    else:
        lang_instruction = "Write the narrative in English."

    prompt = f"""Write a 2-3 sentence engaging day narrative for a travel itinerary.
{day_label}: visiting {', '.join(attraction_names)}.
Schedule: {sched_summary}
{lang_instruction}
Keep it concise and exciting."""

    try:
        resp = client.chat.completions.create(
            model=model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.7,
            max_tokens=200,
        )
        return resp.choices[0].message.content.strip()
    except Exception:
        return f"Explore {', '.join(attraction_names[:3])} and more."


def run_aggregator_agent(state: dict) -> dict:
    """LangGraph node: compile everything into the final TravelPlanObject."""
    user_req = state.get("user_request", {})
    intel_data = state.get("destination_intelligence", {})
    plan_data = state.get("daily_attraction_plan", {})
    itinerary_data = state.get("optimized_itinerary", {})

    if isinstance(user_req, dict):
        destination = user_req.get("destination", "")
        num_travelers = user_req.get("num_travelers", 2)
        num_days = user_req.get("num_days", 3)
        language = user_req.get("language", "en")
        start_date = user_req.get("travel_dates_start", "")
        end_date = user_req.get("travel_dates_end", "")
    else:
        destination = getattr(user_req, "destination", "")
        num_travelers = getattr(user_req, "num_travelers", 2)
        num_days = getattr(user_req, "num_days", 3)
        language = getattr(user_req, "language", "en")
        start_date = getattr(user_req, "travel_dates_start", "")
        end_date = getattr(user_req, "travel_dates_end", "")

    state["progress_log"] = state.get("progress_log", []) + [
        "Aggregator Agent: compiling final travel plan..."
    ]

    days_attractions = plan_data.get("days", {}) if isinstance(plan_data, dict) else {}
    itinerary_days = itinerary_data.get("days", []) if isinstance(itinerary_data, dict) else []

    day_summaries: list[DaySummary] = []
    map_pins: list[dict] = []
    total_cost = 0.0

    sorted_day_keys = sorted(days_attractions.keys())
    for i, day_key in enumerate(sorted_day_keys):
        day_attrs = days_attractions.get(day_key, [])
        day_sched = itinerary_days[i] if i < len(itinerary_days) else {}

        attraction_list = []
        for da in day_attrs:
            attr_data = da.get("attraction", {}) if isinstance(da, dict) else {}
            attraction_list.append(attr_data)
            if attr_data.get("latitude") and attr_data.get("longitude"):
                map_pins.append({
                    "name": attr_data.get("name", ""),
                    "lat": attr_data.get("latitude", 0),
                    "lng": attr_data.get("longitude", 0),
                    "category": attr_data.get("category", ""),
                    "day": day_key,
                    "cost": attr_data.get("estimated_cost_usd", 0),
                })

        schedule_blocks = day_sched.get("schedule", [])
        transport_legs_data = day_sched.get("transport_legs", [])

        narrative = _generate_day_narrative(day_key, attraction_list, schedule_blocks, language)

        daily_attraction_cost = sum(float(a.get("estimated_cost_usd", 0)) for a in attraction_list)
        daily_transport_cost = float(day_sched.get("total_transport_cost_usd", 0))
        daily_total = daily_attraction_cost + daily_transport_cost
        total_cost += daily_total

        day_summaries.append(DaySummary(
            day_label=day_key,
            narrative=narrative,
            schedule=[TimeBlock(**b) if isinstance(b, dict) else b for b in schedule_blocks],
            attractions=[AttractionItem(**a) if isinstance(a, dict) else a for a in attraction_list],
            transport_legs=[TransportLeg(**t) if isinstance(t, dict) else t for t in transport_legs_data],
            daily_cost_usd=round(daily_total, 2),
        ))

    intel = intel_data if isinstance(intel_data, dict) else {}

    travel_plan = TravelPlanObject(
        trip_title=f"{destination} — {num_days}-Day Travel Plan",
        destination=destination,
        travel_dates=f"{start_date} to {end_date}" if start_date else f"{num_days} days",
        num_travelers=num_travelers,
        day_summaries=[ds.model_dump() for ds in day_summaries],
        total_cost_usd=round(total_cost, 2),
        destination_tips=intel.get("transport_options", []),
        cultural_notes=intel.get("cultural_notes", []),
        warnings=intel.get("travel_warnings", []),
        map_pins=map_pins,
    )

    state["travel_plan"] = travel_plan.model_dump()
    state["current_agent"] = "aggregator"
    state["progress_log"] = state.get("progress_log", []) + [
        f"Aggregator Agent: compiled {len(day_summaries)} days, {len(map_pins)} map pins, total ${total_cost:.0f}"
    ]
    return state

"""
Agent 3 — Data Control Agent
Validates and transforms data between agent handoffs.
"""

from .state import (
    ContextBrief,
    DailyAttractionPlan,
    DestinationIntelligenceObject,
    OptimizedItinerary,
    TravelPlanObject,
)

VALIDATORS = {
    "context_brief": ContextBrief,
    "destination_intelligence": DestinationIntelligenceObject,
    "daily_attraction_plan": DailyAttractionPlan,
    "optimized_itinerary": OptimizedItinerary,
    "travel_plan": TravelPlanObject,
}


def validate_field(state: dict, field_name: str) -> tuple[bool, str]:
    """Validate a specific state field against its Pydantic model."""
    if field_name not in VALIDATORS:
        return True, ""

    data = state.get(field_name)
    if data is None:
        return False, f"{field_name} is missing from state"

    model_cls = VALIDATORS[field_name]
    try:
        if isinstance(data, dict):
            model_cls.model_validate(data)
        return True, ""
    except Exception as e:
        return False, f"{field_name} validation failed: {str(e)[:200]}"


def run_data_control(state: dict) -> dict:
    """
    LangGraph node: validate all populated fields.
    Runs after each major agent to ensure data integrity.
    """
    issues = []
    for field_name in VALIDATORS:
        if state.get(field_name) is not None:
            valid, msg = validate_field(state, field_name)
            if not valid:
                issues.append(msg)

    if issues:
        state["progress_log"] = state.get("progress_log", []) + [
            f"Data Control: validation issues — {'; '.join(issues)}"
        ]
    else:
        state["progress_log"] = state.get("progress_log", []) + [
            "Data Control: all fields valid"
        ]

    state["current_agent"] = "data_control"
    return state

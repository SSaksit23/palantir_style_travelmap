"""
Agent 2 — Central LLM Command (Orchestrator)
Reads context, synthesizes a brief, and creates the task plan.
"""

import json
import os

from openai import OpenAI

from .embedding_agent import semantic_search
from .state import ContextBrief, TaskPlan, TaskStep

SYSTEM_PROMPT = """You are the Central LLM Command for an AI travel planning system.
Given a user's travel request and any document context, produce a structured JSON response with:

1. "context_brief": {
     "destination_names": [...],
     "attractions_mentioned": [...],
     "costs_mentioned": [...],
     "special_requirements": [...],
     "document_summary": "..."
   }
2. "task_plan": {
     "steps": [
       {"task_id": 1, "agent": "retriever", "action": "search_destination", "inputs": {...}},
       {"task_id": 2, "agent": "assignment", "action": "map_attractions", "inputs": {...}},
       {"task_id": 3, "agent": "optimizer", "action": "calculate_route", "inputs": {...}},
       {"task_id": 4, "agent": "aggregator", "action": "compile_itinerary", "inputs": {...}}
     ]
   }

Always include all 4 steps. Adapt the inputs based on the user's request.
Return ONLY valid JSON, no markdown fences."""


def _get_client() -> OpenAI:
    return OpenAI(api_key=os.environ.get("OPENAI_API_KEY", ""))


def run_central_command(state: dict) -> dict:
    """LangGraph node: synthesize context and create task plan."""
    user_req = state.get("user_request", {})
    if isinstance(user_req, dict):
        destination = user_req.get("destination", "")
        interests = user_req.get("interests", [])
        num_days = user_req.get("num_days", 3)
        num_travelers = user_req.get("num_travelers", 2)
        budget = user_req.get("budget_tier", "mid_range")
        transport = user_req.get("transport_preference", "public_transit")
        language = user_req.get("language", "en")
    else:
        destination = getattr(user_req, "destination", "")
        interests = getattr(user_req, "interests", [])
        num_days = getattr(user_req, "num_days", 3)
        num_travelers = getattr(user_req, "num_travelers", 2)
        budget = getattr(user_req, "budget_tier", "mid_range")
        transport = getattr(user_req, "transport_preference", "public_transit")
        language = getattr(user_req, "language", "en")

    collection_id = state.get("vector_collection_id", "")
    doc_context = ""
    if collection_id:
        results = semantic_search(f"travel to {destination}", collection_id, top_k=10)
        if results:
            doc_context = "\n\n".join(
                f"[Source: {r['source']}, Score: {r['score']:.2f}]\n{r['text']}"
                for r in results
            )

    user_message = f"""Travel Request:
- Destination: {destination}
- Days: {num_days}
- Travelers: {num_travelers}
- Budget: {budget}
- Interests: {', '.join(interests) if isinstance(interests, list) else interests}
- Transport: {transport}
- Output language: {language}

Document context (from uploaded files):
{doc_context if doc_context else '(No documents uploaded)'}"""

    client = _get_client()
    model = os.environ.get("OPENAI_MODEL_ANALYSIS", "gpt-4o")

    resp = client.chat.completions.create(
        model=model,
        messages=[
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": user_message},
        ],
        temperature=0.3,
        max_tokens=2048,
        response_format={"type": "json_object"},
    )

    raw = resp.choices[0].message.content
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        parsed = {}

    brief_data = parsed.get("context_brief", {})
    context_brief = ContextBrief(
        destination_names=brief_data.get("destination_names", [destination]),
        attractions_mentioned=brief_data.get("attractions_mentioned", []),
        costs_mentioned=brief_data.get("costs_mentioned", []),
        special_requirements=brief_data.get("special_requirements", []),
        document_summary=brief_data.get("document_summary", ""),
    )

    plan_data = parsed.get("task_plan", {})
    steps_data = plan_data.get("steps", [])
    steps = []
    for s in steps_data:
        steps.append(TaskStep(
            task_id=s.get("task_id", 0),
            agent=s.get("agent", ""),
            action=s.get("action", ""),
            inputs=s.get("inputs", {}),
        ))

    if not steps:
        steps = [
            TaskStep(task_id=1, agent="retriever", action="search_destination", inputs={"destination": destination}),
            TaskStep(task_id=2, agent="assignment", action="map_attractions", inputs={}),
            TaskStep(task_id=3, agent="optimizer", action="calculate_route", inputs={}),
            TaskStep(task_id=4, agent="aggregator", action="compile_itinerary", inputs={}),
        ]

    task_plan = TaskPlan(steps=steps)

    state["context_brief"] = context_brief.model_dump()
    state["task_plan"] = task_plan.model_dump()
    state["current_agent"] = "central_command"
    state["progress_log"] = state.get("progress_log", []) + [
        f"Central Command: created task plan with {len(steps)} steps for {destination}"
    ]
    return state

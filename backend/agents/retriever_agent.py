"""
Agent 4 — Retriever Agent
Searches the web (via Exa or direct OpenAI) and vector DB to build destination intelligence.
"""

import json
import os
from typing import Optional

from openai import OpenAI

from .embedding_agent import semantic_search
from .state import (
    AttractionItem,
    CostEstimate,
    DestinationIntelligenceObject,
)

EXA_API_KEY = os.environ.get("EXA_API_KEY", "")


def _search_exa(query: str, num_results: int = 5) -> list[dict]:
    """Search via Exa API if key available."""
    if not EXA_API_KEY:
        return []
    try:
        from exa_py import Exa
        exa = Exa(api_key=EXA_API_KEY)
        results = exa.search_and_contents(
            query, num_results=num_results, text=True, use_autoprompt=True
        )
        return [
            {"title": r.title or "", "text": (r.text or "")[:1500], "url": r.url or ""}
            for r in results.results
        ]
    except Exception:
        return []


def _build_intelligence_via_llm(
    destination: str,
    num_days: int,
    num_travelers: int,
    budget: str,
    interests: list[str],
    web_context: str,
    doc_context: str,
) -> dict:
    """Use GPT-4o to synthesize all context into a DestinationIntelligenceObject."""
    client = OpenAI(api_key=os.environ.get("OPENAI_API_KEY", ""))
    model = os.environ.get("OPENAI_MODEL_ANALYSIS", "gpt-4o")

    prompt = f"""You are a travel intelligence analyst. Given the destination and research data below,
produce a comprehensive DestinationIntelligenceObject as JSON.

Destination: {destination}
Days: {num_days}, Travelers: {num_travelers}, Budget: {budget}
Interests: {', '.join(interests)}

Web research results:
{web_context if web_context else '(none available)'}

Uploaded document context:
{doc_context if doc_context else '(none)'}

Return this exact JSON structure:
{{
  "city": "...",
  "country": "...",
  "region": "...",
  "attractions": [
    {{
      "name": "...",
      "description": "...",
      "category": "museum|nature|food|temple|market|entertainment|shopping|landmark",
      "estimated_cost_usd": 0.0,
      "visit_duration_hours": 1.0,
      "source_url": ""
    }}
  ],
  "cost_estimate": {{
    "budget_daily_usd": 0,
    "mid_range_daily_usd": 0,
    "luxury_daily_usd": 0,
    "total_estimated_usd": 0
  }},
  "transport_options": ["..."],
  "travel_warnings": ["..."],
  "cultural_notes": ["..."],
  "best_time_to_visit": "...",
  "source_urls": ["..."]
}}

Include 10-15 top attractions suitable for the stated interests.
Calculate total_estimated_usd = daily_rate * {num_days} * {num_travelers} for the {budget} tier.
Return ONLY valid JSON."""

    resp = client.chat.completions.create(
        model=model,
        messages=[{"role": "user", "content": prompt}],
        temperature=0.4,
        max_tokens=3000,
        response_format={"type": "json_object"},
    )

    try:
        return json.loads(resp.choices[0].message.content)
    except json.JSONDecodeError:
        return {}


def run_retriever_agent(state: dict) -> dict:
    """LangGraph node: gather destination intelligence."""
    user_req = state.get("user_request", {})
    if isinstance(user_req, dict):
        destination = user_req.get("destination", "")
        num_days = user_req.get("num_days", 3)
        num_travelers = user_req.get("num_travelers", 2)
        budget = user_req.get("budget_tier", "mid_range")
        interests = user_req.get("interests", ["culture", "food", "nature"])
    else:
        destination = getattr(user_req, "destination", "")
        num_days = getattr(user_req, "num_days", 3)
        num_travelers = getattr(user_req, "num_travelers", 2)
        budget = getattr(user_req, "budget_tier", "mid_range")
        interests = getattr(user_req, "interests", ["culture", "food", "nature"])

    state["progress_log"] = state.get("progress_log", []) + [
        f"Retriever Agent: searching for {destination}..."
    ]

    web_results = []
    queries = [
        f"top attractions in {destination} for tourists",
        f"{destination} travel budget cost per day",
        f"{destination} travel tips safety warnings",
        f"{destination} local transport getting around",
    ]
    for q in queries:
        web_results.extend(_search_exa(q, num_results=3))

    web_context = ""
    if web_results:
        web_context = "\n\n".join(
            f"[{r['title']}] ({r['url']})\n{r['text'][:800]}"
            for r in web_results
        )

    collection_id = state.get("vector_collection_id", "")
    doc_results = semantic_search(f"travel {destination} attractions", collection_id, top_k=8)
    doc_context = "\n\n".join(r["text"] for r in doc_results) if doc_results else ""

    intel_data = _build_intelligence_via_llm(
        destination, num_days, num_travelers, budget, interests, web_context, doc_context
    )

    if intel_data:
        attractions = []
        for a in intel_data.get("attractions", []):
            attractions.append(AttractionItem(
                name=a.get("name", ""),
                description=a.get("description", ""),
                category=a.get("category", ""),
                estimated_cost_usd=float(a.get("estimated_cost_usd", 0)),
                visit_duration_hours=float(a.get("visit_duration_hours", 1)),
                source_url=a.get("source_url", ""),
            ))

        ce = intel_data.get("cost_estimate", {})
        cost_est = CostEstimate(
            budget_daily_usd=float(ce.get("budget_daily_usd", 0)),
            mid_range_daily_usd=float(ce.get("mid_range_daily_usd", 0)),
            luxury_daily_usd=float(ce.get("luxury_daily_usd", 0)),
            total_estimated_usd=float(ce.get("total_estimated_usd", 0)),
        )

        intel = DestinationIntelligenceObject(
            city=intel_data.get("city", destination),
            country=intel_data.get("country", ""),
            region=intel_data.get("region", ""),
            attractions=attractions,
            cost_estimate=cost_est,
            transport_options=intel_data.get("transport_options", []),
            travel_warnings=intel_data.get("travel_warnings", []),
            cultural_notes=intel_data.get("cultural_notes", []),
            best_time_to_visit=intel_data.get("best_time_to_visit", ""),
            source_urls=intel_data.get("source_urls", []) + [r["url"] for r in web_results if r.get("url")],
        )
    else:
        intel = DestinationIntelligenceObject(city=destination, country="")

    state["destination_intelligence"] = intel.model_dump()
    state["current_agent"] = "retriever"
    state["progress_log"] = state.get("progress_log", []) + [
        f"Retriever Agent: found {len(intel.attractions)} attractions for {destination}"
    ]
    return state

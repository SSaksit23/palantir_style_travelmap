"""
Shared state and Pydantic models for the multi-agent travel planning pipeline.
All agents read from and write to TravelPlanningState.
"""

from __future__ import annotations

import uuid
from datetime import date, datetime
from enum import Enum
from typing import Any, Optional

from pydantic import BaseModel, Field


# ── Enums ──────────────────────────────────────────────────────────────────────

class PipelineStatus(str, Enum):
    PENDING = "pending"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"


class BudgetTier(str, Enum):
    BUDGET = "budget"
    MID_RANGE = "mid_range"
    LUXURY = "luxury"


class TransportMode(str, Enum):
    WALKING = "walking"
    PUBLIC_TRANSIT = "public_transit"
    TAXI = "taxi"
    RENTAL_CAR = "rental_car"


# ── Document / Chunk Models ───────────────────────────────────────────────────

class UploadedFile(BaseModel):
    filename: str
    file_type: str  # pdf, docx, doc
    size_bytes: int
    detected_language: str = ""
    chunk_count: int = 0
    status: str = "pending"  # pending, processing, done, error
    error: str = ""


class ChunkObject(BaseModel):
    chunk_id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    text: str
    source_file: str
    language: str
    page_number: int = 0
    chunk_index: int = 0
    token_count: int = 0


# ── User Request ──────────────────────────────────────────────────────────────

class UserRequest(BaseModel):
    destination: str
    travel_dates_start: Optional[date] = None
    travel_dates_end: Optional[date] = None
    num_days: int = 3
    num_travelers: int = 2
    budget_tier: BudgetTier = BudgetTier.MID_RANGE
    interests: list[str] = Field(default_factory=lambda: ["culture", "food", "nature"])
    transport_preference: TransportMode = TransportMode.PUBLIC_TRANSIT
    language: str = "en"
    accommodation_location: Optional[str] = None
    special_requirements: str = ""


# ── Destination Intelligence (Agent 4 output) ────────────────────────────────

class AttractionItem(BaseModel):
    name: str
    description: str = ""
    category: str = ""  # museum, nature, food, temple, market, etc.
    estimated_cost_usd: float = 0.0
    visit_duration_hours: float = 1.0
    latitude: float = 0.0
    longitude: float = 0.0
    source_url: str = ""
    relevance_score: float = 0.0


class CostEstimate(BaseModel):
    budget_daily_usd: float = 0.0
    mid_range_daily_usd: float = 0.0
    luxury_daily_usd: float = 0.0
    total_estimated_usd: float = 0.0


class DestinationIntelligenceObject(BaseModel):
    city: str
    country: str
    region: str = ""
    attractions: list[AttractionItem] = Field(default_factory=list)
    cost_estimate: CostEstimate = Field(default_factory=CostEstimate)
    transport_options: list[str] = Field(default_factory=list)
    travel_warnings: list[str] = Field(default_factory=list)
    cultural_notes: list[str] = Field(default_factory=list)
    best_time_to_visit: str = ""
    source_urls: list[str] = Field(default_factory=list)


# ── Assignment (Agent 5 output) ──────────────────────────────────────────────

class DayAttraction(BaseModel):
    attraction: AttractionItem
    visit_order: int = 0
    estimated_start_time: str = ""
    estimated_end_time: str = ""


class DailyAttractionPlan(BaseModel):
    days: dict[str, list[DayAttraction]] = Field(default_factory=dict)
    # e.g. {"day_1": [...], "day_2": [...]}


# ── Optimization (Agent 6 output) ────────────────────────────────────────────

class TransportLeg(BaseModel):
    from_name: str
    to_name: str
    distance_km: float = 0.0
    duration_minutes: float = 0.0
    transport_mode: str = ""
    cost_usd: float = 0.0
    route_geometry: list[list[float]] = Field(default_factory=list)


class TimeBlock(BaseModel):
    time_start: str
    time_end: str
    activity_type: str  # travel, visit, meal, buffer
    location_name: str = ""
    notes: str = ""


class DaySchedule(BaseModel):
    day_label: str
    date_str: str = ""
    schedule: list[TimeBlock] = Field(default_factory=list)
    transport_legs: list[TransportLeg] = Field(default_factory=list)
    total_active_hours: float = 0.0
    total_transport_cost_usd: float = 0.0
    warnings: list[str] = Field(default_factory=list)


class OptimizedItinerary(BaseModel):
    days: list[DaySchedule] = Field(default_factory=list)
    total_transport_cost_usd: float = 0.0
    total_attraction_cost_usd: float = 0.0


# ── Aggregator (Agent 7 output) ──────────────────────────────────────────────

class DaySummary(BaseModel):
    day_label: str
    date_str: str = ""
    narrative: str = ""
    schedule: list[TimeBlock] = Field(default_factory=list)
    attractions: list[AttractionItem] = Field(default_factory=list)
    transport_legs: list[TransportLeg] = Field(default_factory=list)
    daily_cost_usd: float = 0.0


class TravelPlanObject(BaseModel):
    trip_title: str = ""
    destination: str = ""
    travel_dates: str = ""
    num_travelers: int = 0
    day_summaries: list[DaySummary] = Field(default_factory=list)
    total_cost_usd: float = 0.0
    destination_tips: list[str] = Field(default_factory=list)
    cultural_notes: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    map_pins: list[dict[str, Any]] = Field(default_factory=list)


class ExportUrls(BaseModel):
    html_url: str = ""
    pdf_url: str = ""


# ── Agent Error ───────────────────────────────────────────────────────────────

class AgentError(BaseModel):
    agent_name: str
    error_message: str
    timestamp: datetime = Field(default_factory=datetime.utcnow)
    recoverable: bool = True


# ── Context Brief (Agent 2 output) ───────────────────────────────────────────

class ContextBrief(BaseModel):
    destination_names: list[str] = Field(default_factory=list)
    attractions_mentioned: list[str] = Field(default_factory=list)
    costs_mentioned: list[str] = Field(default_factory=list)
    special_requirements: list[str] = Field(default_factory=list)
    document_summary: str = ""


class TaskStep(BaseModel):
    task_id: int
    agent: str
    action: str
    inputs: dict[str, Any] = Field(default_factory=dict)
    status: str = "pending"


class TaskPlan(BaseModel):
    steps: list[TaskStep] = Field(default_factory=list)


# ── Master Pipeline State ────────────────────────────────────────────────────

class TravelPlanningState(BaseModel):
    session_id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_request: Optional[UserRequest] = None
    uploaded_files: list[UploadedFile] = Field(default_factory=list)
    chunks: list[ChunkObject] = Field(default_factory=list)
    vector_collection_id: str = ""
    context_brief: Optional[ContextBrief] = None
    task_plan: Optional[TaskPlan] = None
    destination_intelligence: Optional[DestinationIntelligenceObject] = None
    daily_attraction_plan: Optional[DailyAttractionPlan] = None
    optimized_itinerary: Optional[OptimizedItinerary] = None
    travel_plan: Optional[TravelPlanObject] = None
    export_urls: Optional[ExportUrls] = None
    errors: list[AgentError] = Field(default_factory=list)
    current_agent: str = ""
    pipeline_status: PipelineStatus = PipelineStatus.PENDING
    progress_log: list[str] = Field(default_factory=list)
    created_at: datetime = Field(default_factory=datetime.utcnow)

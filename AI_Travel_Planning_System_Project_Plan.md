# AI-Powered Travel Planning System — Project Development Plan

**Document Code:** PRJ-AI-TRAVEL-001  
**Version:** DRAFT v0.1  
**Date:** April 15, 2026  
**Review Date:** July 15, 2026  
**Document Owner:** Project Manager / Technical Lead  
**Status:** For Review and Approval  

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [Project Overview & Objectives](#2-project-overview--objectives)
3. [System Architecture Overview](#3-system-architecture-overview)
4. [Agent Design Specifications](#4-agent-design-specifications)
5. [Phase-by-Phase Development Plan](#5-phase-by-phase-development-plan)
6. [Technology Stack & Tooling](#6-technology-stack--tooling)
7. [Data Flow & Integration Design](#7-data-flow--integration-design)
8. [Timeline & Milestones](#8-timeline--milestones)
9. [Team Structure & Responsibilities](#9-team-structure--responsibilities)
10. [Risk Register](#10-risk-register)
11. [Testing & Quality Assurance Plan](#11-testing--quality-assurance-plan)
12. [Deployment & Release Strategy](#12-deployment--release-strategy)
13. [Open Questions & Decisions Required](#13-open-questions--decisions-required)
14. [Revision History](#14-revision-history)

---

## 1. Executive Summary

This document is the master development plan for upgrading an existing map-based travel planning application into a fully agentic, AI-powered travel intelligence system. The upgrade introduces a multi-agent workflow that accepts multilingual travel documents (PDF, DOCX, DOC in English, Thai, and Chinese), processes them through a vector database, and orchestrates a chain of specialized AI agents to retrieve destination intelligence, assign attractions, optimize routes, and export polished travel plans.

The system is designed around a **Central LLM Command** that acts as an intelligent dispatcher, routing tasks to seven purpose-built agents, each equipped with targeted skills and MCP (Model Context Protocol) tools. The output is a fully structured, exportable travel itinerary in HTML or PDF format.

**Total estimated development duration: 14–16 weeks**  
**Development approach: Incremental, phase-gated delivery**  
**Core technology: Python, LangGraph/CrewAI, Qdrant/Pinecone, Claude API, Tavily Search API**

---

## 2. Project Overview & Objectives

### 2.1 Background

The existing application provides map-based travel planning for users. It currently lacks automated intelligence: destination data, cost estimates, route optimization, and itinerary generation all require manual effort. The goal of this project is to automate the full workflow end-to-end using a multi-agent AI architecture.

### 2.2 Primary Objectives

1. Enable users to upload travel-related source documents (PDFs, DOCX, DOC) in any of three languages — English, Thai, Chinese — and have their content automatically extracted and understood.
2. Build a vector database layer that stores embedded document content, enabling semantic search and retrieval across all ingested material.
3. Establish a Central LLM Command that reads user intent and decomposes it into structured tasks, then dispatches those tasks to the correct specialized agent.
4. Deploy a suite of seven AI agents — each with a defined role, skill set, and MCP tool access — that collaborate through a controlled handoff chain.
5. Deliver a finalized travel itinerary as a downloadable, well-formatted HTML or PDF document.

### 2.3 Success Criteria

- Document upload and extraction works reliably for PDF, DOCX, and DOC files in English, Thai, and Chinese.
- Embedding pipeline indexes all extracted content into the vector database within 60 seconds of upload for documents up to 50 pages.
- Central LLM Command correctly routes tasks to the appropriate agent with no manual intervention required.
- The Retriever Agent returns accurate destination data (city, attractions, cost estimates, travel warnings) from live web search using Tavily.
- The Assignment Agent correctly maps attractions to geographic locations visible on the existing map interface.
- The Optimization Agent produces a logically ordered itinerary that minimizes travel time and respects user-defined constraints (budget, number of days, preferred transport).
- The Aggregator produces a clean HTML and PDF export that is ready to share with a client or traveler.
- End-to-end pipeline completes within 3 minutes for a standard 5-day itinerary request.

---

## 3. System Architecture Overview

### 3.1 High-Level Architecture

The system is organized into four logical layers:

**Layer 1 — User Interface Layer**
The user interacts through a web front end. They upload documents, specify destination preferences, and receive the final itinerary. This layer also exposes the existing map visualization.

**Layer 2 — Orchestration Layer**
The Central LLM Command sits at the core of this layer. It receives the structured output from document ingestion, interprets user intent, generates a task plan, and dispatches tasks to agents via the agent bus. LangGraph or CrewAI manages the agent execution graph and state.

**Layer 3 — Agent Layer**
Seven specialized agents execute tasks in a defined sequence with controlled handoffs. Each agent is equipped with specific skills (prompt templates, domain knowledge) and MCP tool access (APIs, database calls, web search). Agents communicate through a shared data context object that is passed down the chain.

**Layer 4 — Data & Storage Layer**
The vector database stores embedded document chunks and destination knowledge. A relational or document database (PostgreSQL or MongoDB) stores session state, itinerary objects, and export artifacts.

### 3.2 Data Flow Summary (End-to-End)

```
User uploads document(s)
        ↓
Document Parser (multilingual: EN / TH / ZH)
        ↓
Embedding Agent → Vector Database (Qdrant / Pinecone)
        ↓
Central LLM Command — reads context, decomposes task, dispatches agents
        ↓
Data Control Agent — manages context object, validates handoffs
        ↓
Retriever Agent (Tavily) — fetches destination data, costs, warnings
        ↓
Assignment Agent (Map MCP) — assigns attractions to map locations
        ↓
Optimization Agent — calculates routes, travel times, schedules
        ↓
Aggregator Agent — structures final itinerary object
        ↓
Export Module — renders HTML / PDF output
        ↓
User downloads finalized travel plan
```

---

## 4. Agent Design Specifications

This section defines each agent's role, inputs, outputs, skills, and MCP tool access in detail.

---

### Agent 0 — Document Ingestion Service (Pre-Agent Pipeline)

**Role:** Parse and pre-process uploaded documents before the agent chain begins.

**Trigger:** User uploads one or more files (PDF, DOCX, DOC).

**Inputs:**
- Raw file(s) from the upload endpoint
- User-specified metadata: intended destination (if known), number of travelers, travel dates

**Processing steps:**
1. Detect file type (PDF, DOCX, DOC).
2. Run language detection on extracted text (langdetect or fastText).
3. Apply appropriate text extraction library:
   - PDF → PyMuPDF (fitz) with fallback to pdfplumber for complex layouts
   - DOCX/DOC → python-docx
4. Normalize encoding (UTF-8) for Thai and Chinese characters.
5. Chunk text into segments of approximately 400–600 tokens with 50-token overlap, preserving paragraph boundaries.
6. Pass chunks to the Embedding Agent.

**Outputs:**
- List of text chunks with metadata (source filename, page number, detected language, chunk index)

**Skills:** Text chunking strategy, language detection, encoding normalization  
**MCP Tools:** File system read, document parser libraries  
**Error handling:** If language detection confidence < 0.8, flag for manual review. If extraction fails, return a user-facing error with the specific page or section that failed.

---

### Agent 1 — Embedding Agent

**Role:** Convert text chunks into vector embeddings and store them in the vector database with rich metadata.

**Trigger:** Receives chunk list from the Document Ingestion Service.

**Inputs:**
- List of text chunks + metadata from Document Ingestion

**Processing steps:**
1. Call the embedding model API (OpenAI text-embedding-3-small or sentence-transformers multilingual) for each chunk.
2. Attach metadata payload to each vector: `{ source_file, language, chunk_index, page_number, session_id, timestamp }`.
3. Write vectors to the vector database collection for the current session.
4. Confirm write success; log any failures.
5. Notify the Central LLM Command that ingestion is complete and the session vector collection is ready.

**Outputs:**
- Confirmation message: number of vectors stored, session collection ID

**Skills:** Embedding model selection, chunking overlap strategy, metadata schema design  
**MCP Tools:** Embedding API (OpenAI / HuggingFace), Qdrant/Pinecone write API  
**Performance target:** Embed and store a 50-page document within 60 seconds.

---

### Agent 2 — Central LLM Command (Orchestrator)

**Role:** The brain of the system. Reads the full context — user request, embedded document summary, stated preferences — and produces a structured task plan that it dispatches to downstream agents.

**Trigger:** Called after Embedding Agent confirms vector collection is ready. Also called when the user submits a natural language travel request.

**Inputs:**
- User travel request (natural language): destination, dates, budget, number of travelers, interests
- Summary of ingested document content (retrieved via semantic search from vector DB)
- Session metadata

**Processing steps:**
1. Perform a semantic search against the session vector collection to retrieve the most relevant document passages.
2. Synthesize a **Context Brief**: a structured JSON object summarizing what the documents say (destination names, attractions mentioned, costs mentioned, travel warnings, special requirements).
3. Produce a **Task Plan**: an ordered list of tasks with responsible agent, input data, and expected output for each step.
4. Dispatch tasks sequentially to the agent chain, passing the Context Brief and Task Plan as shared state.
5. Monitor agent completion callbacks; if an agent fails or returns low-confidence output, re-route or retry with modified instructions.

**Output (Task Plan structure):**
```json
{
  "session_id": "...",
  "destination_summary": "...",
  "tasks": [
    { "task_id": 1, "agent": "data_control", "action": "prepare_context", "inputs": {...} },
    { "task_id": 2, "agent": "retriever", "action": "search_destination", "inputs": {...} },
    { "task_id": 3, "agent": "assignment", "action": "map_attractions", "inputs": {...} },
    { "task_id": 4, "agent": "optimizer", "action": "calculate_route", "inputs": {...} },
    { "task_id": 5, "agent": "aggregator", "action": "compile_itinerary", "inputs": {...} }
  ]
}
```

**Skills:** Task decomposition, context synthesis, agent routing logic, failure recovery  
**MCP Tools:** Vector DB semantic search, LangGraph state management  
**LLM:** Claude Sonnet 4 (via Anthropic API) — recommended for reasoning quality and context window size

---

### Agent 3 — Data Control Agent

**Role:** Acts as the data manager and gatekeeper between agents. Validates, transforms, and packages the data context object before passing it to the next agent. Ensures no malformed or incomplete data propagates through the chain.

**Trigger:** Called by Central LLM Command before each major agent handoff.

**Inputs:**
- Raw output from previous agent
- Expected schema for next agent's input (from Task Plan)

**Processing steps:**
1. Validate that the incoming data matches the expected schema.
2. If validation fails: log the discrepancy, attempt auto-correction, or escalate to Central LLM Command for re-routing.
3. Transform data format as needed (e.g., convert raw destination text into a structured `DestinationObject`).
4. Append source provenance metadata (which agent produced this data, confidence score if available).
5. Store a snapshot of the current context object to the session database (for debugging and recovery).
6. Pass the validated, transformed context object to the next agent.

**Outputs:**
- Validated and enriched context object, ready for the next agent

**Skills:** Schema validation, data transformation, error handling patterns, session state management  
**MCP Tools:** PostgreSQL/MongoDB read-write, JSON schema validator, logging service

---

### Agent 4 — Retriever Agent

**Role:** Searches the internet and the vector database to retrieve comprehensive destination intelligence: city overviews, top attractions, estimated costs, travel warnings, local tips, and logistics information.

**Trigger:** Receives a structured destination query from the Data Control Agent.

**Inputs:**
- Destination name(s) — city, country, region
- Travel dates (for seasonality and pricing context)
- Number of travelers
- Budget range (if specified)
- Language preference for output

**Processing steps:**
1. Perform a Tavily web search for each destination with queries targeting: top attractions, entry requirements, average daily cost, local transport options, safety/travel warnings, best time to visit.
2. Perform a semantic search against the session vector collection to retrieve any destination information already present in the user's uploaded documents.
3. Merge web search results with document-sourced data; flag any conflicts between the two sources.
4. Structure all retrieved information into a `DestinationIntelligenceObject`:
   - City name, country, region
   - Top 10–15 attractions with brief description, category (museum, nature, food, etc.), estimated entry cost, typical visit duration
   - Estimated daily budget (budget / mid-range / luxury tiers)
   - Transport options (inter-city and local)
   - Current travel advisories or warnings
   - Cultural notes and things to be aware of
5. Estimate cumulative trip cost based on number of travelers and days.

**Outputs:**
- `DestinationIntelligenceObject` (structured JSON)
- Cost summary table

**Skills:** Tavily search query formulation, data deduplication, multilingual output synthesis, cost estimation  
**MCP Tools:** Tavily Search API (primary web retrieval), vector DB semantic search (document retrieval)  
**Important:** All retrieved data must include source URL and retrieval timestamp for traceability.

---

### Agent 5 — Assignment Agent

**Role:** Takes the list of attractions from the Retriever Agent and assigns each attraction to a geographic location on the map. Determines which attractions are suitable given the user's interests, travel dates, and constraints.

**Trigger:** Receives `DestinationIntelligenceObject` from the Data Control Agent.

**Inputs:**
- `DestinationIntelligenceObject` (attraction list)
- User preferences: interests (culture, food, adventure, etc.), mobility constraints, group composition (family, solo, couple)
- Travel date range and number of days available

**Processing steps:**
1. Geocode each attraction to a latitude/longitude coordinate using a geocoding MCP tool (Google Maps Geocoding API or Nominatim).
2. Filter attractions based on user preferences and suitability (e.g., exclude physically demanding attractions for elderly travelers).
3. Group attractions by geographic proximity (clustering) to build logical day-clusters.
4. Score each attraction on relevance (match to user interests), accessibility (distance from accommodation), and cost (within budget).
5. Select the top attractions per day based on realistic visit durations and opening hours.
6. Push each selected attraction as a map pin to the existing map interface via the Map MCP tool.
7. Return a structured `DailyAttractionPlan`: for each day, a list of assigned attractions with geocoordinates, visit order (preliminary), estimated time at each, and estimated cost.

**Outputs:**
- `DailyAttractionPlan` (structured JSON with geocoordinates)
- Map pin data (pushed to the front-end map via MCP)

**Skills:** Geospatial reasoning, attraction filtering, user preference matching, map integration  
**MCP Tools:** Geocoding API (Google Maps or Nominatim), existing map interface MCP, attraction scoring logic

---

### Agent 6 — Travel Optimization Agent

**Role:** Takes the `DailyAttractionPlan` and calculates the optimal route for each day — minimizing travel time, factoring in transport mode, opening hours, and realistic time budgets.

**Trigger:** Receives `DailyAttractionPlan` from the Data Control Agent.

**Inputs:**
- `DailyAttractionPlan` (attractions per day with geocoordinates)
- Preferred transport mode (walking, public transit, taxi/ride-hail, rental car)
- Start point each day (hotel or accommodation location)
- Any fixed-time constraints (pre-booked tours, flight departure times)

**Processing steps:**
1. For each day's set of attractions, calculate a distance matrix between all locations (including the starting point).
2. Apply a Traveling Salesman Problem (TSP) heuristic (nearest-neighbor or 2-opt improvement) to find an efficient visit sequence.
3. Retrieve travel time estimates between each consecutive pair of locations using a routing API (Google Maps Directions or OpenRouteService).
4. Build a time-blocked schedule for each day:
   - Departure time from hotel
   - Arrival and departure time at each attraction (accounting for visit duration + travel time)
   - Meal break slots
   - Buffer time for transport delays
5. Flag any days where the planned attractions exceed reasonable daily hours (e.g., more than 10 hours active time) and suggest cutting or redistributing.
6. Calculate total transport cost per day (taxi fares, transit tickets, fuel estimates).

**Outputs:**
- `OptimizedItinerary`: day-by-day schedule with ordered attractions, time blocks, transport legs, and cost breakdown
- Warning flags for any over-scheduled days or conflicting constraints

**Skills:** Route optimization algorithms, travel time estimation, schedule construction, cost calculation  
**MCP Tools:** Google Maps Directions API or OpenRouteService MCP, transport cost estimator

---

### Agent 7 — Aggregator Agent

**Role:** Takes all outputs from the pipeline and compiles them into a single, beautifully structured itinerary object. This object is the source of truth for the export module.

**Trigger:** Receives `OptimizedItinerary` from the Data Control Agent as the final step in the chain.

**Inputs:**
- `OptimizedItinerary` (from Optimization Agent)
- `DestinationIntelligenceObject` (from Retriever Agent) — for contextual descriptions
- User metadata: names, travel dates, trip title

**Processing steps:**
1. Merge all pipeline outputs into a unified `TravelPlanObject`:
   - Trip header (title, dates, destination, number of travelers)
   - Day-by-day itinerary (ordered schedule, attraction descriptions, photos if available, costs)
   - Total cost summary (accommodation placeholder, transport, attractions, daily meals estimate)
   - Destination intelligence summary (top tips, cultural notes, warnings)
   - Map data (list of all pinned locations)
2. Apply formatting rules: consistent naming, language normalization, cost currency formatting.
3. Validate completeness: every day must have at least one attraction, a start point, and a cost estimate.
4. Generate a summary paragraph for each day (written by the LLM) in the user's preferred output language.
5. Pass the `TravelPlanObject` to the Export Module.

**Outputs:**
- `TravelPlanObject` (complete, validated, export-ready JSON)
- Day summary paragraphs (LLM-generated prose)

**Skills:** Data aggregation, formatting, completeness validation, LLM prose generation  
**MCP Tools:** LLM API (for day summary paragraph generation), currency conversion API (if multi-currency)

---

### Export Module (Post-Agent)

**Role:** Renders the `TravelPlanObject` into a downloadable HTML page and/or PDF document.

**Inputs:**
- `TravelPlanObject` from the Aggregator Agent
- User's preferred export format (HTML, PDF, or both)

**Processing steps:**
1. Load the appropriate Jinja2 HTML template.
2. Inject all data from `TravelPlanObject` into the template.
3. Render the HTML file and save it to the output store.
4. If PDF is requested: use WeasyPrint or Playwright headless browser to render the HTML to PDF.
5. Return a download link to the user interface.

**Output:** HTML file, PDF file, or both — downloadable by the user.

---

## 5. Phase-by-Phase Development Plan

The project is divided into four phases, each with a gate review before the next phase begins.

---

### Phase 1 — Foundation & Infrastructure (Weeks 1–3)

**Objective:** Establish all infrastructure, development environments, and base libraries. No agent logic is built in this phase — only the scaffolding on which agents will run.

**Week 1 — Project Setup**

- Set up the Git repository with branch strategy: `main`, `develop`, `feature/*`, `release/*`.
- Configure CI/CD pipeline (GitHub Actions or GitLab CI): linting, unit test run, Docker build on each push.
- Define Docker Compose environment: app server, vector DB, relational DB, Redis (for task queue), and a development Jupyter environment.
- Write the project `README.md`, contributing guidelines, and environment setup instructions.
- Create the shared data schema definitions: `ChunkObject`, `DestinationIntelligenceObject`, `DailyAttractionPlan`, `OptimizedItinerary`, `TravelPlanObject`. These schemas are the contract between all agents.
- Set up logging and observability: structured JSON logs, a local LangSmith or LangFuse instance for agent tracing.

**Week 2 — Vector Database & Embedding Infrastructure**

- Deploy Qdrant (self-hosted via Docker) or configure Pinecone cloud instance.
- Design the vector collection schema:
  - Collection name: `travel_docs_{session_id}`
  - Payload fields: `chunk_text`, `source_file`, `language`, `page_number`, `chunk_index`, `session_id`, `timestamp`
- Implement the embedding utility function: takes a list of text strings, calls the embedding model, returns vectors. Support both OpenAI `text-embedding-3-small` and `sentence-transformers/paraphrase-multilingual-mpnet-base-v2` as selectable options.
- Write unit tests: embed 10 sample chunks in English, Thai, and Chinese; confirm storage and retrieval from the vector DB.
- Implement a basic semantic search function: given a query string, return top-k most similar chunks from the vector DB.

**Week 3 — LLM Orchestration Layer & MCP Scaffolding**

- Set up the LangGraph or CrewAI framework and define the agent graph topology (node definitions, edge logic, shared state schema).
- Configure the Claude API client (Anthropic SDK) with retry logic, timeout handling, and rate limit management.
- Create the MCP server scaffolding: define the tool schemas for all agents (Tavily search, geocoding, map pin push, routing API, vector DB read/write). No live API calls yet — stubs only.
- Set up Redis for task queue management (Celery or equivalent) to handle asynchronous agent execution.
- Write integration test: LangGraph initializes, passes a dummy task between two stub agents, returns a result. Confirm state propagates correctly.

**Phase 1 Gate Review Criteria:**
- Vector DB running and accessible; can store and retrieve 100 test vectors.
- Embedding function returns valid vectors for English, Thai, and Chinese input.
- LangGraph agent graph initializes without error; stub agents pass state correctly.
- All MCP tool schemas defined and documented.
- CI/CD pipeline running on every commit.

---

### Phase 2 — Document Ingestion & Agent Core (Weeks 4–7)

**Objective:** Build the document upload pipeline and the first three agents: Embedding Agent, Central LLM Command, and Data Control Agent. By end of Phase 2, a user can upload a document and have it semantically searchable.

**Week 4 — Document Upload & Parsing Pipeline**

- Build the file upload API endpoint (FastAPI): accepts PDF, DOCX, DOC. Validate file type and size (max 20 MB per file, max 5 files per session).
- Implement PDF text extraction using PyMuPDF. Handle edge cases: scanned PDFs (flag for OCR), password-protected PDFs (return user-facing error), PDFs with embedded tables (extract as plain text).
- Implement DOCX/DOC extraction using python-docx. Handle embedded images (skip with notation), tables (convert to plain text rows).
- Implement language detection (langdetect library). For Thai and Chinese, validate that the correct character encoding is preserved post-extraction.
- Implement the chunking function: 400–600 token chunks with 50-token overlap. Use tiktoken for token counting. Preserve paragraph boundaries where possible.
- Write tests: upload a 20-page English PDF, a 15-page Thai DOCX, and a 10-page Chinese PDF. Confirm correct extraction and chunking for all three.

**Week 5 — Embedding Agent (Agent 1)**

- Build Embedding Agent as a LangGraph node.
- Implement the embedding call with batch processing (embed 20 chunks per API call to stay within rate limits).
- Implement vector write to Qdrant/Pinecone with full metadata payload.
- Implement error handling: if embedding fails for a batch, retry up to 3 times with exponential backoff; if still failing, log and skip with a warning.
- Implement a session progress callback: emit progress updates (e.g., "Embedded 40 of 120 chunks") to the front end via WebSocket.
- Write integration test: upload a 30-page document, confirm all chunks are embedded and stored; confirm semantic search returns relevant results.

**Week 6 — Central LLM Command (Agent 2)**

- Build the Central LLM Command as a LangGraph orchestrator node.
- Implement the context synthesis function: retrieve top-20 most relevant chunks from the vector DB using the user's travel query, summarize them into a Context Brief.
- Implement the task planning prompt: given the Context Brief and user request, produce a structured Task Plan (JSON) specifying each agent's task and inputs.
- Implement task dispatch: iterate through the Task Plan and call each agent node in sequence, passing shared state.
- Implement failure handling: if an agent returns an error flag, Central LLM Command re-evaluates and either retries, skips, or asks the user for clarification.
- Test with three scenarios: (a) user uploads a document and requests a 3-day Bangkok itinerary, (b) user provides no document and requests a 5-day Chiang Mai itinerary, (c) user provides a Chinese-language hotel brochure for Kunming.

**Week 7 — Data Control Agent (Agent 3)**

- Build the Data Control Agent as a LangGraph node.
- Define JSON schemas for each inter-agent data object: `ChunkObject`, `DestinationIntelligenceObject`, `DailyAttractionPlan`, `OptimizedItinerary`, `TravelPlanObject`.
- Implement the schema validation function (Pydantic models): validate each agent's output before passing to the next.
- Implement the transformation functions: convert raw text extraction output → structured `DestinationObject`, convert raw Tavily results → `DestinationIntelligenceObject`, etc.
- Implement session snapshots: after each agent completes, write the current state to the session database (PostgreSQL or MongoDB). This enables pipeline recovery if a later agent fails.
- Write tests: intentionally pass malformed data between agents; confirm that Data Control Agent catches validation errors and logs them correctly.

**Phase 2 Gate Review Criteria:**
- Full upload-to-embedding pipeline works end-to-end for PDF, DOCX, DOC in English, Thai, and Chinese.
- Central LLM Command produces a valid Task Plan from a natural language travel request.
- Data Control Agent validates, transforms, and stores inter-agent data correctly.
- Session state persists in the database after each agent step.

---

### Phase 3 — Intelligence Agents (Weeks 8–11)

**Objective:** Build the three intelligence agents — Retriever, Assignment, and Optimization — and connect them into the full agent chain through the Data Control Agent.

**Week 8 — Retriever Agent (Agent 4)**

- Build the Retriever Agent as a LangGraph node.
- Integrate Tavily Search API via MCP tool. Define the query templates for each information type: attractions, costs, transport, warnings, cultural notes.
- Implement a multi-query search strategy: for each destination, run 4–6 targeted searches (attractions, budget guide, safety, transport, local tips). Aggregate and deduplicate results.
- Implement the document-source retrieval: run a parallel semantic search against the session vector DB to pull any destination information from uploaded documents.
- Implement source merging: combine web results and document results; flag any contradictions.
- Implement the `DestinationIntelligenceObject` builder: populate all fields from merged results.
- Implement cost estimation: for a given destination, number of travelers, and number of days, produce a cost range estimate (budget / mid-range / luxury).
- Write tests: run the Retriever Agent for Bangkok, Chiang Mai, and Kunming; validate that all `DestinationIntelligenceObject` fields are populated; confirm cost estimates are reasonable.

**Week 9 — Assignment Agent (Agent 5)**

- Build the Assignment Agent as a LangGraph node.
- Integrate geocoding MCP tool (Google Maps Geocoding API or Nominatim). Implement geocoding for each attraction name in the `DestinationIntelligenceObject`.
- Implement attraction filtering: score each attraction on user interest match (0–1), accessibility, and cost fit. Reject attractions below a configurable threshold.
- Implement geographic clustering: group attractions by proximity using a simple k-means or DBSCAN algorithm. Each cluster becomes a candidate day plan.
- Implement the day assignment logic: assign clusters to days, balancing load across the number of travel days.
- Implement the map pin push: call the existing map interface MCP tool to display each selected attraction as a pin on the map. Pins should carry metadata: attraction name, category, estimated cost, visit duration.
- Build the `DailyAttractionPlan` output object.
- Write tests: run the Assignment Agent for a 5-day Bangkok itinerary; confirm that geocoding succeeds for all attractions; confirm that map pins appear; confirm that attractions are reasonably distributed across days.

**Week 10 — Optimization Agent (Agent 6)**

- Build the Optimization Agent as a LangGraph node.
- Implement the distance matrix calculation using the routing API (Google Maps Directions or OpenRouteService via MCP).
- Implement the TSP heuristic (nearest-neighbor with 2-opt improvement). For typical day plans of 4–6 attractions, this runs in milliseconds.
- Implement the time-blocked schedule builder: for each day, produce a timeline from departure to return, including travel legs, attraction visits, and meal breaks.
- Implement daily schedule validation: flag any days exceeding 10 hours of active time; suggest dropping or redistributing attractions.
- Implement transport cost calculation per day.
- Build the `OptimizedItinerary` output object.
- Write tests: run the Optimization Agent for a 3-day Bangkok plan; confirm route makes geographic sense (no unnecessary backtracking); confirm schedule respects attraction opening hours; confirm daily hours are within the 10-hour limit.

**Week 11 — Full Agent Chain Integration**

- Connect all six agents (Embedding → Central LLM Command → Data Control → Retriever → Assignment → Optimization) into the complete LangGraph execution graph.
- Implement end-to-end state passing: shared state object propagates all the way from document upload to the Optimization Agent output.
- Implement the WebSocket progress feed: emit real-time status updates from each agent to the front end ("Extracting document...", "Searching for destinations...", "Optimizing route...", etc.).
- Run three full end-to-end integration tests:
  - Test 1: User uploads a Thai hotel brochure for Phuket. Requests 4-day itinerary, budget tier, family group.
  - Test 2: User uploads an English travel guide PDF for Beijing. Requests 7-day itinerary, mid-range, couple.
  - Test 3: User provides no document. Requests 3-day itinerary for Chiang Mai, solo traveler, cultural interests.
- Fix any integration issues identified in tests.

**Phase 3 Gate Review Criteria:**
- All three intelligence agents (Retriever, Assignment, Optimization) produce correct outputs individually.
- Full agent chain runs end-to-end without manual intervention for all three integration test scenarios.
- Map pins appear correctly for all tested destinations.
- Optimized itineraries are logically ordered and within daily time limits.
- WebSocket progress feed works correctly in the front end.

---

### Phase 4 — Aggregator, Export, and Polish (Weeks 12–14)

**Objective:** Build the Aggregator Agent and Export Module, integrate the full pipeline into the front end, and deliver a production-ready system.

**Week 12 — Aggregator Agent (Agent 7) & Export Module**

- Build the Aggregator Agent as a LangGraph node.
- Implement the `TravelPlanObject` builder: merge all pipeline outputs into a single validated object.
- Implement LLM-generated day summaries: for each day in the itinerary, call Claude to write a 2–3 sentence narrative summary in the user's preferred language (English, Thai, or Chinese).
- Implement completeness validation: ensure every day has at least one attraction, a schedule, and a cost entry. Raise an alert if any field is missing.
- Build the Jinja2 HTML template for the export:
  - Trip header with destination, dates, traveler count
  - Day-by-day accordion sections: schedule, attraction descriptions, map thumbnail, daily cost
  - Total cost summary table
  - Destination tips and cultural notes section
  - Embedded map (iframe from the existing map interface)
- Implement PDF export using WeasyPrint (for server-side rendering) or Playwright (for pixel-perfect HTML-to-PDF).
- Generate download links and store export files in a temporary file store (S3-compatible or local).
- Write tests: generate HTML and PDF exports for the three integration test scenarios from Phase 3. Review output manually for formatting quality.

**Week 13 — Front-End Integration & UX**

- Build or update the upload page: drag-and-drop file upload zone with language badge display (shows detected language per file after upload).
- Build the travel request form: destination input, travel dates (date picker), number of travelers, budget tier selector, interests multi-select, transport preference selector.
- Build the progress tracker UI: step-by-step indicator showing which agent is currently active, with real-time status messages from the WebSocket feed.
- Build the itinerary preview page: display the aggregated plan in the browser before export. Day-by-day accordion. Map panel on the right.
- Build the export controls: "Download HTML" and "Download PDF" buttons. Show file size and estimated download time.
- Conduct UX review: walk through the full workflow as a non-technical user. Identify and fix any friction points.

**Week 14 — Performance Tuning, Error Hardening & Deployment Prep**

- Performance audit: measure end-to-end pipeline time for a 5-day itinerary. Target: under 3 minutes. Identify the slowest steps and optimize (caching, parallel agent execution where safe, batch API calls).
- Implement caching: cache Tavily search results and geocoding results for popular destinations (TTL: 24 hours). Reduces API costs and speeds up repeat queries.
- Error hardening: review all agent error paths. Ensure every failure mode returns a user-friendly message and logs enough context to debug. No silent failures.
- Security review: validate file upload security (file type validation, virus scanning stub, size limits). Validate API key storage (environment variables, not hardcoded). Validate that session data is isolated between users.
- Write the deployment runbook: step-by-step instructions for deploying the system to production (Docker Compose or Kubernetes). Include environment variable configuration, secret management, database migration steps, and rollback procedure.
- Conduct final end-to-end regression test across all three integration test scenarios from Phase 3. All tests must pass.
- Tag the release candidate: `v1.0.0-rc1`.

**Phase 4 Gate Review Criteria:**
- HTML and PDF exports are clean, professional, and accurate for all test scenarios.
- Front-end workflow is usable without technical knowledge.
- End-to-end pipeline completes within 3 minutes for a 5-day itinerary.
- All error paths produce user-facing messages and structured logs.
- Deployment runbook tested on a clean environment.
- All Phase 3 integration tests still pass after Phase 4 changes.

---

## 6. Technology Stack & Tooling

### 6.1 Core Framework

| Component | Technology | Rationale |
|---|---|---|
| Agent Orchestration | LangGraph (preferred) or CrewAI | LangGraph offers fine-grained control over state and execution flow; CrewAI is faster to prototype |
| LLM | Claude Sonnet 4 via Anthropic API | Large context window, strong multilingual reasoning, reliable structured output |
| Embedding Model | OpenAI text-embedding-3-small (primary) | Best multilingual performance; sentence-transformers as offline fallback |
| API Framework | FastAPI (Python) | Async support, automatic OpenAPI docs, well-suited for LLM streaming |
| Task Queue | Celery + Redis | Async agent execution, retry handling, pipeline monitoring |

### 6.2 Data Layer

| Component | Technology | Rationale |
|---|---|---|
| Vector Database | Qdrant (self-hosted) or Pinecone (cloud) | Qdrant: free, no vendor lock-in; Pinecone: fully managed, simpler ops |
| Relational/Document DB | PostgreSQL | Session state, user data, export artifacts |
| File Storage | S3-compatible (MinIO or AWS S3) | Storing uploaded files and export artifacts |
| Caching | Redis | Destination search result caching, session data |

### 6.3 Document Processing

| Component | Technology | Notes |
|---|---|---|
| PDF extraction | PyMuPDF (fitz) | Fast, reliable; handles complex layouts better than PyPDF2 |
| DOCX/DOC extraction | python-docx | Standard library for DOCX; for legacy DOC, convert via LibreOffice in headless mode |
| Language detection | langdetect + fastText | langdetect for quick detection; fastText for higher accuracy on short Thai/Chinese segments |
| Token counting | tiktoken | Required for accurate chunk size targeting |

### 6.4 Agent Tools & MCP Integrations

| Agent | MCP Tool / API | Purpose |
|---|---|---|
| Embedding Agent | Qdrant MCP / Pinecone MCP | Vector storage and retrieval |
| Retriever Agent | Tavily Search MCP | Live web search for destination data |
| Assignment Agent | Google Maps Geocoding MCP | Convert attraction names to coordinates |
| Assignment Agent | Map Interface MCP | Push pins to the existing map front end |
| Optimization Agent | Google Maps Directions MCP or OpenRouteService MCP | Route and travel time calculation |
| Aggregator Agent | Anthropic Claude API | Generate day narrative summaries |
| Export Module | WeasyPrint or Playwright | HTML-to-PDF rendering |

### 6.5 Development & Operations

| Component | Technology |
|---|---|
| Version control | Git (GitHub or GitLab) |
| CI/CD | GitHub Actions or GitLab CI |
| Containerization | Docker + Docker Compose (dev), Kubernetes (prod option) |
| Agent tracing & observability | LangSmith or LangFuse |
| Secrets management | .env files (dev), HashiCorp Vault or AWS Secrets Manager (prod) |
| Testing | pytest (unit + integration), Playwright (E2E front-end tests) |

---

## 7. Data Flow & Integration Design

### 7.1 Shared State Object

All agents operate on a shared `TravelPlanningState` object that is passed through the LangGraph execution graph. Each agent reads from and writes to this object. The Data Control Agent validates the state after each write.

```python
class TravelPlanningState(TypedDict):
    session_id: str
    user_request: UserRequest          # destination, dates, travelers, preferences
    uploaded_files: List[UploadedFile] # file metadata + extraction status
    chunks: List[ChunkObject]          # extracted text chunks
    vector_collection_id: str          # Qdrant/Pinecone collection ID for this session
    context_brief: ContextBrief        # synthesized from documents by Central LLM Command
    task_plan: TaskPlan                # agent task list from Central LLM Command
    destination_intelligence: DestinationIntelligenceObject  # from Retriever Agent
    daily_attraction_plan: DailyAttractionPlan               # from Assignment Agent
    optimized_itinerary: OptimizedItinerary                  # from Optimization Agent
    travel_plan: TravelPlanObject                            # from Aggregator Agent
    export_urls: ExportUrls            # download links from Export Module
    errors: List[AgentError]           # error log from all agents
    current_agent: str                 # which agent is currently executing
    pipeline_status: str               # pending / running / completed / failed
```

### 7.2 API Endpoints

| Endpoint | Method | Description |
|---|---|---|
| `/api/upload` | POST | Accept file upload(s), return session ID |
| `/api/session/{id}/request` | POST | Submit travel request to Central LLM Command |
| `/api/session/{id}/status` | GET | Poll pipeline status (alternatively: WebSocket) |
| `/api/session/{id}/itinerary` | GET | Retrieve the final `TravelPlanObject` |
| `/api/session/{id}/export/html` | GET | Download HTML export |
| `/api/session/{id}/export/pdf` | GET | Download PDF export |
| `/ws/session/{id}` | WebSocket | Real-time agent progress updates |

### 7.3 Inter-Agent Communication Patterns

- **Sequential dispatch:** Central LLM Command dispatches tasks one at a time via the LangGraph edge logic. The next agent does not start until the Data Control Agent confirms the previous agent's output is valid.
- **Parallel execution (Phase 2 optimization):** Retriever Agent can run parallel Tavily searches for multiple destinations simultaneously. Assignment Agent can geocode all attractions in parallel. These parallelisms are internal to each agent, not between agents.
- **Failure propagation:** If any agent sets `pipeline_status = "failed"` and the error is non-recoverable, the Central LLM Command stops dispatching and returns a user-facing error via the WebSocket.

---

## 8. Timeline & Milestones

### 8.1 Master Timeline

| Phase | Weeks | Key Deliverable |
|---|---|---|
| Phase 1: Foundation | Wk 1–3 | Infrastructure ready; vector DB running; LangGraph scaffolded |
| Phase 2: Document Ingestion | Wk 4–7 | Upload pipeline live; Embedding Agent + Central LLM Command + Data Control Agent operational |
| Phase 3: Intelligence Agents | Wk 8–11 | Retriever, Assignment, Optimization agents live; full agent chain connected |
| Phase 4: Aggregator & Export | Wk 12–14 | Aggregator, Export, front-end integration; production-ready release candidate |

### 8.2 Key Milestones

| Milestone | Target Week | Description |
|---|---|---|
| M1: Infrastructure Live | End of Week 3 | Vector DB, LangGraph, CI/CD all running |
| M2: First Document Embedded | End of Week 5 | A real uploaded document is stored in the vector DB and semantically searchable |
| M3: First Task Plan Generated | End of Week 6 | Central LLM Command produces a valid Task Plan from a user travel request |
| M4: First Live Destination Data Retrieved | End of Week 8 | Retriever Agent returns a complete `DestinationIntelligenceObject` from Tavily |
| M5: First Map Pins Placed | End of Week 9 | Attractions appear on the map for a test itinerary |
| M6: First Optimized Route | End of Week 10 | Optimization Agent produces a time-blocked, geographically ordered schedule |
| M7: Full Chain Integration Complete | End of Week 11 | End-to-end pipeline runs without manual intervention |
| M8: First HTML/PDF Export | End of Week 12 | Clean, downloadable itinerary document generated |
| M9: Front-End Integration Complete | End of Week 13 | Full workflow usable by a non-technical user |
| M10: Release Candidate | End of Week 14 | `v1.0.0-rc1` tagged; all tests passing; deployment runbook ready |

### 8.3 Buffer & Contingency

Weeks 15–16 are reserved as contingency. Common causes of delays in AI agent projects include: API rate limit issues discovered in integration, multilingual extraction edge cases, geocoding coverage gaps for less-common destinations, and PDF rendering quality issues. Do not commit these weeks to scope until Phase 3 is complete.

---

## 9. Team Structure & Responsibilities

### 9.1 Recommended Team

| Role | Responsibilities | Estimated Involvement |
|---|---|---|
| **Technical Lead / Architect** | System design decisions, agent architecture, data schema ownership, code reviews | Full-time |
| **Backend Developer (AI/ML)** | Agent implementation, LangGraph graph design, LLM prompt engineering, embedding pipeline | Full-time |
| **Backend Developer (API/Infra)** | FastAPI endpoints, database design, Docker/deployment, CI/CD, security | Full-time |
| **Front-End Developer** | Upload UI, progress tracker, itinerary preview, export controls, WebSocket integration | Part-time (Weeks 1–3 planning; full-time Weeks 12–14) |
| **QA Engineer** | Test case design, integration test execution, regression testing, UAT coordination | Part-time (ramp up in Phase 3) |
| **Project Manager** | Sprint planning, stakeholder communication, risk tracking, gate reviews | Part-time |

> **Note:** For a smaller team, the Technical Lead can own the AI/ML backend role, and a single full-stack developer can cover both backend and front-end roles. This extends the timeline to approximately 18–20 weeks.

### 9.2 Decision Authority

| Decision Type | Decision Maker |
|---|---|
| LLM model selection and prompt changes | Technical Lead |
| Vector DB technology choice | Technical Lead + Backend Developer (AI/ML) |
| API provider selection (Tavily, Google Maps, etc.) | Project Manager (cost/budget implications) |
| Front-end design and UX | Front-End Developer + Project Manager |
| Release go/no-go at each gate review | Technical Lead + Project Manager |

---

## 10. Risk Register

| # | Risk | Probability | Impact | Mitigation |
|---|---|---|---|---|
| R1 | Thai and Chinese PDF extraction produces garbled text due to encoding issues | Medium | High | Test encoding early (Week 4). Use PyMuPDF's explicit encoding detection. Have a LibreOffice conversion fallback. |
| R2 | Tavily search returns insufficient or inaccurate data for less-common destinations | Medium | High | Build a confidence threshold check in the Retriever Agent. Fall back to a secondary search (Serper or Brave Search API) if Tavily returns < 3 relevant results. |
| R3 | Google Maps API costs exceed budget at scale | Medium | Medium | Use Nominatim (free, open-source) for geocoding in development. Switch to Google only if precision is insufficient. Cache all geocoding results permanently. |
| R4 | LangGraph execution graph becomes difficult to debug when multiple agents fail simultaneously | Low | High | Implement LangFuse tracing from Day 1. Design agent state so every step is independently recoverable from the session database snapshot. |
| R5 | PDF-to-PDF rendering quality is poor for complex HTML layouts | Medium | Medium | Start testing WeasyPrint in Week 12. If quality is insufficient, switch to Playwright headless rendering. Allocate 3 days of buffer for this. |
| R6 | Central LLM Command produces inconsistent Task Plans for ambiguous user inputs | Medium | Medium | Write detailed system prompts with explicit examples (few-shot). Add a structured output parser (Pydantic) that enforces the Task Plan schema. Log all generated Task Plans for review. |
| R7 | Pipeline exceeds the 3-minute performance target for complex itineraries | Medium | Low | Instrument timing for each agent from Phase 2. Implement parallel Tavily searches in Week 8. Add destination caching in Week 14. |
| R8 | MCP tool connectivity issues with the existing map interface | Low | High | Clarify the existing map interface's API contract and authentication before Week 9. Build a mock MCP stub for testing that does not depend on the live map. |
| R9 | Scope creep: stakeholders request additional agent features mid-development | High | Medium | Lock the Phase 3 and Phase 4 scope at the Phase 2 gate review. New requests go to a backlog for v1.1. |

---

## 11. Testing & Quality Assurance Plan

### 11.1 Test Levels

**Unit Tests (written alongside each component)**
- Embedding function: input text → returns correct-dimension vector.
- Chunking function: input document text → returns chunks within 400–600 token range with correct overlap.
- Schema validation: Pydantic models correctly reject malformed data.
- Route optimization: TSP heuristic returns a valid tour for a set of 5 test coordinates.

**Integration Tests (written at end of each Phase)**
- Phase 2: Upload → Parse → Chunk → Embed → Store → Semantic Search returns relevant results.
- Phase 3: Full agent chain from Central LLM Command to Optimization Agent, for 3 test scenarios.
- Phase 4: Full pipeline including Aggregator + Export, for 3 test scenarios.

**End-to-End Tests (Phase 4, Week 13)**
- Playwright tests simulating a non-technical user completing the full workflow: upload → request → view itinerary → download.

### 11.2 Test Scenarios

| Scenario | Language | Destination | Days | Budget | Group |
|---|---|---|---|---|---|
| S1 | Thai (DOCX) | Phuket, Thailand | 4 | Budget | Family |
| S2 | English (PDF) | Beijing, China | 7 | Mid-range | Couple |
| S3 | No upload | Chiang Mai, Thailand | 3 | Any | Solo |
| S4 | Chinese (PDF) | Chengdu, China | 5 | Luxury | Group |
| S5 | Mixed (EN + TH) | Bangkok, Thailand | 2 | Budget | Business |

### 11.3 Acceptance Criteria

All integration tests and end-to-end tests must pass before a gate review approves the move to the next phase. A test "passes" when:
- No unhandled exceptions occur.
- All required `TravelPlanObject` fields are populated.
- The exported HTML/PDF is visually clean and accurate.
- The pipeline completes within the 3-minute target.
- Map pins appear correctly for all attractions.

---

## 12. Deployment & Release Strategy

### 12.1 Environments

| Environment | Purpose | Infrastructure |
|---|---|---|
| Development | Local development and unit testing | Docker Compose on developer machine |
| Staging | Integration testing and QA | Cloud VM or Kubernetes namespace |
| Production | Live user-facing system | Cloud Kubernetes cluster (GKE, EKS, or similar) |

### 12.2 Deployment Architecture (Production)

- **App servers:** 2–3 replicas of the FastAPI backend behind a load balancer.
- **Agent workers:** 2–4 Celery workers for async agent execution (scale based on queue depth).
- **Vector DB:** Qdrant cluster (2 nodes minimum for production reliability) or Pinecone cloud.
- **Relational DB:** PostgreSQL with daily backups.
- **Redis:** Single instance (or Redis cluster for high availability).
- **File storage:** S3-compatible store for uploaded files and export artifacts. Lifecycle policy: delete uploaded files after 7 days; delete export artifacts after 30 days.

### 12.3 Release Versioning

- `v1.0.0`: Initial production release (end of Week 14).
- `v1.1.0`: First feature increment — to be planned post-v1.0 based on user feedback and backlog.
- Hotfix releases: `v1.0.x` — for critical production bugs only, with same-day deployment capability.

---

## 13. Open Questions & Decisions Required

The following items require a decision from the project stakeholder before or during development. Each has a deadline to avoid blocking the relevant phase.

| # | Question | Decision Required By | Impact if Delayed |
|---|---|---|---|
| Q1 | Which vector database: Qdrant (self-hosted) or Pinecone (cloud-managed)? | End of Week 1 | Blocks Phase 1 Week 2 infrastructure setup |
| Q2 | Which routing API: Google Maps Directions (paid, high accuracy) or OpenRouteService (free, lower accuracy for Southeast Asia)? | End of Week 7 | Blocks Optimization Agent development in Week 10 |
| Q3 | What is the API contract and authentication mechanism for the existing map interface? | End of Week 7 | Blocks Assignment Agent map integration in Week 9 |
| Q4 | What is the target deployment environment: cloud (which provider?) or on-premises? | End of Week 10 | Blocks deployment architecture planning in Phase 4 |
| Q5 | Should the system support multi-destination itineraries (e.g., Bangkok + Chiang Mai in one trip) in v1.0, or is this deferred to v1.1? | End of Week 6 | Affects Central LLM Command task planning logic design |
| Q6 | What is the budget for external API costs per month (Tavily, Google Maps, OpenAI embeddings, Claude API)? | End of Week 1 | Affects API provider choices and caching strategy |
| Q7 | Should export documents be stored and accessible via a shareable link, or download-only? | End of Week 11 | Affects Export Module and file storage design |

---

## 14. Revision History

| Version | Date | Author | Description |
|---|---|---|---|
| DRAFT v0.1 | April 15, 2026 | Project Manager | Initial draft — full project plan for review |

---

*End of Document — PRJ-AI-TRAVEL-001 DRAFT v0.1*

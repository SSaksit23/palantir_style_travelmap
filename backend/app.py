"""
Travel Palantie — Flask Backend
Full multi-agent AI travel planning system.

Endpoints:
  GET  /api/health                    — Health check
  POST /api/chat                      — OpenAI GPT-4o proxy
  POST /api/route                     — OpenRouteService driving directions proxy
  POST /api/upload                    — Upload documents for ingestion
  POST /api/session/<id>/request      — Start AI pipeline for a travel request
  GET  /api/session/<id>/status       — Poll pipeline status
  GET  /api/session/<id>/itinerary    — Get final travel plan JSON
  GET  /api/session/<id>/export/html  — Download HTML itinerary
  GET  /api/session/<id>/export/pdf   — Download PDF itinerary
"""

import json
import os
import threading
import uuid
from functools import wraps
from pathlib import Path

import requests as http_requests
from dotenv import load_dotenv
from flask import Flask, Response, jsonify, request, send_file, stream_with_context
from flask_cors import CORS
from openai import OpenAI

# ─── Setup ────────────────────────────────────────────────────────────────────

ROOT_ENV = os.path.join(os.path.dirname(__file__), '..', '.env')
load_dotenv(ROOT_ENV, override=False)

OPENAI_API_KEY = os.environ.get('OPENAI_API_KEY', '')
ORS_API_KEY = os.environ.get('OPENROUTESERVICE_API_KEY', '')
OPENAI_MODEL = os.environ.get('OPENAI_MODEL_ANALYSIS', 'gpt-4o')

UPLOAD_DIR = Path(__file__).parent / "uploads"
EXPORT_DIR = Path(__file__).parent / "exports"
UPLOAD_DIR.mkdir(exist_ok=True)
EXPORT_DIR.mkdir(exist_ok=True)

app = Flask(__name__)
CORS(app, origins=['http://localhost:5173', 'http://localhost:4173'])

client = OpenAI(api_key=OPENAI_API_KEY) if OPENAI_API_KEY else None

# In-memory session store (use Redis/PostgreSQL in production)
sessions: dict[str, dict] = {}


# ─── Helpers ──────────────────────────────────────────────────────────────────

def require_json(f):
    @wraps(f)
    def wrapper(*args, **kwargs):
        if not request.is_json:
            return jsonify({'error': 'Content-Type must be application/json'}), 415
        return f(*args, **kwargs)
    return wrapper


# ─── Document Extraction ──────────────────────────────────────────────────────

def _extract_travel_details(chunks) -> dict:
    """Use GPT-4o to extract travel request fields from uploaded document chunks."""
    sample_text = "\n\n".join(
        c.text if hasattr(c, 'text') else c.get('text', '')
        for c in chunks[:15]
    )[:6000]

    prompt = """Analyze this travel document and extract structured travel details.
Return a JSON object with these fields (use null for anything not found):

{
  "destination": "city/region name",
  "country": "country name",
  "travel_dates_start": "YYYY-MM-DD or null",
  "travel_dates_end": "YYYY-MM-DD or null",
  "num_days": number or null,
  "num_travelers": number or null,
  "budget_tier": "budget" or "mid_range" or "luxury" or null,
  "interests": ["culture", "food", ...] or [],
  "transport_preference": "walking" or "public_transit" or "taxi" or "rental_car" or null,
  "language": "en" or "th" or "zh" (detected from document language),
  "accommodation_location": "hotel/resort name or null",
  "special_requirements": "any special notes" or ""
}

For interests, pick from: culture, food, nature, adventure, history, shopping, nightlife, temples, museums, beaches, markets, photography, family, relaxation.
Infer budget_tier from context (e.g. 5-star hotels = luxury, hostels = budget).
Return ONLY valid JSON."""

    try:
        resp = client.chat.completions.create(
            model=OPENAI_MODEL,
            messages=[
                {"role": "system", "content": prompt},
                {"role": "user", "content": f"Document content:\n\n{sample_text}"},
            ],
            temperature=0.2,
            max_tokens=800,
            response_format={"type": "json_object"},
        )
        return json.loads(resp.choices[0].message.content)
    except Exception:
        return {}


# ─── Health ───────────────────────────────────────────────────────────────────

@app.get('/api/health')
def health():
    qdrant_ok = False
    try:
        from qdrant_client import QdrantClient
        qdrant_url = os.environ.get("QDRANT_URL", "http://localhost:6333")
        qc = QdrantClient(url=qdrant_url, timeout=3)
        qc.get_collections()
        qdrant_ok = True
    except Exception:
        pass

    return jsonify({
        'status': 'ok',
        'openai': bool(client),
        'ors': bool(ORS_API_KEY),
        'qdrant': qdrant_ok,
        'model': OPENAI_MODEL,
        'active_sessions': len(sessions),
    })


# ─── Chat Proxy ───────────────────────────────────────────────────────────────

@app.post('/api/chat')
@require_json
def chat():
    if not client:
        return jsonify({'error': 'OpenAI API key not configured on server'}), 503

    body = request.get_json()
    messages = body.get('messages', [])
    system_prompt = body.get('system', '')
    do_stream = bool(body.get('stream', False))

    full_messages = []
    if system_prompt:
        full_messages.append({'role': 'system', 'content': system_prompt})
    full_messages.extend(messages)

    if do_stream:
        def generate():
            with client.chat.completions.create(
                model=OPENAI_MODEL,
                messages=full_messages,
                stream=True,
                max_tokens=1024,
                temperature=0.7,
            ) as stream:
                for chunk in stream:
                    delta = chunk.choices[0].delta.content or ''
                    if delta:
                        yield f'data: {json.dumps({"choices": [{"delta": {"content": delta}}]})}\n\n'
            yield 'data: [DONE]\n\n'

        return Response(
            stream_with_context(generate()),
            mimetype='text/event-stream',
            headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'},
        )
    else:
        completion = client.chat.completions.create(
            model=OPENAI_MODEL,
            messages=full_messages,
            max_tokens=1024,
            temperature=0.7,
        )
        return jsonify({'content': completion.choices[0].message.content})


# ─── Route Proxy (multi-fallback: ORS -> OSRM -> Haversine) ──────────────────

@app.post('/api/route')
@require_json
def route():
    """Calculate driving route between two points.
    Accepts either {origin, destination} or {coordinates} format.
    Falls back: ORS -> OSRM -> Haversine."""
    import math

    body = request.get_json()

    origin = body.get('origin')
    destination = body.get('destination')
    coordinates = body.get('coordinates')
    mode = body.get('mode', 'drive')

    if origin and destination:
        o_lat, o_lng = origin['lat'], origin['lng']
        d_lat, d_lng = destination['lat'], destination['lng']
    elif coordinates and len(coordinates) >= 2:
        o_lng, o_lat = coordinates[0]
        d_lng, d_lat = coordinates[-1]
    else:
        return jsonify({'error': 'Provide {origin, destination} or {coordinates}'}), 400

    ors_profile = 'foot-walking' if mode == 'walk' else 'cycling-regular' if mode == 'bike' else 'driving-car'

    # 1. Try OpenRouteService
    if ORS_API_KEY:
        try:
            ors_resp = http_requests.get(
                f'https://api.openrouteservice.org/v2/directions/{ors_profile}',
                params={
                    'api_key': ORS_API_KEY,
                    'start': f'{o_lng},{o_lat}',
                    'end': f'{d_lng},{d_lat}',
                },
                timeout=15,
            )
            if ors_resp.ok:
                data = ors_resp.json()
                seg = data.get('features', [{}])[0].get('properties', {}).get('segments', [{}])[0]
                coords = data.get('features', [{}])[0].get('geometry', {}).get('coordinates', [])
                if seg.get('distance') is not None:
                    return jsonify({
                        'distance_km': seg['distance'] / 1000,
                        'duration_minutes': seg['duration'] / 60,
                        'mode': mode,
                        'path_coordinates': coords,
                        'success': True,
                        'source': 'openrouteservice',
                    })
        except Exception:
            pass

    # 2. Try OSRM public API
    try:
        osrm_url = f'https://router.project-osrm.org/route/v1/driving/{o_lng},{o_lat};{d_lng},{d_lat}?overview=full&geometries=geojson'
        osrm_resp = http_requests.get(osrm_url, timeout=30)
        if osrm_resp.ok:
            osrm_data = osrm_resp.json()
            if osrm_data.get('routes'):
                rt = osrm_data['routes'][0]
                return jsonify({
                    'distance_km': rt['distance'] / 1000,
                    'duration_minutes': rt['duration'] / 60,
                    'mode': mode,
                    'path_coordinates': rt['geometry']['coordinates'],
                    'success': True,
                    'source': 'osrm',
                })
    except Exception:
        pass

    # 3. Haversine fallback with 1.4x road factor
    R = 6371
    lat1 = math.radians(o_lat)
    lat2 = math.radians(d_lat)
    dlat = math.radians(d_lat - o_lat)
    dlng = math.radians(d_lng - o_lng)
    a = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlng / 2) ** 2
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    direct_km = R * c
    road_km = direct_km * 1.4
    avg_speed = 5 if mode == 'walk' else 15 if mode == 'bike' else 60
    duration_min = (road_km / avg_speed) * 60

    return jsonify({
        'distance_km': round(road_km, 2),
        'duration_minutes': round(duration_min, 1),
        'mode': mode,
        'path_coordinates': [[o_lng, o_lat], [d_lng, d_lat]],
        'success': True,
        'source': 'haversine',
        'note': 'Straight line estimate — add OPENROUTESERVICE_API_KEY for road routes',
    })


# ─── Document Upload ──────────────────────────────────────────────────────────

@app.post('/api/upload')
def upload():
    """Accept file upload(s), parse and embed them. Returns session_id."""
    if 'file' not in request.files:
        return jsonify({'error': 'No file provided. Use multipart/form-data with field name "file".'}), 400

    files = request.files.getlist('file')
    if not files:
        return jsonify({'error': 'No files in request'}), 400

    session_id = str(uuid.uuid4())
    session_dir = UPLOAD_DIR / session_id
    session_dir.mkdir(exist_ok=True)

    from agents.document_ingest import ingest_file
    from agents.embedding_agent import embed_and_store

    all_chunks = []
    file_metas = []

    for f in files:
        filename = f.filename or "unknown"
        file_bytes = f.read()

        save_path = session_dir / filename
        save_path.write_bytes(file_bytes)

        try:
            file_meta, chunks = ingest_file(file_bytes, filename)
            file_metas.append(file_meta.model_dump())
            all_chunks.extend(chunks)
        except Exception as e:
            file_metas.append({
                'filename': filename,
                'status': 'error',
                'error': str(e)[:200],
            })

    collection_name = ""
    embedding_warning = ""
    if all_chunks:
        try:
            collection_name = embed_and_store(all_chunks, session_id)
        except Exception as e:
            embedding_warning = f'Embedding skipped (Qdrant unavailable): {str(e)[:200]}'

    sessions[session_id] = {
        'session_id': session_id,
        'uploaded_files': file_metas,
        'chunks': [c.model_dump() for c in all_chunks],
        'vector_collection_id': collection_name,
        'pipeline_status': 'pending',
        'progress_log': [f"Uploaded {len(files)} file(s), {len(all_chunks)} chunks parsed"],
        'errors': [],
    }

    extracted_fields = {}
    if all_chunks and client:
        extracted_fields = _extract_travel_details(all_chunks)

    result = {
        'session_id': session_id,
        'files': file_metas,
        'total_chunks': len(all_chunks),
        'vector_collection': collection_name,
        'extracted': extracted_fields,
    }
    if embedding_warning:
        result['warning'] = embedding_warning

    return jsonify(result)


# ─── Start Pipeline ──────────────────────────────────────────────────────────

@app.post('/api/session/<session_id>/request')
@require_json
def start_pipeline(session_id: str):
    """Submit a travel request and trigger the full agent pipeline."""
    body = request.get_json()

    if session_id not in sessions:
        sessions[session_id] = {
            'session_id': session_id,
            'uploaded_files': [],
            'chunks': [],
            'vector_collection_id': '',
            'pipeline_status': 'pending',
            'progress_log': [],
            'errors': [],
        }

    session = sessions[session_id]

    user_request = {
        'destination': body.get('destination', ''),
        'travel_dates_start': body.get('travel_dates_start'),
        'travel_dates_end': body.get('travel_dates_end'),
        'num_days': int(body.get('num_days', 3)),
        'num_travelers': int(body.get('num_travelers', 2)),
        'budget_tier': body.get('budget_tier', 'mid_range'),
        'interests': body.get('interests', ['culture', 'food', 'nature']),
        'transport_preference': body.get('transport_preference', 'public_transit'),
        'language': body.get('language', 'en'),
        'accommodation_location': body.get('accommodation_location'),
        'special_requirements': body.get('special_requirements', ''),
    }

    session['user_request'] = user_request
    session['pipeline_status'] = 'running'
    session['progress_log'].append(f"Pipeline request received: {user_request['destination']}")

    def run_pipeline():
        try:
            from agents.graph import run_full_pipeline
            result = run_full_pipeline(session)
            sessions[session_id] = result
        except Exception as e:
            session['pipeline_status'] = 'failed'
            session['errors'].append({
                'agent_name': 'pipeline',
                'error_message': str(e)[:500],
            })
            session['progress_log'].append(f"Pipeline FAILED: {str(e)[:300]}")

    thread = threading.Thread(target=run_pipeline, daemon=True)
    thread.start()

    return jsonify({
        'session_id': session_id,
        'status': 'running',
        'message': f'Pipeline started for {user_request["destination"]}',
    })


# ─── Pipeline Status ─────────────────────────────────────────────────────────

@app.get('/api/session/<session_id>/status')
def pipeline_status(session_id: str):
    session = sessions.get(session_id)
    if not session:
        return jsonify({'error': 'Session not found'}), 404

    return jsonify({
        'session_id': session_id,
        'pipeline_status': session.get('pipeline_status', 'unknown'),
        'current_agent': session.get('current_agent', ''),
        'progress_log': session.get('progress_log', []),
        'errors': session.get('errors', []),
    })


# ─── Get Itinerary ───────────────────────────────────────────────────────────

@app.get('/api/session/<session_id>/itinerary')
def get_itinerary(session_id: str):
    session = sessions.get(session_id)
    if not session:
        return jsonify({'error': 'Session not found'}), 404

    travel_plan = session.get('travel_plan')
    if not travel_plan:
        return jsonify({'error': 'Itinerary not ready yet', 'status': session.get('pipeline_status')}), 202

    return jsonify({
        'session_id': session_id,
        'travel_plan': travel_plan,
        'export_urls': session.get('export_urls', {}),
    })


# ─── Export HTML ──────────────────────────────────────────────────────────────

@app.get('/api/session/<session_id>/export/html')
def export_html(session_id: str):
    filepath = EXPORT_DIR / f"itinerary_{session_id}.html"
    if not filepath.exists():
        session = sessions.get(session_id)
        if session and session.get('travel_plan'):
            from agents.export_module import render_html
            render_html(session['travel_plan'], session_id)

    if filepath.exists():
        return send_file(str(filepath), mimetype='text/html', as_attachment=True,
                         download_name=f'itinerary_{session_id}.html')
    return jsonify({'error': 'HTML export not available'}), 404


# ─── Export PDF ───────────────────────────────────────────────────────────────

@app.get('/api/session/<session_id>/export/pdf')
def export_pdf(session_id: str):
    filepath = EXPORT_DIR / f"itinerary_{session_id}.pdf"
    if not filepath.exists():
        session = sessions.get(session_id)
        if session and session.get('travel_plan'):
            from agents.export_module import render_pdf
            try:
                render_pdf(session['travel_plan'], session_id)
            except Exception:
                pass

    if filepath.exists():
        return send_file(str(filepath), mimetype='application/pdf', as_attachment=True,
                         download_name=f'itinerary_{session_id}.pdf')
    return jsonify({'error': 'PDF export not available'}), 404


# ─── List Sessions ────────────────────────────────────────────────────────────

@app.get('/api/sessions')
def list_sessions():
    return jsonify({
        'sessions': [
            {
                'session_id': sid,
                'status': s.get('pipeline_status', 'unknown'),
                'destination': (s.get('user_request') or {}).get('destination', ''),
                'current_agent': s.get('current_agent', ''),
            }
            for sid, s in sessions.items()
        ]
    })


# ─── Entry point ──────────────────────────────────────────────────────────────

if __name__ == '__main__':
    import sys
    sys.stdout.reconfigure(encoding='utf-8')

    port = int(os.environ.get('FLASK_PORT', 5000))
    debug = os.environ.get('FLASK_DEBUG', 'True').lower() in ('true', '1')
    print(f'[TripCommand] Backend starting on port {port}')
    print(f'  OpenAI:  {"YES" if client else "NO (set OPENAI_API_KEY)"}')
    print(f'  ORS:     {"YES" if ORS_API_KEY else "NO (set OPENROUTESERVICE_API_KEY)"}')
    print(f'  Uploads: {UPLOAD_DIR}')
    print(f'  Exports: {EXPORT_DIR}')
    app.run(host='0.0.0.0', port=port, debug=debug)

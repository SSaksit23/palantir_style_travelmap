"""
Agent 1 — Embedding Agent
Embeds text chunks via OpenAI and stores them in Qdrant.
"""

import os
from typing import Optional

from openai import OpenAI
from qdrant_client import QdrantClient
from qdrant_client.models import Distance, PointStruct, VectorParams

from .state import ChunkObject, TravelPlanningState

EMBEDDING_MODEL = "text-embedding-3-small"
EMBEDDING_DIM = 1536
BATCH_SIZE = 20

_openai: Optional[OpenAI] = None
_qdrant: Optional[QdrantClient] = None


def _get_openai() -> OpenAI:
    global _openai
    if _openai is None:
        _openai = OpenAI(api_key=os.environ.get("OPENAI_API_KEY", ""))
    return _openai


def _get_qdrant() -> QdrantClient:
    global _qdrant
    if _qdrant is None:
        url = os.environ.get("QDRANT_URL", "http://localhost:6333")
        _qdrant = QdrantClient(url=url)
    return _qdrant


def _embed_batch(texts: list[str]) -> list[list[float]]:
    client = _get_openai()
    resp = client.embeddings.create(model=EMBEDDING_MODEL, input=texts)
    return [d.embedding for d in resp.data]


def ensure_collection(collection_name: str) -> None:
    qdrant = _get_qdrant()
    existing = [c.name for c in qdrant.get_collections().collections]
    if collection_name not in existing:
        qdrant.create_collection(
            collection_name=collection_name,
            vectors_config=VectorParams(size=EMBEDDING_DIM, distance=Distance.COSINE),
        )


def embed_and_store(chunks: list[ChunkObject], session_id: str) -> str:
    """
    Embed all chunks and store in Qdrant.
    Returns the collection name.
    """
    collection_name = f"travel_docs_{session_id}"
    ensure_collection(collection_name)

    qdrant = _get_qdrant()
    points: list[PointStruct] = []

    for i in range(0, len(chunks), BATCH_SIZE):
        batch = chunks[i:i + BATCH_SIZE]
        texts = [c.text for c in batch]
        embeddings = _embed_batch(texts)

        for j, (chunk, vec) in enumerate(zip(batch, embeddings)):
            points.append(PointStruct(
                id=i + j,
                vector=vec,
                payload={
                    "chunk_id": chunk.chunk_id,
                    "text": chunk.text,
                    "source_file": chunk.source_file,
                    "language": chunk.language,
                    "page_number": chunk.page_number,
                    "chunk_index": chunk.chunk_index,
                    "session_id": session_id,
                },
            ))

    if points:
        for batch_start in range(0, len(points), 100):
            qdrant.upsert(
                collection_name=collection_name,
                points=points[batch_start:batch_start + 100],
            )

    return collection_name


def semantic_search(query: str, collection_name: str, top_k: int = 10) -> list[dict]:
    """Search the session's vector collection."""
    if not collection_name:
        return []

    try:
        qdrant = _get_qdrant()
        query_vec = _embed_batch([query])[0]
        results = qdrant.search(
            collection_name=collection_name,
            query_vector=query_vec,
            limit=top_k,
        )
        return [
            {"text": r.payload.get("text", ""), "score": r.score, "source": r.payload.get("source_file", "")}
            for r in results
        ]
    except Exception:
        return []


def run_embedding_agent(state: dict) -> dict:
    """LangGraph node: embed chunks into Qdrant."""
    chunks_data = state.get("chunks", [])
    session_id = state.get("session_id", "")

    chunks = [ChunkObject(**c) if isinstance(c, dict) else c for c in chunks_data]

    if not chunks:
        state["progress_log"] = state.get("progress_log", []) + ["Embedding Agent: no chunks to embed"]
        return state

    collection_name = embed_and_store(chunks, session_id)

    state["vector_collection_id"] = collection_name
    state["current_agent"] = "embedding"
    state["progress_log"] = state.get("progress_log", []) + [
        f"Embedding Agent: stored {len(chunks)} chunks in {collection_name}"
    ]
    return state

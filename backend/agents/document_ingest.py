"""
Agent 0 — Document Ingestion Service
Parses PDF/DOCX files, detects language, chunks text for embedding.
"""

import io
import os
from pathlib import Path

import fitz  # PyMuPDF
import tiktoken
from docx import Document as DocxDocument
from langdetect import detect

from .state import ChunkObject, UploadedFile

CHUNK_TARGET_TOKENS = 500
CHUNK_OVERLAP_TOKENS = 50
ENCODING = tiktoken.encoding_for_model("gpt-4o")


def count_tokens(text: str) -> int:
    return len(ENCODING.encode(text))


def detect_language(text: str) -> str:
    try:
        sample = text[:3000]
        return detect(sample)
    except Exception:
        return "en"


def extract_pdf(file_bytes: bytes) -> list[tuple[int, str]]:
    """Return list of (page_number, text) tuples from a PDF."""
    pages = []
    with fitz.open(stream=file_bytes, filetype="pdf") as doc:
        for i, page in enumerate(doc):
            text = page.get_text("text")
            if text.strip():
                pages.append((i + 1, text))
    return pages


def extract_docx(file_bytes: bytes) -> list[tuple[int, str]]:
    """Return list of (page_number_estimate, text) tuples from a DOCX."""
    doc = DocxDocument(io.BytesIO(file_bytes))
    full_text = "\n".join(p.text for p in doc.paragraphs if p.text.strip())
    paragraphs = [p for p in full_text.split("\n\n") if p.strip()]
    return [(i + 1, p) for i, p in enumerate(paragraphs)]


def chunk_text(pages: list[tuple[int, str]], source_file: str, language: str) -> list[ChunkObject]:
    """Split page text into overlapping token-sized chunks."""
    chunks: list[ChunkObject] = []
    buffer = ""
    buffer_page = 1
    chunk_idx = 0

    for page_num, text in pages:
        sentences = text.replace("\r\n", "\n").split("\n")
        for sentence in sentences:
            sentence = sentence.strip()
            if not sentence:
                continue

            candidate = (buffer + " " + sentence).strip() if buffer else sentence
            token_count = count_tokens(candidate)

            if token_count > CHUNK_TARGET_TOKENS and buffer:
                buf_tokens = count_tokens(buffer)
                chunks.append(ChunkObject(
                    text=buffer.strip(),
                    source_file=source_file,
                    language=language,
                    page_number=buffer_page,
                    chunk_index=chunk_idx,
                    token_count=buf_tokens,
                ))
                chunk_idx += 1

                overlap_text = _get_overlap(buffer)
                buffer = (overlap_text + " " + sentence).strip()
                buffer_page = page_num
            else:
                buffer = candidate
                if not chunks:
                    buffer_page = page_num

    if buffer.strip():
        chunks.append(ChunkObject(
            text=buffer.strip(),
            source_file=source_file,
            language=language,
            page_number=buffer_page,
            chunk_index=chunk_idx,
            token_count=count_tokens(buffer),
        ))

    return chunks


def _get_overlap(text: str) -> str:
    """Return the last ~CHUNK_OVERLAP_TOKENS tokens of text."""
    tokens = ENCODING.encode(text)
    if len(tokens) <= CHUNK_OVERLAP_TOKENS:
        return text
    overlap_tokens = tokens[-CHUNK_OVERLAP_TOKENS:]
    return ENCODING.decode(overlap_tokens)


def ingest_file(file_bytes: bytes, filename: str) -> tuple[UploadedFile, list[ChunkObject]]:
    """
    Full ingestion pipeline for one file.
    Returns (UploadedFile metadata, list of ChunkObjects).
    """
    ext = Path(filename).suffix.lower()

    if ext == ".pdf":
        pages = extract_pdf(file_bytes)
        file_type = "pdf"
    elif ext in (".docx", ".doc"):
        pages = extract_docx(file_bytes)
        file_type = "docx"
    else:
        raise ValueError(f"Unsupported file type: {ext}")

    full_text = " ".join(text for _, text in pages)
    language = detect_language(full_text)

    chunks = chunk_text(pages, filename, language)

    file_meta = UploadedFile(
        filename=filename,
        file_type=file_type,
        size_bytes=len(file_bytes),
        detected_language=language,
        chunk_count=len(chunks),
        status="done",
    )

    return file_meta, chunks

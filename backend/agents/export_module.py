"""
Export Module — Renders TravelPlanObject into HTML and PDF.
Uses Jinja2 for templating and WeasyPrint for PDF generation.
"""

import os
from pathlib import Path

from jinja2 import Environment, FileSystemLoader

TEMPLATE_DIR = Path(__file__).parent.parent / "templates"
EXPORT_DIR = Path(__file__).parent.parent / "exports"
EXPORT_DIR.mkdir(exist_ok=True)


def _get_jinja_env() -> Environment:
    return Environment(
        loader=FileSystemLoader(str(TEMPLATE_DIR)),
        autoescape=True,
    )


def render_html(travel_plan: dict, session_id: str) -> str:
    """Render the itinerary to an HTML file. Returns the file path."""
    env = _get_jinja_env()
    template = env.get_template("itinerary.html")

    html_content = template.render(
        plan=travel_plan,
        session_id=session_id,
    )

    filename = f"itinerary_{session_id}.html"
    filepath = EXPORT_DIR / filename
    filepath.write_text(html_content, encoding="utf-8")
    return str(filepath)


def render_pdf(travel_plan: dict, session_id: str) -> str:
    """Render the itinerary to a PDF file. Returns the file path."""
    html_path = render_html(travel_plan, session_id)

    pdf_filename = f"itinerary_{session_id}.pdf"
    pdf_path = EXPORT_DIR / pdf_filename

    try:
        from weasyprint import HTML
        HTML(filename=html_path).write_pdf(str(pdf_path))
    except ImportError:
        (EXPORT_DIR / pdf_filename).write_text(
            "WeasyPrint not installed. Install with: pip install weasyprint",
            encoding="utf-8",
        )
    except Exception as e:
        (EXPORT_DIR / pdf_filename).write_text(
            f"PDF generation failed: {e}",
            encoding="utf-8",
        )

    return str(pdf_path)


def run_export_module(state: dict) -> dict:
    """LangGraph node: generate HTML and PDF exports."""
    travel_plan = state.get("travel_plan", {})
    session_id = state.get("session_id", "unknown")

    state["progress_log"] = state.get("progress_log", []) + [
        "Export Module: generating HTML and PDF..."
    ]

    html_path = render_html(travel_plan, session_id)

    pdf_path = ""
    try:
        pdf_path = render_pdf(travel_plan, session_id)
    except Exception:
        pass

    state["export_urls"] = {
        "html_url": f"/api/session/{session_id}/export/html",
        "pdf_url": f"/api/session/{session_id}/export/pdf" if pdf_path else "",
    }
    state["pipeline_status"] = "completed"
    state["current_agent"] = "export"
    state["progress_log"] = state.get("progress_log", []) + [
        f"Export Module: files ready — HTML{'+ PDF' if pdf_path else ''}"
    ]
    return state

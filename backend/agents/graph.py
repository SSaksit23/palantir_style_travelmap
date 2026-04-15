"""
LangGraph execution graph — wires all agents into a sequential pipeline.
"""

from langgraph.graph import END, StateGraph

from .aggregator_agent import run_aggregator_agent
from .assignment_agent import run_assignment_agent
from .central_command import run_central_command
from .data_control import run_data_control
from .embedding_agent import run_embedding_agent
from .export_module import run_export_module
from .optimization_agent import run_optimization_agent
from .retriever_agent import run_retriever_agent


def _should_continue(state: dict) -> str:
    """Check if pipeline should continue or abort on failure."""
    if state.get("pipeline_status") == "failed":
        return "end"
    return "continue"


def build_pipeline_graph() -> StateGraph:
    """
    Build the full agent pipeline graph.

    Flow:
      embedding → central_command → data_control_1
        → retriever → data_control_2
        → assignment → data_control_3
        → optimization → data_control_4
        → aggregator → export → END
    """

    graph = StateGraph(dict)

    graph.add_node("embedding", run_embedding_agent)
    graph.add_node("central_command", run_central_command)
    graph.add_node("data_control_1", run_data_control)
    graph.add_node("retriever", run_retriever_agent)
    graph.add_node("data_control_2", run_data_control)
    graph.add_node("assignment", run_assignment_agent)
    graph.add_node("data_control_3", run_data_control)
    graph.add_node("optimization", run_optimization_agent)
    graph.add_node("data_control_4", run_data_control)
    graph.add_node("aggregator", run_aggregator_agent)
    graph.add_node("export", run_export_module)

    graph.set_entry_point("embedding")
    graph.add_edge("embedding", "central_command")
    graph.add_edge("central_command", "data_control_1")
    graph.add_edge("data_control_1", "retriever")
    graph.add_edge("retriever", "data_control_2")
    graph.add_edge("data_control_2", "assignment")
    graph.add_edge("assignment", "data_control_3")
    graph.add_edge("data_control_3", "optimization")
    graph.add_edge("optimization", "data_control_4")
    graph.add_edge("data_control_4", "aggregator")
    graph.add_edge("aggregator", "export")
    graph.add_edge("export", END)

    return graph


_compiled_graph = None


def get_pipeline():
    """Get or build the compiled pipeline."""
    global _compiled_graph
    if _compiled_graph is None:
        graph = build_pipeline_graph()
        _compiled_graph = graph.compile()
    return _compiled_graph


def run_full_pipeline(initial_state: dict) -> dict:
    """
    Execute the complete pipeline synchronously.
    Returns the final state with all agent outputs.
    """
    pipeline = get_pipeline()
    initial_state["pipeline_status"] = "running"
    initial_state.setdefault("progress_log", []).append("Pipeline started")

    try:
        final_state = pipeline.invoke(initial_state)
        if final_state.get("pipeline_status") != "failed":
            final_state["pipeline_status"] = "completed"
        return final_state
    except Exception as e:
        initial_state["pipeline_status"] = "failed"
        initial_state["errors"] = initial_state.get("errors", []) + [
            {"agent_name": "pipeline", "error_message": str(e), "recoverable": False}
        ]
        initial_state["progress_log"] = initial_state.get("progress_log", []) + [
            f"Pipeline FAILED: {str(e)[:300]}"
        ]
        return initial_state

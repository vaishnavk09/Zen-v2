import logging
from typing import Dict, Any, List, Optional, TypedDict
from langchain_core.documents import Document
from langchain_core.messages import HumanMessage, AIMessage, SystemMessage
from langgraph.graph import StateGraph, END

try:
    from ai_service.config import settings
    from ai_service.knowledge_base import (
        CRISIS_KEYWORDS,
        CRISIS_RESPONSE_PAYLOAD,
        FEW_SHOT_EXAMPLES,
        STRUCTURED_SYSTEM_PROMPT,
    )
    from ai_service.vector_store import retrieve_documents
    from ai_service.guardrails import evaluate_input_guardrails, evaluate_output_guardrails
    from ai_service.memory_store import get_conversation_history, save_message
except ModuleNotFoundError:
    from config import settings
    from knowledge_base import (
        CRISIS_KEYWORDS,
        CRISIS_RESPONSE_PAYLOAD,
        FEW_SHOT_EXAMPLES,
        STRUCTURED_SYSTEM_PROMPT,
    )
    from vector_store import retrieve_documents
    from guardrails import evaluate_input_guardrails, evaluate_output_guardrails
    from memory_store import get_conversation_history, save_message

logger = logging.getLogger(__name__)

# ─── AGENT STATE SCHEMA ───────────────────────────────────────────────────────
class AgentState(TypedDict):
    message: str
    user_id: Optional[str]
    conversation_id: Optional[str]
    user_context: Optional[str]
    chat_history: List[Dict[str, str]]
    is_blocked: bool
    blocked_response: Optional[str]
    is_crisis: bool
    retrieved_docs: List[Document]
    context_text: str
    llm_response: str
    intent: str
    matched_pattern: str
    confidence: float
    final_answer: str

# ─── NODE FUNCTIONS ───────────────────────────────────────────────────────────

def input_guardrails_node(state: AgentState) -> Dict[str, Any]:
    """Node 1: Evaluates input against prompt injection, medical boundaries, & crisis terms."""
    result = evaluate_input_guardrails(state["message"])

    if result.is_blocked:
        logger.warning("🛡️ Input Guardrail Triggered: reason=%s, category=%s", result.reason, result.category)
        return {
            "is_blocked": True,
            "blocked_response": result.response,
            "is_crisis": (result.category == "crisis"),
            "intent": result.category or "guardrail",
            "matched_pattern": result.reason or "guardrail_blocked",
            "confidence": 100.0,
            "final_answer": result.response,
        }

    return {
        "is_blocked": False,
        "blocked_response": None,
        "is_crisis": False,
    }

def memory_manager_node(state: AgentState) -> Dict[str, Any]:
    """Node 2: Loads past conversation history from persistent SQLite memory store."""
    conv_id = state.get("conversation_id")
    existing_history = state.get("chat_history") or []

    # If memory store has history for this session, load it
    if conv_id:
        db_history = get_conversation_history(conv_id, max_messages=10)
        if db_history:
            return {"chat_history": db_history}

    return {"chat_history": existing_history}

def context_fusion_node(state: AgentState) -> Dict[str, Any]:
    """Node 3: Formats recent mood and journal entries into contextual string."""
    raw_context = state.get("user_context")
    if not raw_context or not raw_context.strip():
        formatted_context = "No recent mood or journal entries logged."
    else:
        formatted_context = raw_context.strip()
    return {"user_context": formatted_context}

def retrieval_node(state: AgentState) -> Dict[str, Any]:
    """Node 4: Semantic RAG retrieval over mental health knowledge base."""
    docs = retrieve_documents(state["message"], k=4)
    context_str = "\n\n".join([f"- {doc.page_content}" for doc in docs])
    return {
        "retrieved_docs": docs,
        "context_text": context_str,
    }

def reasoning_llm_node(state: AgentState) -> Dict[str, Any]:
    """Node 5: Generates empathetic response using LangChain Groq LLaMA 3.3 70B (or fallback)."""
    user_msg = state["message"]
    user_ctx = state.get("user_context", "No context.")
    kb_ctx = state.get("context_text", "No KB context.")

    system_prompt = STRUCTURED_SYSTEM_PROMPT.format(
        user_context=user_ctx,
        few_shot_examples=FEW_SHOT_EXAMPLES,
        context=kb_ctx,
    )

    llm_answer = None

    if settings.groq_api_key:
        try:
            from langchain_groq import ChatGroq
            llm = ChatGroq(
                api_key=settings.groq_api_key,
                model=settings.llm_model,
                temperature=settings.temperature,
                max_tokens=settings.max_tokens,
            )

            messages = [SystemMessage(content=system_prompt)]

            # Include conversation memory history
            for h in state.get("chat_history", []):
                role = h.get("role") or ("human" if h.get("isUser") else "ai")
                content = h.get("content") or h.get("message") or ""
                if role in ("human", "user"):
                    messages.append(HumanMessage(content=content))
                else:
                    messages.append(AIMessage(content=content))

            messages.append(HumanMessage(content=user_msg))

            res = llm.invoke(messages)
            llm_answer = res.content
        except Exception as e:
            logger.error("Groq LLM invocation error: %s. Using fallback.", str(e))

    if not llm_answer:
        llm_answer = (
            f"I hear you, and I want to support you through this. "
            f"When dealing with these feelings, grounding techniques and box breathing (inhale 4, hold 4, exhale 4, hold 4) "
            f"can help restore calm. Based on our knowledge base:\n\n{kb_ctx[:300]}...\n\n"
            f"How are you feeling right now? Would you like to try a guided exercise?"
        )

    return {"llm_response": llm_answer}

def output_guardrails_node(state: AgentState) -> Dict[str, Any]:
    """Node 6: Evaluates output against medical boundaries & appends guided exercise links."""
    msg_lower = state["message"].lower()
    raw_answer = state.get("llm_response", "")

    # Intent classification
    intent = "general"
    matched_pattern = "general_support"
    confidence = 85.0

    if any(w in msg_lower for w in ["anxious", "anxiety", "panic", "worried", "nervous"]):
        intent = "anxiety"
        matched_pattern = "anxiety_keywords"
        confidence = 95.0
    elif any(w in msg_lower for w in ["sad", "depressed", "depression", "hopeless", "empty", "down"]):
        intent = "depression"
        matched_pattern = "depression_keywords"
        confidence = 95.0
    elif any(w in msg_lower for w in ["stress", "stressed", "overwhelmed", "burnout", "work"]):
        intent = "stress"
        matched_pattern = "stress_keywords"
        confidence = 90.0
    elif any(w in msg_lower for w in ["sleep", "insomnia", "awake", "bedtime"]):
        intent = "sleep"
        matched_pattern = "sleep_keywords"
        confidence = 90.0
    elif any(w in msg_lower for w in ["hi", "hello", "hey", "greetings"]):
        intent = "greeting"
        matched_pattern = "greeting_keywords"
        confidence = 100.0

    # Evaluate output guardrails
    final_output = evaluate_output_guardrails(raw_answer, intent)

    # Save to persistent conversation memory
    conv_id = state.get("conversation_id")
    if conv_id:
        save_message(conv_id, "user", state["message"], state.get("user_id"))
        save_message(conv_id, "assistant", final_output, state.get("user_id"))

    return {
        "intent": intent,
        "matched_pattern": matched_pattern,
        "confidence": confidence,
        "final_answer": final_output,
    }

# ─── ROUTING LOGIC ────────────────────────────────────────────────────────────

def route_after_input_guardrail(state: AgentState) -> str:
    """Branch based on input guardrail results."""
    if state.get("is_blocked"):
        return END
    return "memory_manager"

# ─── COMPILE LANGGRAPH WORKFLOW ───────────────────────────────────────────────

def build_zen_agent():
    workflow = StateGraph(AgentState)

    # Add Nodes
    workflow.add_node("input_guardrails", input_guardrails_node)
    workflow.add_node("memory_manager", memory_manager_node)
    workflow.add_node("context_fusion", context_fusion_node)
    workflow.add_node("retrieval", retrieval_node)
    workflow.add_node("reasoning_llm", reasoning_llm_node)
    workflow.add_node("output_guardrails", output_guardrails_node)

    # Set Entry Point
    workflow.set_entry_point("input_guardrails")

    # Conditional Branching after Input Guardrails
    workflow.add_conditional_edges(
        "input_guardrails",
        route_after_input_guardrail,
        {
            END: END,
            "memory_manager": "memory_manager",
        }
    )

    # Sequential Pipeline Flow
    workflow.add_edge("memory_manager", "context_fusion")
    workflow.add_edge("context_fusion", "retrieval")
    workflow.add_edge("retrieval", "reasoning_llm")
    workflow.add_edge("reasoning_llm", "output_guardrails")
    workflow.add_edge("output_guardrails", END)

    app = workflow.compile()
    return app

# Singleton Agent Instance
zen_agent = build_zen_agent()

def run_zen_agent(
    message: str,
    user_id: Optional[str] = None,
    conversation_id: Optional[str] = None,
    user_context: Optional[str] = None,
    chat_history: Optional[List[Dict[str, str]]] = None,
) -> AgentState:
    initial_state: AgentState = {
        "message": message,
        "user_id": user_id,
        "conversation_id": conversation_id,
        "user_context": user_context,
        "chat_history": chat_history or [],
        "is_blocked": False,
        "blocked_response": None,
        "is_crisis": False,
        "retrieved_docs": [],
        "context_text": "",
        "llm_response": "",
        "intent": "general",
        "matched_pattern": "default",
        "confidence": 0.0,
        "final_answer": "",
    }

    output_state = zen_agent.invoke(initial_state)
    return output_state

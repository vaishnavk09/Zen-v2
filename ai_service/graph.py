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
        SYSTEM_PROMPT_TEMPLATE,
    )
    from ai_service.vector_store import retrieve_documents
except ModuleNotFoundError:
    from config import settings
    from knowledge_base import (
        CRISIS_KEYWORDS,
        CRISIS_RESPONSE_PAYLOAD,
        FEW_SHOT_EXAMPLES,
        SYSTEM_PROMPT_TEMPLATE,
    )
    from vector_store import retrieve_documents


logger = logging.getLogger(__name__)

# ─── AGENT STATE SCHEMA ───────────────────────────────────────────────────────
class AgentState(TypedDict):
    message: str
    user_id: Optional[str]
    conversation_id: Optional[str]
    user_context: Optional[str]
    chat_history: List[Dict[str, str]]
    is_crisis: bool
    crisis_response: Optional[str]
    retrieved_docs: List[Document]
    context_text: str
    llm_response: str
    intent: str
    matched_pattern: str
    confidence: float
    final_answer: str

# ─── NODE FUNCTIONS ───────────────────────────────────────────────────────────

def crisis_detector_node(state: AgentState) -> Dict[str, Any]:
    """Node 1: Check user message against high-risk self-harm and crisis keywords."""
    msg_lower = state["message"].lower()
    is_crisis = any(keyword in msg_lower for keyword in CRISIS_KEYWORDS)
    
    if is_crisis:
        logger.warning("🚨 Crisis keyword detected in message: %s", state["message"][:30])
        return {
            "is_crisis": True,
            "crisis_response": CRISIS_RESPONSE_PAYLOAD,
            "intent": "crisis",
            "matched_pattern": "crisis_interceptor",
            "confidence": 100.0,
            "final_answer": CRISIS_RESPONSE_PAYLOAD,
        }
    return {
        "is_crisis": False,
        "crisis_response": None,
    }

def crisis_response_node(state: AgentState) -> Dict[str, Any]:
    """Short-circuit node for crisis handling."""
    return {"final_answer": state.get("crisis_response") or CRISIS_RESPONSE_PAYLOAD}

def context_fusion_node(state: AgentState) -> Dict[str, Any]:
    """Node 2: Formats recent mood and journal entries into contextual string."""
    raw_context = state.get("user_context")
    if not raw_context or not raw_context.strip():
        formatted_context = "No previous mood or journal entries logged."
    else:
        formatted_context = raw_context.strip()
    return {"user_context": formatted_context}

def retrieval_node(state: AgentState) -> Dict[str, Any]:
    """Node 3: Semantic retrieval over mental health knowledge base."""
    docs = retrieve_documents(state["message"], k=4)
    context_str = "\n\n".join([f"- {doc.page_content}" for doc in docs])
    return {
        "retrieved_docs": docs,
        "context_text": context_str,
    }

def reasoning_llm_node(state: AgentState) -> Dict[str, Any]:
    """Node 4: Generates response using LangChain ChatGroq (or fallback)."""
    user_msg = state["message"]
    user_ctx = state.get("user_context", "No context.")
    kb_ctx = state.get("context_text", "No KB context.")

    system_prompt = SYSTEM_PROMPT_TEMPLATE.format(
        user_context=user_ctx,
        few_shot_examples=FEW_SHOT_EXAMPLES,
        context=kb_ctx,
    )

    llm_answer = None

    # 1. Try Groq LLM if API Key is available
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
            
            # Append chat history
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

    # 2. Fallback response generator if Groq is unavailable or failed
    if not llm_answer:
        llm_answer = (
            f"I hear you, and I want to support you through this. "
            f"When dealing with these feelings, grounding techniques and box breathing (inhale 4, hold 4, exhale 4, hold 4) "
            f"can help restore calm. Based on our knowledge base:\n\n{kb_ctx[:300]}...\n\n"
            f"How are you feeling right now? Would you like to try a guided exercise?"
        )

    return {"llm_response": llm_answer}

def intent_recommendation_node(state: AgentState) -> Dict[str, Any]:
    """Node 5: Classifies intent and attaches guided exercise recommendation links."""
    msg_lower = state["message"].lower()
    bot_response = state.get("llm_response", "")

    # Intent classification
    intent = "general"
    matched_pattern = "general_support"
    confidence = 80.0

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

    # Attach breathing exercises link if relevant
    breathing_intents = ["anxiety", "panic", "stress", "overwhelmed"]
    if intent in breathing_intents and "guided breathing" not in bot_response.lower():
        bot_response += "\n\nI notice you might be experiencing tension or anxiety. Would you like to try one of our guided breathing exercises? [Click here to access guided breathing exercises](/breathing-exercises)"

    return {
        "intent": intent,
        "matched_pattern": matched_pattern,
        "confidence": confidence,
        "final_answer": bot_response,
    }

# ─── ROUTING LOGIC ────────────────────────────────────────────────────────────

def route_after_crisis(state: AgentState) -> str:
    """Branch based on whether crisis was detected."""
    if state.get("is_crisis"):
        return "crisis_response_node"
    return "context_fusion_node"

# ─── COMPILE LANGGRAPH WORKFLOW ───────────────────────────────────────────────

def build_zen_agent():
    workflow = StateGraph(AgentState)

    # Add Nodes
    workflow.add_node("crisis_detector", crisis_detector_node)
    workflow.add_node("crisis_response_node", crisis_response_node)
    workflow.add_node("context_fusion", context_fusion_node)
    workflow.add_node("retrieval", retrieval_node)
    workflow.add_node("reasoning_llm", reasoning_llm_node)
    workflow.add_node("intent_recommendation", intent_recommendation_node)

    # Entry point
    workflow.set_entry_point("crisis_detector")

    # Conditional Branching after Crisis Detector
    workflow.add_conditional_edges(
        "crisis_detector",
        route_after_crisis,
        {
            "crisis_response_node": "crisis_response_node",
            "context_fusion_node": "context_fusion",
        }
    )

    # Sequential Flow
    workflow.add_edge("crisis_response_node", END)
    workflow.add_edge("context_fusion", "retrieval")
    workflow.add_edge("retrieval", "reasoning_llm")
    workflow.add_edge("reasoning_llm", "intent_recommendation")
    workflow.add_edge("intent_recommendation", END)

    app = workflow.compile()
    return app

# Graph Singleton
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
        "is_crisis": False,
        "crisis_response": None,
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

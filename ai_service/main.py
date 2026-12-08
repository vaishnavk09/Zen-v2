import asyncio
import json
import logging
from typing import List, Optional, Dict, Any
from fastapi import FastAPI, HTTPException, status, Header, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sse_starlette.sse import EventSourceResponse

try:
    from ai_service.config import settings
    from ai_service.graph import run_zen_agent, AgentState
    from ai_service.vector_store import get_vector_retriever
    from ai_service.memory_store import get_conversation_history, clear_conversation_history
except ModuleNotFoundError:
    from config import settings
    from graph import run_zen_agent, AgentState
    from vector_store import get_vector_retriever
    from memory_store import get_conversation_history, clear_conversation_history

# Setup Logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s"
)
logger = logging.getLogger("zen_ai_service")

app = FastAPI(
    title="Zen AI Microservice",
    description="FastAPI + LangGraph + LangChain RAG microservice with Guardrails and Memory for Zen Wellness platform",
    version="2.1.0",
)

# CORS Setup — restrict to the Node API / client origins (not "*").
_allowed_origins = [o.strip() for o in settings.allowed_origins.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ─── INTERNAL AUTH GUARD ───────────────────────────────────────────────────────
def require_internal_secret(x_internal_secret: Optional[str] = Header(None)):
    """
    Guard that ensures requests carry the shared internal secret. This service
    handles sensitive conversation data and must never be internet-facing or
    callable by arbitrary clients. When `internal_api_secret` is unset (local
    dev) the check is skipped so the service still runs standalone.
    """
    expected = settings.internal_api_secret
    if not expected:
        return  # dev mode: no secret configured
    if x_internal_secret != expected:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unauthorized: invalid or missing internal service secret.",
        )

# ─── PYDANTIC SCHEMAS ─────────────────────────────────────────────────────────

class ChatRequest(BaseModel):
    message: str = Field(..., description="User's input message", min_length=1, max_length=2000)
    conversation_id: Optional[str] = Field(None, description="Optional conversation UUID")
    user_id: Optional[str] = Field(None, description="Authenticated User ID")
    user_context: Optional[str] = Field(None, description="Recent user mood logs or journal context")
    chat_history: Optional[List[Dict[str, Any]]] = Field(default=[], description="Chat history items")

class ChatResponse(BaseModel):
    success: bool = True
    response: str
    intent: str
    confidence: float
    matched_pattern: str
    is_crisis: bool
    is_blocked: bool = False
    conversation_id: Optional[str] = None

class IngestRequest(BaseModel):
    text: str
    topic: Optional[str] = "custom"
    subtopic: Optional[str] = "user_ingested"

# ─── LIFECYCLE EVENTS ─────────────────────────────────────────────────────────

@app.on_event("startup")
async def startup_event():
    logger.info("🚀 Starting Zen AI Microservice with Guardrails and Memory...")
    try:
        get_vector_retriever(k=4)
        logger.info("✅ Vector store retriever pre-warmed successfully.")
    except Exception as e:
        logger.warning("Vector store pre-warm notice: %s", str(e))

# ─── ENDPOINTS ────────────────────────────────────────────────────────────────

@app.get("/health")
def health_check():
    """Health & Readiness Check."""
    return {
        "status": "healthy",
        "service": settings.app_name,
        "environment": settings.environment,
        "llm_model": settings.llm_model,
        "embedding_model": settings.embedding_model_name,
        "guardrails": True,
        "memory_store": True,
    }

@app.get("/conversations/{conversation_id}", dependencies=[Depends(require_internal_secret)])
def get_conversation(conversation_id: str):
    """Fetch persistent conversation history per conversation ID."""
    history = get_conversation_history(conversation_id, max_messages=20)
    return {"success": True, "conversation_id": conversation_id, "data": history}

@app.delete("/conversations/{conversation_id}", dependencies=[Depends(require_internal_secret)])
def delete_conversation(conversation_id: str):
    """Clear conversation history for a given session."""
    clear_conversation_history(conversation_id)
    return {"success": True, "message": f"Cleared memory for conversation {conversation_id}"}


@app.post("/initialize", dependencies=[Depends(require_internal_secret)])
def initialize_llm():
    """Initialize & pre-warm AI models and vector store."""
    try:
        get_vector_retriever(k=4)
        return {"success": True, "message": "LLM Reasoning and RAG vector store successfully initialized."}
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Initialization failed: {str(e)}"
        )

@app.post("/chat", response_model=ChatResponse, dependencies=[Depends(require_internal_secret)])
def chat_endpoint(request: ChatRequest):
    """
    Standard synchronous chat endpoint.
    Runs user input through the LangGraph State Graph.
    """
    try:
        logger.info("Received /chat request for user_id=%s, conv_id=%s", request.user_id, request.conversation_id)
        
        result: AgentState = run_zen_agent(
            message=request.message,
            user_id=request.user_id,
            conversation_id=request.conversation_id,
            user_context=request.user_context,
            chat_history=request.chat_history,
        )

        return ChatResponse(
            success=True,
            response=result["final_answer"],
            intent=result.get("intent", "general"),
            confidence=result.get("confidence", 80.0),
            matched_pattern=result.get("matched_pattern", "langgraph_pipeline"),
            is_crisis=result.get("is_crisis", False),
            conversation_id=request.conversation_id,
        )
    except Exception as e:
        logger.error("Error in /chat endpoint: %s", str(e), exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error processing chat message: {str(e)}"
        )

@app.post("/chat/stream", dependencies=[Depends(require_internal_secret)])
async def chat_stream_endpoint(request: ChatRequest):
    """
    Server-Sent Events (SSE) streaming chat endpoint.
    Streams AI response token-by-token.
    """
    async def sse_generator():
        try:
            # 1. Run the LangGraph state graph
            result: AgentState = run_zen_agent(
                message=request.message,
                user_id=request.user_id,
                conversation_id=request.conversation_id,
                user_context=request.user_context,
                chat_history=request.chat_history,
            )

            full_text = result["final_answer"]

            # 2. If crisis, stream entire payload immediately
            if result.get("is_crisis"):
                yield {"data": json.dumps({"token": full_text})}
                yield {"data": json.dumps({
                    "done": True,
                    "data": {
                        "is_crisis": True,
                        "intent": "crisis",
                        "response": full_text
                    }
                })}
                return

            # 3. Simulate chunked token streaming for realistic UI experience
            words = full_text.split(" ")
            accumulated = ""
            for i, word in enumerate(words):
                token = word if i == 0 else " " + word
                accumulated += token
                yield {"data": json.dumps({"token": token})}
                await asyncio.sleep(0.015) # Smooth streaming delay

            # 4. Stream completion payload
            yield {"data": json.dumps({
                "done": True,
                "data": {
                    "userMessage": {"message": request.message, "isUser": True},
                    "botMessage": {"message": accumulated, "isUser": False},
                    "intent": result.get("intent", "general"),
                    "is_crisis": False
                }
            })}

        except Exception as e:
            logger.error("Error in /chat/stream SSE generator: %s", str(e))
            yield {"data": json.dumps({"error": f"Streaming interrupted: {str(e)}"})}

    return EventSourceResponse(sse_generator())

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("ai_service.main:app", host=settings.host, port=settings.port, reload=True)

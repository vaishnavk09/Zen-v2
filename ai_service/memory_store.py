"""
In-memory conversation store (process lifetime only).

The persistent source of truth for chat history is MongoDB, owned by the Node
API, where messages are encrypted at rest. This AI microservice deliberately
does NOT persist transcripts to disk: keeping plaintext mental-health
conversations on the inference box is an unnecessary liability. Any history the
LLM needs for context is passed in on each request as `chat_history`.

This module keeps a short, bounded, in-RAM buffer so a single running process
can maintain continuity if a `conversation_id` is supplied. It is cleared on
restart and never written to disk.
"""
import logging
from collections import defaultdict, deque
from typing import List, Dict, Optional

logger = logging.getLogger(__name__)

# conversation_id -> bounded deque of {"role", "content"}
_MAX_BUFFER = 50
_store: "defaultdict[str, deque]" = defaultdict(lambda: deque(maxlen=_MAX_BUFFER))


def save_message(conversation_id: str, role: str, content: str, user_id: Optional[str] = None):
    """Append a message to the in-memory buffer for this conversation."""
    if not conversation_id or not content:
        return
    _store[conversation_id].append({"role": role, "content": content})


def get_conversation_history(conversation_id: str, max_messages: int = 10) -> List[Dict[str, str]]:
    """Return the most recent `max_messages` turns from the in-memory buffer."""
    if not conversation_id or conversation_id not in _store:
        return []
    history = list(_store[conversation_id])
    return history[-max_messages:] if len(history) > max_messages else history


def clear_conversation_history(conversation_id: str):
    """Drop the in-memory buffer for a conversation."""
    if conversation_id and conversation_id in _store:
        del _store[conversation_id]
        logger.info("Cleared in-memory history for conversation_id=%s", conversation_id)

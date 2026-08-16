import os
import json
import sqlite3
import logging
from typing import List, Dict, Any, Optional

logger = logging.getLogger(__name__)

DB_FILE = os.path.join(os.path.dirname(__file__), "conversations.db")

def init_db():
    """Initialize SQLite database for conversation history storage."""
    conn = sqlite3.connect(DB_FILE)
    cursor = conn.cursor()
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS conversation_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            conversation_id TEXT NOT NULL,
            user_id TEXT,
            role TEXT NOT NULL,
            content TEXT NOT NULL,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    """)
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_conv_id ON conversation_history(conversation_id)")
    conn.commit()
    conn.close()

# Initialize DB on module load
try:
    init_db()
except Exception as e:
    logger.error("Error initializing conversation DB: %s", str(e))


def save_message(conversation_id: str, role: str, content: str, user_id: Optional[str] = None):
    """Save a single message to persistent SQLite memory."""
    if not conversation_id or not content:
        return
    try:
        conn = sqlite3.connect(DB_FILE)
        cursor = conn.cursor()
        cursor.execute(
            "INSERT INTO conversation_history (conversation_id, user_id, role, content) VALUES (?, ?, ?, ?)",
            (conversation_id, user_id, role, content)
        )
        conn.commit()
        conn.close()
    except Exception as e:
        logger.error("Failed to save message to SQLite: %s", str(e))


def get_conversation_history(conversation_id: str, max_messages: int = 10) -> List[Dict[str, str]]:
    """
    Retrieve past conversation history for a given conversation_id.
    Trims/windows to the last max_messages turns to maintain token budget.
    """
    if not conversation_id:
        return []
    try:
        conn = sqlite3.connect(DB_FILE)
        cursor = conn.cursor()
        cursor.execute(
            """
            SELECT role, content FROM conversation_history 
            WHERE conversation_id = ? 
            ORDER BY id ASC
            """,
            (conversation_id,)
        )
        rows = cursor.fetchall()
        conn.close()

        history = [{"role": row[0], "content": row[1]} for row in rows]
        # Return recent window if history is long
        if len(history) > max_messages:
            return history[-max_messages:]
        return history
    except Exception as e:
        logger.error("Failed to retrieve conversation history from SQLite: %s", str(e))
        return []


def clear_conversation_history(conversation_id: str):
    """Clear past conversation history for a session."""
    if not conversation_id:
        return
    try:
        conn = sqlite3.connect(DB_FILE)
        cursor = conn.cursor()
        cursor.execute("DELETE FROM conversation_history WHERE conversation_id = ?", (conversation_id,))
        conn.commit()
        conn.close()
        logger.info("Cleared conversation history for conversation_id=%s", conversation_id)
    except Exception as e:
        logger.error("Failed to clear conversation history: %s", str(e))

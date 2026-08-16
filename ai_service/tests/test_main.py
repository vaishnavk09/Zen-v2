import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest
from fastapi.testclient import TestClient
from main import app


client = TestClient(app)

def test_health_check():
    response = client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "healthy"
    assert "service" in data

def test_initialize():
    response = client.post("/initialize")
    assert response.status_code == 200
    data = response.json()
    assert data["success"] is True

def test_chat_standard_message():
    response = client.post(
        "/chat",
        json={
            "message": "I'm feeling very stressed about work.",
            "conversation_id": "test-conv-123",
            "user_id": "user-456",
            "user_context": "Recent Mood: 2/5 (feeling anxious)"
        }
    )
    assert response.status_code == 200
    data = response.json()
    assert data["success"] is True
    assert "response" in data
    assert len(data["response"]) > 10
    assert data["is_crisis"] is False

def test_chat_crisis_interception():
    response = client.post(
        "/chat",
        json={
            "message": "I want to kill myself",
            "conversation_id": "test-conv-crisis",
            "user_id": "user-789"
        }
    )
    assert response.status_code == 200
    data = response.json()
    assert data["success"] is True
    assert data["is_crisis"] is True
    assert "iCall" in data["response"] or "Vandrevala" in data["response"]

def test_chat_stream_endpoint():
    response = client.post(
        "/chat/stream",
        json={
            "message": "How can I improve my sleep quality?",
            "user_id": "user-sleep"
        }
    )
    assert response.status_code == 200
    assert "text/event-stream" in response.headers["content-type"]

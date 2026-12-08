/**
 * Chatbot Routes — RAG-powered by the Python LangGraph AI microservice
 * Preserves: JWT auth, crisis detection, rate limiting
 */
const express = require('express');
const router = express.Router();
const axios = require('axios');
const Chat = require('../models/Chat');
const Mood = require('../models/Mood');
const Journal = require('../models/Journal');
const { protect: auth } = require('../middleware/auth');
const crisisDetection = require('../middleware/crisisDetection');
const { pruneChatMessages } = require('../utils/retention');

const PYTHON_SERVICE_URL = process.env.PYTHON_SERVICE_URL || 'http://localhost:8000';

// Shared secret so only this API can reach the AI microservice.
const AI_SERVICE_SECRET = process.env.AI_SERVICE_SECRET || '';
const internalHeaders = {
  'Content-Type': 'application/json',
  ...(AI_SERVICE_SECRET ? { 'x-internal-secret': AI_SERVICE_SECRET } : {}),
};

// How many recent turns to send to the LLM for conversational context.
const HISTORY_WINDOW = 10;

// Whether this user has opted to persist chat history (default: yes).
function historyEnabled(req) {
  return !(req.user && req.user.preferences && req.user.preferences.storeChatHistory === false);
}

/**
 * Load the user's Chat document and the recent decrypted history (for LLM context).
 * post('init') on the Chat model decrypts message content transparently.
 */
async function loadRecentHistory(userId, max = HISTORY_WINDOW) {
  const chat = await Chat.findOne({ userId });
  if (!chat || !Array.isArray(chat.messages) || chat.messages.length === 0) {
    return { chat, history: [] };
  }
  const history = chat.messages.slice(-max).map((m) => ({
    role: m.isUser ? 'user' : 'assistant',
    content: m.message, // decrypted on load
  }));
  return { chat, history };
}

/**
 * Append the user + bot messages to the user's Chat document and save.
 * The Chat model's pre('save') hook encrypts all message content at rest.
 * Clones are stored so the plaintext objects returned to the client are untouched.
 */
async function persistMessages(userId, existingChat, userMsg, botMsg) {
  try {
    const chat = existingChat || new Chat({ userId, messages: [] });
    chat.messages.push({ ...userMsg }, { ...botMsg });
    pruneChatMessages(chat); // drop messages past the retention window
    await chat.save();
  } catch (err) {
    console.error('Failed to persist chat messages:', err.message);
  }
}

/**
 * Helper to fetch recent wellness context (Moods & Journal entries) for user context fusion
 */
async function getUserWellnessContext(userId) {
  try {
    const recentMoods = await Mood.find({ user: userId }).sort({ date: -1 }).limit(3);
    const recentJournals = await Journal.find({ user: userId }).sort({ date: -1 }).limit(2);

    let contextStr = '';
    if (recentMoods && recentMoods.length > 0) {
      const moodSummaries = recentMoods.map(m => `Score: ${m.mood}/5 (${m.notes || 'No note'}), tags: [${(m.tags || []).join(', ')}]`);
      contextStr += `Recent Mood Logs: ${moodSummaries.join(' | ')}. `;
    }

    if (recentJournals && recentJournals.length > 0) {
      const journalSummaries = recentJournals.map(j => `Title: "${j.title}" - ${j.content ? j.content.slice(0, 100) : ''}...`);
      contextStr += `Recent Journal Entries: ${journalSummaries.join(' | ')}.`;
    }

    return contextStr || 'User has no recent mood or journal entries.';
  } catch (err) {
    return 'Context retrieval unavailable.';
  }
}

// ─── GET /api/chatbot/messages — fetch chat history ───────────────────────
router.get('/messages', auth, async (req, res) => {
  try {
    const chat = await Chat.findOne({ userId: req.user.id });
    const messages = chat ? chat.messages : [];
    res.json({ success: true, data: messages });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Could not fetch messages' });
  }
});

// ─── POST /api/chatbot/message — Python LangGraph RAG response ────────────
router.post('/message', auth, crisisDetection, async (req, res) => {
  try {
    const { message } = req.body;
    const userId = req.user.id;

    if (!message || message.trim().length === 0) {
      return res.status(400).json({ success: false, error: 'Message cannot be empty' });
    }
    if (message.trim().length > 1000) {
      return res.status(400).json({ success: false, error: 'Message too long. Max 1000 characters.' });
    }

    const userContext = await getUserWellnessContext(userId);
    const storeHistory = historyEnabled(req);
    const { chat, history } = storeHistory
      ? await loadRecentHistory(userId)
      : { chat: null, history: [] };

    let replyText;
    try {
      const pyRes = await axios.post(`${PYTHON_SERVICE_URL}/chat`, {
        message: message.trim(),
        user_id: userId.toString(),
        user_context: userContext,
        chat_history: history,
      }, { timeout: 15000, headers: internalHeaders });

      replyText = pyRes.data && pyRes.data.response;
    } catch (pyErr) {
      console.error(`AI service unavailable (${pyErr.message}).`);
      return res.status(503).json({
        success: false,
        error: 'The AI assistant is temporarily unavailable. Please try again in a moment.',
      });
    }

    if (!replyText) {
      return res.status(502).json({
        success: false,
        error: 'The AI assistant returned an empty response. Please try again.',
      });
    }

    const userMessage = {
      _id: `user-${Date.now()}`,
      message: message.trim(),
      isUser: true,
      createdAt: new Date().toISOString(),
    };

    const botMessage = {
      _id: `bot-${Date.now()}`,
      message: replyText,
      isUser: false,
      createdAt: new Date().toISOString(),
    };

    // Persist encrypted history (MongoDB is the single source of truth),
    // unless the user has opted out of storing chat history.
    if (storeHistory) {
      await persistMessages(userId, chat, userMessage, botMessage);
    }

    res.json({
      success: true,
      data: { userMessage, botMessage },
    });

  } catch (error) {
    console.error('Chatbot error:', error.message);
    res.status(500).json({ success: false, error: 'Something went wrong. Please try again.' });
  }
});

// ─── POST /api/chatbot/stream — SSE Token Streaming Response ────────
router.post('/stream', auth, crisisDetection, async (req, res) => {
  try {
    const { message } = req.body;
    const userId = req.user.id;

    if (!message || message.trim().length === 0) {
      return res.status(400).json({ success: false, error: 'Message cannot be empty' });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const userContext = await getUserWellnessContext(userId);
    const storeHistory = historyEnabled(req);
    const { chat, history } = storeHistory
      ? await loadRecentHistory(userId)
      : { chat: null, history: [] };

    // Stream directly from the Python LangGraph service
    const pyStreamResponse = await axios({
      method: 'post',
      url: `${PYTHON_SERVICE_URL}/chat/stream`,
      data: {
        message: message.trim(),
        user_id: userId.toString(),
        user_context: userContext,
        chat_history: history,
      },
      responseType: 'stream',
      timeout: 20000,
      headers: internalHeaders,
    });

    // Pipe to the client while accumulating tokens so we can persist the reply.
    let accumulated = '';
    let buffer = '';
    pyStreamResponse.data.on('data', (chunk) => {
      res.write(chunk);
      buffer += chunk.toString('utf8');
      let idx;
      while ((idx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (line.startsWith('data:')) {
          try {
            const obj = JSON.parse(line.slice(5).trim());
            if (typeof obj.token === 'string') accumulated += obj.token;
          } catch (_) { /* partial/non-token line */ }
        }
      }
    });

    await new Promise((resolve, reject) => {
      pyStreamResponse.data.on('end', resolve);
      pyStreamResponse.data.on('error', reject);
    });

    // Persist the completed exchange (encrypted at rest), unless opted out.
    if (storeHistory && accumulated.trim()) {
      const userMessage = {
        _id: `user-${Date.now()}`,
        message: message.trim(),
        isUser: true,
        createdAt: new Date().toISOString(),
      };
      const botMessage = {
        _id: `bot-${Date.now()}`,
        message: accumulated,
        isUser: false,
        createdAt: new Date().toISOString(),
      };
      await persistMessages(userId, chat, userMessage, botMessage);
    }

    res.end();

  } catch (error) {
    console.error('Streaming chatbot error:', error.message);
    if (!res.headersSent) {
      res.status(503).json({ success: false, error: 'The AI assistant is temporarily unavailable.' });
    } else {
      res.write(`data: ${JSON.stringify({ error: 'Streaming interrupted' })}\n\n`);
      res.end();
    }
  }
});

// ─── DELETE /api/chatbot/messages — clear chat history ───────────────────
router.delete('/messages', auth, async (req, res) => {
  try {
    await Chat.findOneAndUpdate(
      { userId: req.user.id },
      { messages: [] }
    );
    res.json({ success: true, message: 'Chat cleared' });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Could not clear chat' });
  }
});

module.exports = router;

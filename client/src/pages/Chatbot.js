import React, { useEffect, useRef, useState } from 'react';
import {
  Box,
  Typography,
  Paper,
  TextField,
  IconButton,
  Avatar,
  Chip,
  Card,
  Stack,
  Tooltip,
  Link
} from '@mui/material';
import {
  Send as SendIcon,
  DeleteOutline as DeleteIcon,
  Psychology as BotIcon
} from '@mui/icons-material';
import { motion, AnimatePresence } from 'framer-motion';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import { MessageCircleHeart } from 'lucide-react';

const suggestedQuestions = [
  'How can I manage anxiety?',
  'Tips for better sleep?',
  'How to calm down quickly?',
  'How can I improve focus?',
  'How to handle overthinking?',
  'What are healthy coping mechanisms?'
];

const getWelcomeMessage = (name) => ({
  _id: `welcome-${Date.now()}`,
  message: `Hi ${name || 'there'}, I am here to listen and help. What would you like to talk about today?`,
  isUser: false,
  createdAt: new Date().toISOString()
});

const Chatbot = () => {
  const { user } = useAuth();
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [typing, setTyping] = useState(false);
  const messagesContainerRef = useRef(null);

  useEffect(() => {
    let active = true;

    const fetchMessages = async () => {
      try {
        const token = localStorage.getItem('token');
        if (!token) {
          if (active) setMessages([getWelcomeMessage(user?.name)]);
          return;
        }

        const res = await axios.get('/api/chatbot/messages', {
          headers: { Authorization: `Bearer ${token}` }
        });

        if (!active) return;
        if (res.data.success && Array.isArray(res.data.data) && res.data.data.length > 0) {
          setMessages(res.data.data);
        } else {
          setMessages([getWelcomeMessage(user?.name)]);
        }
      } catch (error) {
        console.error('Error fetching chat messages:', error);
        if (active) setMessages([getWelcomeMessage(user?.name)]);
      }
    };

    fetchMessages();
    return () => { active = false; };
  }, [user?.name]);

  // Auto-scroll the message list ONLY (never the page) to the latest message.
  useEffect(() => {
    const el = messagesContainerRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, typing]);

  const renderMessageWithLinks = (message) => {
    return message.split('\n').map((line, lineIndex, lines) => {
      const linkRegex = /\[([^\]]+)\]\(([^)]+)\)/g;
      let lastIndex = 0;
      const elements = [];
      let match;

      while ((match = linkRegex.exec(line)) !== null) {
        if (match.index > lastIndex) {
          elements.push(line.substring(lastIndex, match.index));
        }
        elements.push(
          <Link key={`link-${lineIndex}-${match.index}`} href={match[2]} color="primary" sx={{ textDecoration: 'underline' }}>
            {match[1]}
          </Link>
        );
        lastIndex = match.index + match[0].length;
      }

      if (lastIndex < line.length) elements.push(line.substring(lastIndex));
      if (elements.length === 0) elements.push(line);

      return (
        <React.Fragment key={`line-${lineIndex}`}>
          {elements}
          {lineIndex < lines.length - 1 && <br />}
        </React.Fragment>
      );
    });
  };

  const sendMessage = async (e, explicitMessage) => {
    e?.preventDefault();
    const text = (explicitMessage ?? input).trim();
    if (!text || loading) return;

    if (!explicitMessage) setInput('');

    const userMsgId = `user-${Date.now()}`;
    const botMsgId = `bot-${Date.now()}`;

    const userMessageObj = {
      _id: userMsgId,
      message: text,
      isUser: true,
      createdAt: new Date().toISOString()
    };

    const placeholderBotObj = {
      _id: botMsgId,
      message: '',
      isUser: false,
      createdAt: new Date().toISOString()
    };

    setMessages((prev) => [...prev, userMessageObj, placeholderBotObj]);
    setTyping(true);
    setLoading(true);

    try {
      const token = localStorage.getItem('token');
      const response = await fetch('/api/chatbot/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ message: text })
      });

      // Check if server returned direct JSON (e.g., Crisis middleware or error)
      const contentType = response.headers.get('content-type');
      if (contentType && contentType.includes('application/json')) {
        const data = await response.json();
        if (data.success && data.data) {
          setMessages((prev) => [
            ...prev.filter((m) => m._id !== userMsgId && m._id !== botMsgId),
            data.data.userMessage,
            data.data.botMessage
          ]);
        } else {
          setMessages((prev) => [
            ...prev.filter((m) => m._id !== botMsgId),
            {
              _id: `error-${Date.now()}`,
              message: data.error || 'Something went wrong. Please try again.',
              isUser: false,
              createdAt: new Date().toISOString()
            }
          ]);
        }
        return;
      }

      // Stream SSE chunks
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let accumulatedText = '';
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (trimmed.startsWith('data: ')) {
            try {
              const payload = JSON.parse(trimmed.slice(6));
              if (payload.token) {
                accumulatedText += payload.token;
                const currentText = accumulatedText;
                setMessages((prev) =>
                  prev.map((msg) =>
                    msg._id === botMsgId ? { ...msg, message: currentText } : msg
                  )
                );
              } else if (payload.done && payload.data) {
                // The stream "done" payload may omit _id/createdAt — fill them in
                // so timestamps render and React keys stay stable.
                const now = new Date().toISOString();
                setMessages((prev) => [
                  ...prev.filter((m) => m._id !== userMsgId && m._id !== botMsgId),
                  {
                    _id: userMsgId,
                    ...payload.data.userMessage,
                    createdAt: payload.data.userMessage?.createdAt || now
                  },
                  {
                    _id: botMsgId,
                    ...payload.data.botMessage,
                    createdAt: payload.data.botMessage?.createdAt || now
                  }
                ]);
              }
            } catch (err) {
              console.error('SSE parse error:', err);
            }
          }
        }
      }
    } catch (error) {
      console.error('Error sending streaming message:', error);
      setMessages((prev) => [
        ...prev.filter((m) => m._id !== botMsgId),
        {
          _id: `error-${Date.now()}`,
          message: "I'm having trouble connecting right now. Please try again in a moment.",
          isUser: false,
          createdAt: new Date().toISOString()
        }
      ]);
    } finally {
      setTyping(false);
      setLoading(false);
    }
  };

  const clearChat = async () => {
    try {
      const token = localStorage.getItem('token');
      await axios.delete('/api/chatbot/messages', {
        headers: { Authorization: `Bearer ${token}` }
      });
      setMessages([getWelcomeMessage(user?.name)]);
    } catch (error) {
      console.error('Error clearing chat:', error);
    }
  };

  const formatTime = (timestamp) => {
    const d = new Date(timestamp);
    if (!timestamp || isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const showPrompts = messages.length <= 1 && !loading;

  return (
    <Box sx={{ maxWidth: 820, mx: 'auto' }}>
      {/* Intro */}
      <Box sx={{ mb: 2, px: 0.5 }}>
        <Stack direction="row" spacing={1} alignItems="center" sx={{ color: 'primary.dark', mb: 0.75 }}>
          <MessageCircleHeart size={18} />
          <Typography variant="caption" sx={{ fontWeight: 600, letterSpacing: '0.02em', textTransform: 'none' }}>
            Private &amp; encrypted
          </Typography>
        </Stack>
        <Typography variant="h4" className="zen-feature-title" sx={{ mb: 0.4 }}>
          A space to talk things through
        </Typography>
        <Typography className="zen-feature-subtitle">
          Ask a question, untangle a worry, or just check in. What you share stays private to you.
        </Typography>
      </Box>

      {/* Chat surface */}
      <Card
        elevation={0}
        sx={{
          borderRadius: 4,
          overflow: 'hidden',
          height: 'calc(100vh - 300px)',
          minHeight: 460,
          display: 'flex',
          flexDirection: 'column',
          border: '1px solid rgba(92,138,107,0.16)',
          boxShadow: '0 18px 48px rgba(62,106,78,0.12)'
        }}
      >
        {/* Header */}
        <Box
          sx={{
            px: 2.25,
            py: 1.5,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            background: 'linear-gradient(180deg, rgba(92,138,107,0.14), rgba(92,138,107,0.06))',
            borderBottom: '1px solid rgba(92,138,107,0.14)'
          }}
        >
          <Stack direction="row" spacing={1.25} alignItems="center">
            <Avatar sx={{ bgcolor: 'primary.main', color: '#fff', width: 42, height: 42, boxShadow: '0 6px 16px rgba(62,106,78,0.28)' }}>
              <BotIcon />
            </Avatar>
            <Box>
              <Typography sx={{ fontWeight: 700, lineHeight: 1.1 }}>Zen</Typography>
              <Stack direction="row" spacing={0.6} alignItems="center">
                <Box
                  component={motion.span}
                  sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: typing ? 'secondary.dark' : '#5C8A6B' }}
                  animate={{ opacity: [1, 0.4, 1] }}
                  transition={{ repeat: Infinity, duration: 1.4 }}
                />
                <Typography variant="caption" color="text.secondary">
                  {typing ? 'Composing a reply…' : 'Here with you'}
                </Typography>
              </Stack>
            </Box>
          </Stack>
          <Tooltip title="Clear conversation">
            <span>
              <IconButton onClick={clearChat} disabled={loading} sx={{ color: 'text.secondary' }}>
                <DeleteIcon />
              </IconButton>
            </span>
          </Tooltip>
        </Box>

        {/* Messages */}
        <Box
          ref={messagesContainerRef}
          sx={{
            flexGrow: 1,
            minHeight: 0,
            px: { xs: 1.5, md: 2.5 },
            py: 2,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 1.4,
            background: 'rgba(246,248,244,0.7)'
          }}
        >
          <AnimatePresence initial={false}>
            {messages.map((msg, index) => (
              <motion.div
                key={msg._id || `msg-${index}-${msg.createdAt || Date.now()}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.25 }}
                style={{
                  alignSelf: msg.isUser ? 'flex-end' : 'flex-start',
                  maxWidth: '86%',
                  display: 'flex',
                  alignItems: 'flex-end',
                  gap: 8
                }}
              >
                {!msg.isUser && (
                  <Avatar sx={{ bgcolor: 'rgba(92,138,107,0.16)', color: 'primary.dark', width: 28, height: 28, mb: 0.25 }}>
                    <BotIcon sx={{ fontSize: 17 }} />
                  </Avatar>
                )}
                <Paper
                  elevation={0}
                  sx={{
                    px: 1.75,
                    py: 1.25,
                    bgcolor: msg.isUser ? 'primary.main' : '#FFFFFF',
                    color: msg.isUser ? '#fff' : 'text.primary',
                    border: msg.isUser ? 'none' : '1px solid rgba(92,138,107,0.16)',
                    borderRadius: msg.isUser ? '18px 18px 6px 18px' : '18px 18px 18px 6px',
                    boxShadow: msg.isUser
                      ? '0 6px 18px rgba(62,106,78,0.22)'
                      : '0 4px 14px rgba(62,106,78,0.07)'
                  }}
                >
                  <Typography variant="body2" sx={{ lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
                    {renderMessageWithLinks(msg.message)}
                  </Typography>
                  {formatTime(msg.createdAt) && (
                    <Typography
                      variant="caption"
                      sx={{ display: 'block', mt: 0.6, textAlign: 'right', fontSize: '0.68rem', opacity: msg.isUser ? 0.8 : 0.55 }}
                    >
                      {formatTime(msg.createdAt)}
                    </Typography>
                  )}
                </Paper>
              </motion.div>
            ))}
          </AnimatePresence>

          {typing && (
            <Box sx={{ alignSelf: 'flex-start', display: 'flex', alignItems: 'flex-end', gap: 1 }}>
              <Avatar sx={{ bgcolor: 'rgba(92,138,107,0.16)', color: 'primary.dark', width: 28, height: 28 }}>
                <BotIcon sx={{ fontSize: 17 }} />
              </Avatar>
              <Paper
                elevation={0}
                sx={{ px: 1.75, py: 1.25, borderRadius: '18px 18px 18px 6px', border: '1px solid rgba(92,138,107,0.16)', bgcolor: '#fff' }}
              >
                <Stack direction="row" spacing={0.7}>
                  {[0, 0.15, 0.3].map((delay, idx) => (
                    <Box
                      key={`typing-dot-${idx}`}
                      component={motion.div}
                      animate={{ y: [0, -4, 0], opacity: [0.4, 1, 0.4] }}
                      transition={{ repeat: Infinity, duration: 0.7, delay }}
                      sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: 'primary.main' }}
                    />
                  ))}
                </Stack>
              </Paper>
            </Box>
          )}

          {/* Suggested prompts — only before the conversation gets going */}
          {showPrompts && (
            <Box sx={{ mt: 1.5 }}>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1, px: 0.5 }}>
                Not sure where to start? Try one of these.
              </Typography>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                {suggestedQuestions.map((question) => (
                  <Chip
                    key={question}
                    label={question}
                    onClick={() => sendMessage(null, question)}
                    clickable
                    variant="outlined"
                    sx={{
                      borderColor: 'rgba(92,138,107,0.4)',
                      color: 'primary.dark',
                      bgcolor: 'rgba(255,255,255,0.7)',
                      '&:hover': { bgcolor: 'rgba(92,138,107,0.12)', borderColor: 'primary.main' }
                    }}
                  />
                ))}
              </Box>
            </Box>
          )}
        </Box>

        {/* Composer */}
        <Box
          component="form"
          onSubmit={sendMessage}
          sx={{
            p: 1.5,
            display: 'flex',
            gap: 1,
            alignItems: 'flex-end',
            borderTop: '1px solid rgba(92,138,107,0.14)',
            background: 'rgba(255,255,255,0.72)'
          }}
        >
          <TextField
            fullWidth
            multiline
            maxRows={4}
            placeholder="Share what's on your mind…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={loading}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage(e);
              }
            }}
            sx={{ '& .MuiOutlinedInput-root': { borderRadius: 3, bgcolor: '#fff' } }}
          />
          <Tooltip title="Send">
            <span>
              <IconButton
                type="submit"
                disabled={!input.trim() || loading}
                sx={{
                  width: 48,
                  height: 48,
                  bgcolor: 'primary.main',
                  color: '#fff',
                  boxShadow: '0 6px 16px rgba(62,106,78,0.26)',
                  '&:hover': { bgcolor: 'primary.dark' },
                  '&.Mui-disabled': { bgcolor: 'rgba(92,138,107,0.28)', color: '#fff' }
                }}
              >
                <SendIcon />
              </IconButton>
            </span>
          </Tooltip>
        </Box>
      </Card>
    </Box>
  );
};

export default Chatbot;

const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const dotenv = require('dotenv');
const path = require('path');
const connectDB = require('./config/db');
const rateLimit = require('express-rate-limit');
const { swaggerUi, swaggerSpec } = require('./config/swagger');

// Load environment variables
dotenv.config();

// Connect to MongoDB
connectDB();

// ─── Chat retention sweep ─────────────────────────────────────────────────
// Periodically drop chat messages older than CHAT_RETENTION_DAYS so sensitive
// transcripts are not kept indefinitely (active users are also pruned on write).
const { pruneAllOldChatMessages, CHAT_RETENTION_DAYS } = require('./utils/retention');
if (CHAT_RETENTION_DAYS > 0) {
  const runPrune = () =>
    pruneAllOldChatMessages()
      .then((r) => { if (r.pruned) console.log(`🧹 Chat retention: pruned ${r.pruned} message(s)`); })
      .catch((e) => console.error('Retention prune error:', e.message));
  setTimeout(runPrune, 30000);               // 30s after startup
  setInterval(runPrune, 24 * 60 * 60 * 1000); // daily
}

// Initialize Express app
const app = express();

// Middleware
app.use(cors());
app.use(express.json());
app.use(morgan('dev'));

const chatLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { success: false, error: 'Too many messages sent. Please wait 15 minutes.' }
});

app.use('/api/chatbot/message', chatLimiter);

// Import routes
const userRoutes = require('./routes/userRoutes');
const journalRoutes = require('./routes/journalRoutes');
const moodRoutes = require('./routes/moodRoutes');
const chatbotRoutes = require('./routes/chatbotRoutes');
const contactRoutes = require('./routes/contactRoutes');

// ─── Swagger API Docs (/api/docs) ─────────────────────────────────────────
app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
  customSiteTitle: 'Zen API Docs',
  customCss: '.swagger-ui .topbar { background-color: #7C6FE0; } .swagger-ui .topbar-wrapper .link span { display: none; }',
  swaggerOptions: {
    persistAuthorization: true,
    docExpansion: 'list'
  }
}));

// Expose raw OpenAPI spec as JSON
app.get('/api/docs.json', (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.send(swaggerSpec);
});

// Use API routes FIRST
app.use('/api/users', userRoutes);
app.use('/api/journal', journalRoutes);
app.use('/api/journals', journalRoutes);
app.use('/api/mood', moodRoutes);
app.use('/api/moods', moodRoutes);
app.use('/api/chatbot', chatbotRoutes);
app.use("/api/contact", contactRoutes);

// Serve static assets ONLY after API routes
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(__dirname, '../client/build')));

  app.get('*', (req, res) => {
    res.sendFile(path.resolve(__dirname, '../client', 'build', 'index.html'));
  });
}

// ENABLE ERROR HANDLING (VERY IMPORTANT)
app.use((err, req, res, next) => {
  console.error("🔥 SERVER ERROR:", err.message);

  res.status(500).json({
    success: false,
    message: err.message || 'Server Error'
  });
});

// Start server
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`📖 API Docs available at http://localhost:${PORT}/api/docs`);
});

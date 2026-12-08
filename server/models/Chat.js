const mongoose = require('mongoose');
const { encrypt, decrypt } = require('../utils/encryption');

const messageSchema = new mongoose.Schema({
  _id: { type: String },
  message: { type: String, required: true },
  isUser: { type: Boolean, required: true },
  createdAt: { type: String }
});

const chatSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  messages: [messageSchema]
});

// Transparently encrypt every message's content at rest (AES-256-GCM).
// encrypt() is idempotent, so re-saving already-encrypted messages is safe.
chatSchema.pre('save', function (next) {
  if (Array.isArray(this.messages)) {
    this.messages.forEach((m) => {
      if (m && m.message) m.message = encrypt(m.message);
    });
  }
  next();
});

// Transparently decrypt when a document is loaded from the database.
chatSchema.post('init', function (doc) {
  if (doc && Array.isArray(doc.messages)) {
    doc.messages.forEach((m) => {
      if (m && m.message) m.message = decrypt(m.message);
    });
  }
});

module.exports = mongoose.model('Chat', chatSchema);

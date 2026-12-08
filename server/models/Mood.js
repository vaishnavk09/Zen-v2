const mongoose = require('mongoose');
const { encrypt, decrypt } = require('../utils/encryption');

const MoodSchema = new mongoose.Schema({
  mood: {
    type: Number,
    required: [true, 'Please add a mood rating'],
    min: [1, 'Mood rating must be at least 1'],
    max: [10, 'Mood rating cannot be more than 10']
  },
  notes: {
    type: String,
    trim: true
  },
  date: {
    type: Date,
    default: Date.now
  },
  tags: {
    type: [String],
    default: []
  },
  activities: {
    type: [String],
    default: []
  },
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

// ─── Encrypt the free-text `notes` field at rest (AES-256-GCM) ─────────────
// notes can contain sensitive personal disclosures, same class as journals/chat.
MoodSchema.pre('save', function (next) {
  if (this.isModified('notes') && this.notes) {
    this.notes = encrypt(this.notes);
  }
  next();
});

// findByIdAndUpdate / findOneAndUpdate bypass document middleware, so encrypt
// the notes in the update payload here too.
MoodSchema.pre('findOneAndUpdate', function (next) {
  const update = this.getUpdate() || {};
  if (update.notes) update.notes = encrypt(update.notes);
  if (update.$set && update.$set.notes) update.$set.notes = encrypt(update.$set.notes);
  this.setUpdate(update);
  next();
});

// Transparently decrypt when documents are loaded.
MoodSchema.post('init', function (doc) {
  if (doc && doc.notes) doc.notes = decrypt(doc.notes);
});

module.exports = mongoose.model('Mood', MoodSchema);

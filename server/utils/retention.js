const Chat = require('../models/Chat');

// Days to keep chat messages. 0 (or negative) disables retention pruning.
const CHAT_RETENTION_DAYS = parseInt(process.env.CHAT_RETENTION_DAYS || '90', 10);

function retentionCutoff() {
  return new Date(Date.now() - CHAT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
}

/**
 * Remove messages older than the retention window from a single Chat document
 * (in memory). Returns the number of messages dropped. Does not save.
 */
function pruneChatMessages(chat) {
  if (!CHAT_RETENTION_DAYS || CHAT_RETENTION_DAYS <= 0) return 0;
  if (!chat || !Array.isArray(chat.messages)) return 0;
  const cutoff = retentionCutoff();
  const before = chat.messages.length;
  chat.messages = chat.messages.filter((m) => {
    const t = new Date(m.createdAt);
    // Keep messages with an unparseable/missing timestamp rather than lose them.
    return isNaN(t.getTime()) ? true : t >= cutoff;
  });
  return before - chat.messages.length;
}

/**
 * Sweep every Chat document and drop expired messages. Intended to run on a
 * schedule so inactive users' old transcripts are also cleaned up.
 */
async function pruneAllOldChatMessages() {
  if (!CHAT_RETENTION_DAYS || CHAT_RETENTION_DAYS <= 0) return { scanned: 0, pruned: 0 };
  let pruned = 0;
  const chats = await Chat.find({});
  for (const chat of chats) {
    const dropped = pruneChatMessages(chat);
    if (dropped > 0) {
      pruned += dropped;
      await chat.save(); // pre('save') re-encrypts remaining messages
    }
  }
  return { scanned: chats.length, pruned };
}

module.exports = { CHAT_RETENTION_DAYS, pruneChatMessages, pruneAllOldChatMessages };

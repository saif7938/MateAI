const mongoose = require('mongoose');

// SearchLog – one document per search; raw query is never stored (only its hash). TTL 90 days.
const searchLogSchema = new mongoose.Schema(
  {
    requestId: { type: String, required: true, unique: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    queryHash: { type: String, required: true },
    mode: { type: String, enum: ['smart', 'keyword'], required: true },
    semanticUsed: Boolean,
    degraded: Boolean,
    degradedReason: { type: String, default: null },
    modelVersion: { type: String, default: null },
    latencyMs: Number,
    results: [
      {
        noteId: String,
        chunkId: String,
        matchType: { type: String, enum: ['keyword', 'meaning', 'both'] },
        confidence: { type: String, enum: ['rule', 'high', 'medium', 'low'] },
        meaningScore: Number,
        keywordScore: Number
      }
    ],
    reviewCount: Number,
    createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 90 }
  },
  { versionKey: false }
);

module.exports = mongoose.model('SearchLog', searchLogSchema);

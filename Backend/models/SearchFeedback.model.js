const mongoose = require('mongoose');

// SearchFeedback – student's verdict on one AI result (human review). TTL 90 days.
const VERDICTS = [
  'helpful',
  'not_related',
  'wrong_passage',
  'better_note_exists',
  'confirmed_low_confidence',
  'rejected_low_confidence'
];

const searchFeedbackSchema = new mongoose.Schema(
  {
    requestId: { type: String, required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    noteId: { type: String, required: true },
    verdict: { type: String, enum: VERDICTS, required: true },
    comment: { type: String, maxlength: 500, default: '' },
    createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 90 }
  },
  { versionKey: false }
);

module.exports = mongoose.model('SearchFeedback', searchFeedbackSchema);
module.exports.VERDICTS = VERDICTS;

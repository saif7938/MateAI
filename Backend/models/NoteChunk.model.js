const mongoose = require('mongoose');

// NoteChunk – one passage of a note and its embedding (Assignment 2, Section 3.1)
const noteChunkSchema = new mongoose.Schema(
  {
    noteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Note', required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    subjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', required: true },
    title: { type: String, default: '' },
    chunkIndex: { type: Number, required: true },
    text: { type: String, default: '' },
    embedding: { type: [Number], default: null },
    modelVersion: { type: String, default: null, index: true }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

noteChunkSchema.index({ userId: 1, modelVersion: 1 });

module.exports = mongoose.model('NoteChunk', noteChunkSchema);

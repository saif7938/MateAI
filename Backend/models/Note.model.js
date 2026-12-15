const mongoose = require('mongoose');

const noteSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    subjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    fileUrl: { type: String, required: true },
    fileType: {
        type: String,
        enum: ['pdf', 'image', 'text', 'word', 'presentation', 'spreadsheet', 'document'],
        required: true
    },
    originalName: { type: String, default: '' },
    mimeType: { type: String, default: '' },
    fileSize: { type: Number, default: 0 },
    status: { type: String, enum: ['processing', 'ready', 'failed'], default: 'processing' },
    extractedText: { type: String, default: null },
    extractionError: { type: String, default: null },
    // Assignment 3: AI search indexing state (Assignment 2, Section 3.1)
    indexStatus: { type: String, enum: ['pending', 'indexed', 'failed'], default: 'pending' },
    chunkCount: { type: Number, default: 0 },
    indexedAt: { type: Date, default: null }
}, { timestamps: true });

module.exports = mongoose.model('Note', noteSchema);

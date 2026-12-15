/**
 * MongoSearchRepository – the same data-access contract as
 * InMemorySearchRepository, backed by the MateAI MongoDB collections.
 *
 * Status: written against the Mongoose models but NOT executed against a live
 * MongoDB in Assignment 3 (no database server could be installed in our test
 * environment). All automated tests use InMemorySearchRepository.
 */
const Note = require('../models/Note.model');
const NoteChunk = require('../models/NoteChunk.model');
const SearchLog = require('../models/SearchLog.model');
const SearchFeedback = require('../models/SearchFeedback.model');
const User = require('../models/User.model');

const toChunk = (doc) => ({
  chunkId: String(doc._id),
  noteId: String(doc.noteId),
  userId: String(doc.userId),
  subjectId: String(doc.subjectId),
  title: doc.title,
  chunkIndex: doc.chunkIndex,
  text: doc.text,
  embedding: doc.embedding,
  modelVersion: doc.modelVersion
});

class MongoSearchRepository {
  async getVersion(userId) {
    const latest = await Note.findOne({ userId }).sort('-updatedAt').select('updatedAt').lean();
    const count = await NoteChunk.countDocuments({ userId });
    return `${latest?.updatedAt?.getTime() || 0}:${count}`;
  }

  async getNotesByIds(ids) {
    return Note.find({ _id: { $in: ids } })
      .populate('subjectId', 'name')
      .lean();
  }

  async replaceChunks(noteId, chunks) {
    await NoteChunk.deleteMany({ noteId });
    if (chunks.length) {
      await NoteChunk.insertMany(chunks.map(({ chunkId: _ignored, ...rest }) => rest));
    }
  }

  async setIndexStatus(noteId, status, chunkCount) {
    await Note.updateOne({ _id: noteId }, { indexStatus: status, chunkCount, indexedAt: new Date() });
  }

  async getLexicalDocs(userId) {
    const docs = await NoteChunk.find({ userId }).select('-embedding').lean();
    return docs.map(toChunk);
  }

  async countChunkVectors(userId, modelVersion) {
    return NoteChunk.countDocuments({ userId, modelVersion, embedding: { $ne: null } });
  }

  async getChunkVectors(userId, modelVersion, subjectId) {
    const filter = { userId, modelVersion, embedding: { $ne: null }, ...(subjectId ? { subjectId } : {}) };
    return (await NoteChunk.find(filter).select('-text').lean()).map(toChunk);
  }

  async getChunksByIds(ids) {
    return (
      await NoteChunk.find({ _id: { $in: ids } })
        .select('-embedding')
        .lean()
    ).map(toChunk);
  }

  async listSearchLogs(limit = 50) {
    return SearchLog.find().sort('-createdAt').limit(limit).lean();
  }

  async getUserPrefs(userId) {
    const user = await User.findById(userId).select('semanticSearchEnabled').lean();
    return { semanticSearchEnabled: user?.semanticSearchEnabled !== false };
  }

  async saveSearchLog(log) {
    await SearchLog.create(log);
  }

  async findSearchLog(requestId) {
    return SearchLog.findOne({ requestId }).lean();
  }

  async saveFeedback(entry) {
    return (await SearchFeedback.create(entry)).toObject();
  }
}

module.exports = { MongoSearchRepository };

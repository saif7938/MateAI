/**
 * InMemorySearchRepository – data-access layer used by tests, the demo run and
 * the evaluation harness. It implements the same methods as
 * MongoSearchRepository, so SearchService cannot tell them apart.
 */
class InMemorySearchRepository {
  constructor() {
    this.notes = new Map(); // noteId -> note
    this.chunks = new Map(); // noteId -> chunk[]
    this.versions = new Map(); // userId -> number
    this.searchLogs = [];
    this.feedback = [];
    this.users = new Map(); // userId -> { semanticSearchEnabled }
  }

  bump(userId) {
    this.versions.set(String(userId), (this.versions.get(String(userId)) || 0) + 1);
  }

  async getVersion(userId) {
    return this.versions.get(String(userId)) || 0;
  }

  addNote(note) {
    this.notes.set(String(note.id), { indexStatus: 'pending', chunkCount: 0, ...note });
    this.bump(note.userId);
  }

  async getNotesByIds(ids) {
    return ids.map((id) => this.notes.get(String(id))).filter(Boolean);
  }

  async replaceChunks(noteId, chunks) {
    this.chunks.set(String(noteId), chunks);
    const note = this.notes.get(String(noteId));
    if (note) this.bump(note.userId);
  }

  async setIndexStatus(noteId, status, chunkCount) {
    const note = this.notes.get(String(noteId));
    if (note) Object.assign(note, { indexStatus: status, chunkCount, indexedAt: new Date() });
  }

  async getLexicalDocs(userId) {
    const docs = [];
    this.chunks.forEach((list) => {
      list.forEach((chunk) => {
        if (String(chunk.userId) === String(userId)) docs.push(chunk);
      });
    });
    return docs;
  }

  async countChunkVectors(userId, modelVersion) {
    return (await this.getChunkVectors(userId, modelVersion, null)).length;
  }

  async getChunkVectors(userId, modelVersion, subjectId) {
    const out = [];
    this.chunks.forEach((list) => {
      list.forEach((chunk) => {
        if (
          String(chunk.userId) === String(userId) &&
          chunk.embedding &&
          chunk.modelVersion === modelVersion &&
          (!subjectId || String(chunk.subjectId) === String(subjectId))
        ) {
          out.push(chunk);
        }
      });
    });
    return out;
  }

  async getChunksByIds(ids) {
    const wanted = new Set(ids.map(String));
    const out = [];
    this.chunks.forEach((list) => list.forEach((chunk) => wanted.has(String(chunk.chunkId)) && out.push(chunk)));
    return out;
  }

  async listSearchLogs(limit = 50) {
    return this.searchLogs.slice(-limit).reverse();
  }

  async getUserPrefs(userId) {
    return this.users.get(String(userId)) || { semanticSearchEnabled: true };
  }

  async saveSearchLog(log) {
    this.searchLogs.push(log);
  }

  async findSearchLog(requestId) {
    return this.searchLogs.find((log) => log.requestId === requestId) || null;
  }

  async saveFeedback(entry) {
    const saved = { id: `fb-${this.feedback.length + 1}`, createdAt: new Date().toISOString(), ...entry };
    this.feedback.push(saved);
    return saved;
  }
}

module.exports = { InMemorySearchRepository };

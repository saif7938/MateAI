/**
 * LexicalRetriever – deterministic keyword retrieval with BM25 ranking over the
 * requesting user's note chunks (fixes L1 + L2 without AI). The index is built
 * per user and cached until that user's data version changes.
 */
const { Bm25Index } = require('./bm25');

class LexicalRetriever {
  constructor({ repository, cacheSize = 200 }) {
    this.repository = repository;
    this.cache = new Map(); // userId -> { version, index }
    this.cacheSize = cacheSize;
  }

  async indexFor(userId) {
    const version = await this.repository.getVersion(userId);
    const cached = this.cache.get(userId);
    if (cached && cached.version === version) return cached.index;

    const docs = (await this.repository.getLexicalDocs(userId)).map((chunk) => ({
      ...chunk,
      text: `${chunk.title || ''} ${chunk.text || ''}`
    }));
    const index = new Bm25Index(docs);
    if (this.cache.size >= this.cacheSize) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(userId, { version, index });
    return index;
  }

  async retrieve({ userId, subjectId = null, query, limit = 50 }) {
    const index = await this.indexFor(userId);
    return index
      .search(query, subjectId ? limit * 4 : limit)
      .filter(({ doc }) => !subjectId || String(doc.subjectId) === String(subjectId))
      .slice(0, limit)
      .map(({ doc, score, matchedTerms }, position) => ({
        chunkId: doc.chunkId,
        noteId: doc.noteId,
        userId: doc.userId,
        subjectId: doc.subjectId,
        score,
        rank: position + 1,
        matchedTerms,
        source: 'keyword'
      }));
  }
}

module.exports = { LexicalRetriever };

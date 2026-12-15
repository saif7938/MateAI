/**
 * SemanticRetriever – nearest-neighbour search over stored chunk embeddings
 * (cosine similarity on unit vectors = dot product). Only vectors produced by
 * the SAME model version are compared (R11), and the candidate set is
 * pre-filtered by userId before scoring (R10).
 *
 * The in-process scan is the "local development" vector store from
 * Assignment 2 Section 3.3; Atlas Vector Search would replace it in production.
 */
const dot = (a, b) => {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += a[i] * b[i];
  return sum;
};

class SemanticRetriever {
  constructor({ repository }) {
    this.repository = repository;
  }

  async hasVectors(userId, modelVersion) {
    return (await this.repository.countChunkVectors(userId, modelVersion)) > 0;
  }

  async retrieve({ userId, subjectId = null, queryVector, modelVersion, limit = 50 }) {
    const chunks = await this.repository.getChunkVectors(userId, modelVersion, subjectId);
    return chunks
      .map((chunk) => ({ chunk, score: dot(queryVector, chunk.embedding) }))
      .sort((a, b) => b.score - a.score || String(a.chunk.chunkId).localeCompare(String(b.chunk.chunkId)))
      .slice(0, limit)
      .map(({ chunk, score }, position) => ({
        chunkId: chunk.chunkId,
        noteId: chunk.noteId,
        userId: chunk.userId,
        subjectId: chunk.subjectId,
        modelVersion: chunk.modelVersion,
        score,
        rank: position + 1,
        source: 'meaning'
      }));
  }
}

module.exports = { SemanticRetriever, dot };

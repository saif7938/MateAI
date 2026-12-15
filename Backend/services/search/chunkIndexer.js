/**
 * ChunkIndexer – runs after note text extraction (outside the HTTP request):
 * splits the note into passages, stores them for keyword search at once, then
 * embeds them with the configured provider. If embedding fails the chunks stay
 * keyword-searchable and the note is marked indexStatus = 'failed' (R4).
 */
const { chunkText } = require('./chunker');
const { validateEmbeddingResult } = require('../embeddings/embeddingProvider');
const { maskSensitive } = require('../embeddings/providerGuard');

class ChunkIndexer {
  constructor({ repository, embeddingProvider, config, logger }) {
    this.repository = repository;
    this.provider = embeddingProvider;
    this.config = config;
    this.logger = logger;
  }

  async indexNote(note) {
    const texts = chunkText(note.extractedText, { size: this.config.chunkSize, overlap: this.config.chunkOverlap });
    const chunks = texts.map((text, chunkIndex) => ({
      chunkId: `${note.id}:${chunkIndex}`,
      noteId: note.id,
      userId: note.userId,
      subjectId: note.subjectId,
      title: note.title,
      chunkIndex,
      text,
      embedding: null,
      modelVersion: null
    }));
    if (!chunks.length) {
      // failed or empty extraction: title-only keyword document
      chunks.push({
        chunkId: `${note.id}:title`,
        noteId: note.id,
        userId: note.userId,
        subjectId: note.subjectId,
        title: note.title,
        chunkIndex: 0,
        text: '',
        embedding: null,
        modelVersion: null
      });
    }
    await this.repository.replaceChunks(note.id, chunks);

    if (!this.provider || !texts.length) {
      await this.repository.setIndexStatus(note.id, texts.length ? 'pending' : 'failed', 0);
      return { status: 'keyword_only', chunks: chunks.length };
    }
    try {
      const outgoing = this.provider.host === 'local' ? texts : texts.map((text) => maskSensitive(text).text);
      const result = validateEmbeddingResult(
        await this.provider.embed(outgoing),
        texts.length,
        this.provider.dimensions
      );
      chunks.forEach((chunk, i) => {
        chunk.embedding = result.vectors[i];
        chunk.modelVersion = result.modelVersion;
      });
      await this.repository.replaceChunks(note.id, chunks);
      await this.repository.setIndexStatus(note.id, 'indexed', chunks.length);
      return { status: 'indexed', chunks: chunks.length, modelVersion: result.modelVersion };
    } catch (err) {
      await this.repository.setIndexStatus(note.id, 'failed', chunks.length);
      this.logger?.write({ event: 'index_error', noteId: String(note.id), error: err.errorCode || err.name });
      return { status: 'failed', chunks: chunks.length, error: err.errorCode || err.name };
    }
  }
}

module.exports = { ChunkIndexer };

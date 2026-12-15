/**
 * MockEmbeddingAdapter – deterministic adapter for repeatable tests and
 * failure injection. Vectors are hashed bag-of-words, so texts sharing words
 * get similar vectors. `behaviour` lets a test force a failure mode.
 *
 *   behaviour: 'ok' | 'error' | 'slow' | 'empty' | 'malformed' | 'wrong_dimension' | 'nan' | 'auth'
 */
const crypto = require('crypto');
const { EmbeddingProvider } = require('./embeddingProvider');
const { AppError } = require('../../middleware/errorHandler');
const { tokenize } = require('../search/textUtils');

const DIM = 64;

const hashedVector = (text) => {
  const vector = new Array(DIM).fill(0);
  tokenize(text).forEach((token) => {
    const digest = crypto.createHash('md5').update(token).digest();
    vector[digest[0] % DIM] += digest[1] % 2 ? 1 : -1;
  });
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
  return norm === 1 && vector.every((v) => v === 0)
    ? vector.map((_, i) => (i === 0 ? 1 : 0))
    : vector.map((v) => v / norm);
};

class MockEmbeddingAdapter extends EmbeddingProvider {
  constructor({ behaviour = 'ok', delayMs = 0, modelVersion = 'mock-hash:64', host = 'local' } = {}) {
    super({ modelVersion, dimensions: DIM, host });
    this.behaviour = behaviour;
    this.delayMs = delayMs;
    this.calls = 0;
  }

  async embed(texts, { signal } = {}) {
    this.calls += 1;
    if (this.delayMs || this.behaviour === 'slow') {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, this.delayMs || 5000);
        signal?.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
        });
      });
    }
    switch (this.behaviour) {
      case 'error':
        throw new AppError('Mock provider unavailable.', 503, 'AI_PROVIDER_ERROR');
      case 'auth':
        throw new AppError('Embedding provider rejected the credentials.', 502, 'AI_AUTH_FAILED');
      case 'empty':
        return {};
      case 'malformed':
        return { vectors: 'not-a-list', modelVersion: this.modelVersion };
      case 'wrong_dimension':
        return { vectors: texts.map(() => [0.1, 0.2]), modelVersion: this.modelVersion, dimensions: DIM };
      case 'nan':
        return { vectors: texts.map(() => new Array(DIM).fill(NaN)), modelVersion: this.modelVersion, dimensions: DIM };
      default:
        return { vectors: texts.map(hashedVector), modelVersion: this.modelVersion, dimensions: DIM };
    }
  }
}

module.exports = { MockEmbeddingAdapter, hashedVector, MOCK_DIM: DIM };

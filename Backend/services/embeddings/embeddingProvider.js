/**
 * EmbeddingProvider – the interface every AI adapter implements.
 *
 *   embed(texts: string[], { signal }) -> Promise<{ vectors: number[][], modelVersion: string, dimensions: number }>
 *
 * Business modules (SearchService, retrievers, controller) only depend on this
 * contract, never on a vendor SDK, so the model or provider can be replaced by
 * configuration (Assignment 1, Section 8.1).
 */
const { AppError } = require('../../middleware/errorHandler');

class EmbeddingProvider {
  constructor({ modelVersion, dimensions, host = 'local' }) {
    this.modelVersion = modelVersion;
    this.dimensions = dimensions;
    this.host = host; // used by providerGuard allow-list
  }

  // eslint-disable-next-line no-unused-vars
  async embed(texts, options = {}) {
    throw new Error('embed() must be implemented by the adapter');
  }
}

/**
 * Output validation of an adapter response. Throws AI_MALFORMED_OUTPUT so the
 * caller can fall back. Checks shape, count, dimension and numeric values.
 */
const validateEmbeddingResult = (result, expectedCount, expectedDimensions) => {
  const fail = (reason) => {
    throw new AppError('Embedding provider returned a malformed response.', 502, 'AI_MALFORMED_OUTPUT', { reason });
  };
  if (!result || typeof result !== 'object') fail('empty');
  if (!Array.isArray(result.vectors)) fail('vectors_missing');
  if (result.vectors.length !== expectedCount) fail('count_mismatch');
  if (typeof result.modelVersion !== 'string' || !result.modelVersion) fail('model_version_missing');
  result.vectors.forEach((vector) => {
    if (!Array.isArray(vector) && !(vector instanceof Float32Array)) fail('vector_not_array');
    if (vector.length !== expectedDimensions) fail('dimension_mismatch');
    let norm = 0;
    for (let i = 0; i < vector.length; i += 1) {
      if (!Number.isFinite(vector[i])) fail('non_finite_value');
      norm += vector[i] * vector[i];
    }
    if (norm === 0) fail('zero_vector');
  });
  return result;
};

module.exports = { EmbeddingProvider, validateEmbeddingResult };

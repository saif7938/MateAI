/**
 * GeminiEmbeddingAdapter – calls the Gemini embeddings REST API
 * (models/<model>:batchEmbedContents). The API key is read from the
 * environment at call time and is never logged or returned in errors.
 *
 * NOTE: this adapter was tested only with a mocked fetch (no API key was used
 * in this assignment). It exists to show that the provider is swappable.
 */
const { EmbeddingProvider } = require('./embeddingProvider');
const { AppError } = require('../../middleware/errorHandler');

class GeminiEmbeddingAdapter extends EmbeddingProvider {
  constructor({ baseUrl, model = 'gemini-embedding-001', dimensions = 768, fetchImpl = globalThis.fetch }) {
    super({ modelVersion: `${model}:${dimensions}`, dimensions, host: new URL(baseUrl).host });
    this.baseUrl = baseUrl;
    this.model = model;
    this.fetchImpl = fetchImpl;
  }

  async embed(texts, { signal } = {}) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new AppError('Embedding provider is not configured.', 503, 'AI_NOT_CONFIGURED');

    const response = await this.fetchImpl(`${this.baseUrl}/models/${this.model}:batchEmbedContents`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        requests: texts.map((text) => ({
          model: `models/${this.model}`,
          content: { parts: [{ text }] },
          outputDimensionality: this.dimensions
        }))
      })
    });

    if (response.status === 401 || response.status === 403) {
      throw new AppError('Embedding provider rejected the credentials.', 502, 'AI_AUTH_FAILED');
    }
    if (!response.ok) {
      throw new AppError('Embedding provider request failed.', 502, 'AI_PROVIDER_ERROR', { status: response.status });
    }
    let json;
    try {
      json = await response.json();
    } catch {
      throw new AppError('Embedding provider returned invalid JSON.', 502, 'AI_MALFORMED_OUTPUT');
    }
    const vectors = (json?.embeddings || []).map((item) => item?.values);
    return { vectors, modelVersion: this.modelVersion, dimensions: this.dimensions };
  }
}

module.exports = { GeminiEmbeddingAdapter };

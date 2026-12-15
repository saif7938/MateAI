/**
 * Creates the configured EmbeddingProvider. Changing EMBEDDING_PROVIDER in the
 * environment is the only step needed to swap the model (REQ-06, TC-10).
 */
const { LocalMiniLMAdapter } = require('./localMiniLMAdapter');
const { GeminiEmbeddingAdapter } = require('./geminiEmbeddingAdapter');
const { MockEmbeddingAdapter } = require('./mockEmbeddingAdapter');
const { assertAllowedProvider } = require('./providerGuard');

const createEmbeddingProvider = (config) => {
  let provider;
  switch (config.provider) {
    case 'local':
      provider = new LocalMiniLMAdapter({ modelDir: config.localModelDir, modelName: config.localModelName });
      break;
    case 'gemini':
      provider = new GeminiEmbeddingAdapter({ baseUrl: config.geminiBaseUrl, model: config.geminiModel });
      break;
    case 'mock':
      provider = new MockEmbeddingAdapter();
      break;
    default:
      throw new Error(`Unknown EMBEDDING_PROVIDER "${config.provider}"`);
  }
  return assertAllowedProvider(provider, config.providerAllowList);
};

module.exports = { createEmbeddingProvider };

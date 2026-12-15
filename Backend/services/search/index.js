/**
 * Composition root for search. Builds the SearchService and its collaborators
 * from configuration. Tests and scripts call setSearchDeps() to inject an
 * in-memory repository, a mock provider or a stub legacy module.
 */
const path = require('path');
const { readSearchConfig } = require('../../config/search.config');
const { SearchService } = require('./searchService');
const { LexicalRetriever } = require('./lexicalRetriever');
const { SemanticRetriever } = require('./semanticRetriever');
const { ChunkIndexer } = require('./chunkIndexer');
const { SearchLogger } = require('./searchLogger');
const { createEmbeddingProvider } = require('../embeddings/providerFactory');

let deps = null;

const buildSearchDeps = ({ config = readSearchConfig(), repository, embeddingProvider, logger, legacy } = {}) => {
  const repo = repository || new (require('../../data/searchRepository.mongo').MongoSearchRepository)();
  const log =
    logger ||
    new SearchLogger({
      filePath: process.env.SEARCH_LOG_FILE || path.join(__dirname, '..', '..', 'logs', 'search.log')
    });

  let provider = embeddingProvider;
  if (provider === undefined) {
    try {
      provider = createEmbeddingProvider(config);
    } catch (err) {
      log.write({ event: 'provider_startup_error', error: err.errorCode || err.message });
      provider = null; // search still works with keyword ranking only
    }
  }

  const searchService = new SearchService({
    config,
    repository: repo,
    lexicalRetriever: new LexicalRetriever({ repository: repo }),
    semanticRetriever: new SemanticRetriever({ repository: repo }),
    embeddingProvider: provider,
    logger: log
  });
  const chunkIndexer = new ChunkIndexer({ repository: repo, embeddingProvider: provider, config, logger: log });

  return {
    config,
    repository: repo,
    searchService,
    chunkIndexer,
    logger: log,
    legacy: legacy || require('./legacySearch')
  };
};

const getSearchDeps = () => {
  if (!deps) deps = buildSearchDeps();
  return deps;
};

const setSearchDeps = (next) => {
  deps = next;
};

module.exports = { buildSearchDeps, getSearchDeps, setSearchDeps };

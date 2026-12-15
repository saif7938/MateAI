/**
 * Builds a fully wired search stack for tests: in-memory repository, chosen
 * embedding adapter, logger that writes to an array, stub legacy module.
 */
const { readSearchConfig } = require('../../config/search.config');
const { buildSearchDeps } = require('../../services/search');
const { InMemorySearchRepository } = require('../../data/searchRepository.memory');
const { SearchLogger } = require('../../services/search/searchLogger');
const { MockEmbeddingAdapter } = require('../../services/embeddings/mockEmbeddingAdapter');
const { notes } = require('../fixtures/demoNotes');

const stubLegacy = () => ({
  calls: [],
  escapeRegex: (v) => String(v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
  emptyResults: () => ({ subjects: [], notes: [], summaries: [], quizzes: [], flashcards: [] }),
  countResults: (r) => Object.values(r).reduce((s, i) => s + i.length, 0),
  searchSubjects: async () => [],
  searchNotes: async () => [{ id: 'legacy-note', type: 'note', title: 'legacy' }],
  searchSummaries: async () => [],
  searchQuizzes: async () => [],
  searchFlashcards: async () => []
});

const buildTestDeps = async ({
  env = {},
  provider = new MockEmbeddingAdapter(),
  indexWith = undefined,
  seed = true
} = {}) => {
  const config = readSearchConfig({ EMBEDDING_PROVIDER: 'mock', SEARCH_SEMANTIC_ENABLED: 'true', ...env });
  const repository = new InMemorySearchRepository();
  const sink = [];
  const logger = new SearchLogger({ sink });
  const deps = buildSearchDeps({ config, repository, embeddingProvider: provider, logger, legacy: stubLegacy() });
  if (seed) {
    // index with a healthy adapter unless the test asks otherwise
    const indexingDeps =
      indexWith === undefined
        ? deps
        : buildSearchDeps({ config, repository, embeddingProvider: indexWith, logger, legacy: stubLegacy() });
    notes.forEach((note) => repository.addNote(note));
    for (const note of notes) {
      await indexingDeps.chunkIndexer.indexNote(note);
    }
  }
  return { ...deps, sink };
};

module.exports = { buildTestDeps, stubLegacy };

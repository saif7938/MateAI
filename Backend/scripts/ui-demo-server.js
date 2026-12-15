/**
 * Full-stack demo server for the UI system tests (TC-15, TC-35, TC-36, TC-37).
 * Serves the built React frontend (Frontend/dist) and the REAL Express app on
 * one port. Search runs through the real SearchService with the local MiniLM
 * model and the in-memory repository seeded with the demo notes. Parts that
 * need MongoDB and are NOT changed by Assignment 3 are stubbed: the /subjects
 * list and the legacy search of subjects, summaries, quizzes and flashcards
 * (they return empty lists here).
 *
 *   node scripts/ui-demo-server.js [port] [--ai-down]
 *   --ai-down : after indexing, the embedding provider fails on every call (TC-20/TC-36)
 */
process.env.NODE_ENV = process.env.NODE_ENV || 'demo';
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'demo-only-secret';

const path = require('path');
const express = require('express');
const app = require('../app');
const { readSearchConfig } = require('../config/search.config');
const { buildSearchDeps, setSearchDeps } = require('../services/search');
const { InMemorySearchRepository } = require('../data/searchRepository.memory');
const { SearchLogger } = require('../services/search/searchLogger');
const { MockEmbeddingAdapter } = require('../services/embeddings/mockEmbeddingAdapter');
const { notes, SUBJECT_OS, SUBJECT_DB } = require('../tests/fixtures/demoNotes');
const legacy = require('../services/search/legacySearch');

const noMongoLegacy = {
  ...legacy,
  searchSubjects: async () => [],
  searchNotes: async () => [],
  searchSummaries: async () => [],
  searchQuizzes: async () => [],
  searchFlashcards: async () => []
};

const port = Number(process.argv[2] || 5055);
const aiDown = process.argv.includes('--ai-down');

(async () => {
  const config = readSearchConfig({ ...process.env, EMBEDDING_PROVIDER: 'local' });
  const repository = new InMemorySearchRepository();
  const logger = new SearchLogger({ filePath: path.join(__dirname, '..', 'logs', 'ui-demo.log') });
  const deps = buildSearchDeps({ config, repository, logger, legacy: noMongoLegacy });
  notes.forEach((note) => repository.addNote(note));
  for (const note of notes) await deps.chunkIndexer.indexNote(note);
  if (aiDown) deps.searchService.provider = new MockEmbeddingAdapter({ behaviour: 'error', modelVersion: 'all-MiniLM-L6-v2:384' });
  setSearchDeps(deps);

  const outer = express();
  outer.get('/api/v1/subjects', (_req, res) =>
    res.json({
      subjects: [
        { id: SUBJECT_OS, name: 'Operating Systems' },
        { id: SUBJECT_DB, name: 'Database Systems' }
      ]
    })
  );
  outer.get('/__demo/feedback', (_req, res) => res.json(repository.feedback));
  outer.use(express.static(path.join(__dirname, '..', '..', 'Frontend', 'dist')));
  // SPA fallback for browser navigations (Accept: text/html); API calls fall through to the real app
  outer.get(/^\/(?!api\/).*/, (req, res, next) =>
    String(req.headers.accept || '').includes('text/html')
      ? res.sendFile(path.join(__dirname, '..', '..', 'Frontend', 'dist', 'index.html'))
      : next()
  );
  outer.use(app);
  outer.listen(port, () => console.log(`UI demo on http://127.0.0.1:${port} (ai ${aiDown ? 'DOWN' : 'up'})`));
})();

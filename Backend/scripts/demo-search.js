/**
 * One complete run of a real operation (Assignment 3, Q1(c)):
 * starts the real Express app on a local port with the real local MiniLM
 * adapter and the in-memory repository seeded with the demo notes, indexes
 * the notes, signs a JWT, sends GET /api/v1/search over HTTP and prints the
 * response and the log lines it produced.
 *
 *   node scripts/demo-search.js "why do processes get stuck waiting forever"
 */
process.env.NODE_ENV = process.env.NODE_ENV || 'demo';
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'demo-only-secret';

const path = require('path');
const jwt = require('jsonwebtoken');
const app = require('../app');
const { readSearchConfig } = require('../config/search.config');
const { buildSearchDeps, setSearchDeps } = require('../services/search');
const { InMemorySearchRepository } = require('../data/searchRepository.memory');
const { SearchLogger } = require('../services/search/searchLogger');
const { notes, USER_A } = require('../tests/fixtures/demoNotes');

const query = process.argv[2] || 'why do processes get stuck waiting forever';
const logFile = path.join(__dirname, '..', 'logs', 'demo-search.log');

(async () => {
  const config = readSearchConfig({ ...process.env, EMBEDDING_PROVIDER: process.env.EMBEDDING_PROVIDER || 'local' });
  const repository = new InMemorySearchRepository();
  const logger = new SearchLogger({ filePath: logFile });
  const deps = buildSearchDeps({ config, repository, logger });
  setSearchDeps(deps);

  let t = Date.now();
  notes.forEach((note) => repository.addNote(note));
  for (const note of notes) {
    const r = await deps.chunkIndexer.indexNote(note);
    console.log(`[index] ${note.title.padEnd(32)} -> ${r.status} (${r.chunks} chunk${r.chunks === 1 ? '' : 's'})`);
  }
  console.log(`[index] done in ${Date.now() - t} ms with ${deps.searchService.provider?.modelVersion}`);

  const server = app.listen(0);
  const port = server.address().port;
  const token = jwt.sign({ userId: USER_A, email: 'demo@mateai.test' }, process.env.JWT_ACCESS_SECRET, {
    expiresIn: '5m'
  });
  const url = `http://127.0.0.1:${port}/api/v1/search?${new URLSearchParams({ q: query, type: 'notes' })}`;

  t = Date.now();
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  const body = await res.json();
  console.log(`\n> GET /api/v1/search?q=${query}&type=notes  ->  HTTP ${res.status} in ${Date.now() - t} ms`);
  console.log(
    JSON.stringify(
      {
        engine: body.engine,
        searchId: body.searchId,
        semanticUsed: body.semanticUsed,
        degraded: body.degraded,
        degradedReason: body.degradedReason,
        totalCount: body.totalCount,
        notes: body.results.notes.map((n) => ({
          title: n.title,
          matchLabel: n.matchLabel,
          confidence: n.confidence,
          excerpt: n.excerpt.slice(0, 90)
        })),
        needsReview: body.needsReview.map((n) => ({ title: n.title, confidence: n.confidence }))
      },
      null,
      2
    )
  );
  console.log('\n[log] last line of logs/demo-search.log:');
  console.log(JSON.stringify(repository.searchLogs.at(-1), null, 2));
  server.close();
})();

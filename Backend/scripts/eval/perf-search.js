/**
 * TC-31 / TC-32 with the REAL model: response time of SearchService.searchNotes
 * (validation + BM25 + query embedding + vector scan + rules + log) for one user
 * who owns all 2,067 test paragraphs as note chunks.
 *   node scripts/eval/perf-search.js [N=1000] [concurrency=20]
 */
const fs = require('fs');
const path = require('path');
const { readSearchConfig } = require('../../config/search.config');
const { buildSearchDeps } = require('../../services/search');
const { InMemorySearchRepository } = require('../../data/searchRepository.memory');
const { SearchLogger } = require('../../services/search/searchLogger');
const { LocalMiniLMAdapter } = require('../../services/embeddings/localMiniLMAdapter');
const { mulberry32, shuffle } = require('./random');

const ROOT = path.join(__dirname, '..', '..', '..');
const USER = '64b0000000000000000000ee';
const N = Number(process.argv[2] || 1000);
const CONC = Number(process.argv[3] || 20);
const pct = (v, p) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor((p / 100) * v.length))];

(async () => {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'eval-data', 'test.json'), 'utf8'));
  const rss0 = process.memoryUsage().rss;
  const provider = new LocalMiniLMAdapter({ modelDir: path.join(__dirname, '..', '..', 'ai-models') });
  await provider.embed(['warm up']);
  const rssModel = process.memoryUsage().rss;

  const repository = new InMemorySearchRepository();
  const sink = [];
  const deps = buildSearchDeps({
    config: readSearchConfig({}),
    repository,
    embeddingProvider: provider,
    logger: new SearchLogger({ sink })
  });
  // load cached paragraph vectors produced by evaluate-search.js (same model, same texts)
  const cacheDir = path.join(ROOT, 'eval-data', 'cache');
  const file = fs.readdirSync(cacheDir).find((f) => f.startsWith('test-paragraphs-'));
  const buf = fs.readFileSync(path.join(cacheDir, file));
  const P = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
  data.paragraphs.forEach((p, i) => {
    const id = `64d${String(i).padStart(21, '0')}`;
    repository.addNote({
      id,
      userId: USER,
      subjectId: '64c0000000000000000000ee',
      title: p.article,
      extractedText: p.text
    });
    repository.chunks.set(id, [
      {
        chunkId: `${id}:0`,
        noteId: id,
        userId: USER,
        subjectId: '64c0000000000000000000ee',
        title: '',
        text: p.text,
        embedding: Array.from(P.subarray(i * 384, (i + 1) * 384)),
        modelVersion: provider.modelVersion
      }
    ]);
  });
  const rssData = process.memoryUsage().rss;
  const queries = shuffle(data.queries, mulberry32(7))
    .slice(0, N)
    .map((q) => q.forms.question);

  // warm the BM25 cache once (first search builds the per-user index)
  let t = Date.now();
  await deps.searchService.searchNotes({ userId: USER, input: { q: 'warm up' } });
  const firstSearchMs = Date.now() - t;

  const seq = [];
  for (const q of queries) {
    t = process.hrtime.bigint();
    const out = await deps.searchService.searchNotes({ userId: USER, input: { q } });
    seq.push(Number(process.hrtime.bigint() - t) / 1e6);
    if (!out.semanticUsed) throw new Error(`AI not used: ${out.degradedReason}`);
  }
  const kw = [];
  for (const q of queries.slice(0, 200)) {
    t = process.hrtime.bigint();
    await deps.searchService.searchNotes({ userId: USER, input: { q, mode: 'keyword' } });
    kw.push(Number(process.hrtime.bigint() - t) / 1e6);
  }
  // concurrency: CONC simultaneous requests, repeated 10 times
  const batches = [];
  let lost = 0;
  let degraded = 0;
  for (let b = 0; b < 10; b += 1) {
    const batch = queries.slice(b * CONC, (b + 1) * CONC);
    t = process.hrtime.bigint();
    const outs = await Promise.all(batch.map((q) => deps.searchService.searchNotes({ userId: USER, input: { q } })));
    batches.push(Number(process.hrtime.bigint() - t) / 1e6);
    lost += batch.length - outs.length;
    degraded += outs.filter((o) => o.degraded).length;
  }
  const timings = sink.filter((e) => e.event === 'search' && e.semanticUsed).map((e) => e.timings);
  const result = {
    n: N,
    corpus: { notes: data.paragraphs.length, chunks: data.paragraphs.length },
    smartMode: {
      p50: pct(seq, 50),
      p95: pct(seq, 95),
      p99: pct(seq, 99),
      max: Math.max(...seq),
      within800ms: seq.filter((x) => x <= 800).length / seq.length
    },
    keywordMode: { n: kw.length, p50: pct(kw, 50), p95: pct(kw, 95) },
    stageP50: {
      lexicalMs: pct(
        timings.map((x) => x.lexicalMs),
        50
      ),
      embedMs: pct(
        timings.map((x) => x.embedMs),
        50
      ),
      vectorMs: pct(
        timings.map((x) => x.vectorMs),
        50
      )
    },
    firstSearchMs,
    concurrency: {
      simultaneous: CONC,
      batches: 10,
      batchP50ms: pct(batches, 50),
      batchMaxMs: Math.max(...batches),
      lost,
      degradedUnderLoad: degraded,
      logLines: sink.filter((e) => e.event === 'search').length
    },
    memoryMB: {
      start: Math.round(rss0 / 1e6),
      afterModel: Math.round(rssModel / 1e6),
      afterData: Math.round(rssData / 1e6),
      end: Math.round(process.memoryUsage().rss / 1e6)
    },
    apiCost: 'none: local model on the MateAI server (no per-request fee)'
  };
  fs.writeFileSync(path.join(ROOT, 'reports', 'eval', 'perf.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
})();

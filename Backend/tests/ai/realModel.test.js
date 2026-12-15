// Group F – AI-specific tests with the REAL local model (all-MiniLM-L6-v2). Run: npm run test:ai
// Uses Node's built-in test runner (node:test): under Jest the ONNX runtime fails (defect D-02).
// Measured values are written to reports/ai-tests.json so the report quotes real numbers.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { LocalMiniLMAdapter } = require('../../services/embeddings/localMiniLMAdapter');
const { buildTestDeps } = require('../helpers/buildTestDeps');
const { USER_A } = require('../fixtures/demoNotes');

const report = {};
const modelDir = path.join(__dirname, '..', '..', 'ai-models');
let deps;

const search = (q) => deps.searchService.searchNotes({ userId: USER_A, input: { q } });
const top = (out) => out.results[0]?.noteId || out.needsReview[0]?.noteId || null;

before(async () => {
  deps = await buildTestDeps({ provider: new LocalMiniLMAdapter({ modelDir }), env: { SEARCH_AI_TIMEOUT_MS: '5000' } });
});

// D-02 regression: these tests are meaningless if the model did not load, so check that first.
test('precondition: every note with text was embedded by the real model', () => {
  const statuses = [...deps.repository.notes.values()].map((n) => n.indexStatus);
  assert.equal(statuses.filter((s) => s === 'indexed').length, 6);
  assert.deepEqual(
    deps.sink.filter((e) => e.event === 'index_error'),
    []
  );
});

after(() => {
  const out = path.join(__dirname, '..', '..', '..', 'reports', 'ai-tests.json');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(report, null, 2));
});

test('TC-26 consistency across 10 repeated runs (same input, same settings)', async () => {
  const provider = deps.searchService.provider;
  const vectors = [];
  const rankings = new Set();
  for (let i = 0; i < 10; i += 1) {
    vectors.push((await provider.embed(['why do processes get stuck waiting forever'])).vectors[0]);
    rankings.add(
      JSON.stringify(
        (await search('why do processes get stuck waiting forever')).results.map((r) => [
          r.noteId,
          r.matchType,
          r.confidence
        ])
      )
    );
  }
  const maxDiff = Math.max(...vectors.map((v) => Math.max(...v.map((x, j) => Math.abs(x - vectors[0][j])))));
  report.TC26 = { runs: 10, distinctRankings: rankings.size, maxAbsVectorDifference: maxDiff };
  assert.equal(rankings.size, 1);
  assert.ok(maxDiff < 1e-6);
});

test('TC-27 sensitivity to small input changes (spelling, spacing, case, word order)', async () => {
  const base = 'why do processes get stuck waiting forever';
  const variants = {
    typo: 'why do proceses get stuk waiting forever',
    spacing: '  why   do processes get stuck   waiting forever ',
    upper: 'WHY DO PROCESSES GET STUCK WAITING FOREVER',
    order: 'processes waiting forever, why do they get stuck',
    synonym: 'why do programs hang waiting forever'
  };
  const baseTop = top(await search(base));
  const outcome = {};
  for (const [name, q] of Object.entries(variants)) {
    const out = await search(q);
    outcome[name] = {
      top1: top(out),
      sameTop1: top(out) === baseTop,
      top1Match: out.results[0]?.matchType || null,
      top1Meaning: out.results[0]?.meaningScore ? Number(out.results[0].meaningScore.toFixed(3)) : null,
      semanticUsed: out.semanticUsed
    };
  }
  report.TC27 = { baseTop1: baseTop, variants: outcome };
  assert.ok(Object.values(outcome).every((o) => o.semanticUsed));
  // Acceptance rule: spacing and case must not change anything; others are recorded.
  assert.equal(outcome.spacing.sameTop1, true);
  assert.equal(outcome.upper.sameTop1, true);
});

test('TC-28 boundary and rare inputs with the real model -> result or review, never a crash', async () => {
  const cases = {
    oneChar: 'a',
    max300: 'deadlock '.repeat(33).slice(0, 300),
    urdu: 'ڈیڈ لاک کیا ہے',
    codeLike: 'C++ (pointers',
    numbersOnly: '35202 1234567',
    rareTopic: 'photosynthesis in plants'
  };
  const outcome = {};
  for (const [name, q] of Object.entries(cases)) {
    const out = await search(q);
    outcome[name] = {
      results: out.results.length,
      review: out.needsReview.length,
      top: out.results[0] ? `${out.results[0].matchType}/${out.results[0].confidence}` : null,
      degradedReason: out.degradedReason
    };
    assert.ok(Array.isArray(out.results));
    assert.equal(out.semanticUsed, true);
  }
  report.TC28 = outcome;
  // An unrelated topic must not produce a confident AI answer
  assert.ok(outcome.rareTopic.top === null || !outcome.rareTopic.top.endsWith('/high'));
});

test('Paraphrase without shared words is found by meaning (the reason the AI exists)', async () => {
  const out = await search('programs hang because each one holds something the other needs');
  report.paraphrase = out.results.concat(out.needsReview).map((r) => ({
    noteId: r.noteId,
    matchType: r.matchType,
    confidence: r.confidence,
    meaning: r.meaningScore && Number(r.meaningScore.toFixed(3))
  }));
  const ids = report.paraphrase.map((r) => r.noteId);
  assert.equal(out.semanticUsed, true);
  assert.ok(ids.includes('64d000000000000000000001'));
});

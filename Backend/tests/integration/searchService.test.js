// Integration tests across SearchService, retrievers, adapters, validator, repository and logger.
// Groups B (IT), C (IT), D, E (failure injection), F (TC-28, TC-30), G (TC-32)
const { buildTestDeps } = require('../helpers/buildTestDeps');
const { MockEmbeddingAdapter } = require('../../services/embeddings/mockEmbeddingAdapter');
const { EmbeddingProvider } = require('../../services/embeddings/embeddingProvider');
const { SearchService, CircuitBreaker } = require('../../services/search/searchService');
const { USER_A, USER_B, notes } = require('../fixtures/demoNotes');

const DIM = 64;
const unit = (i) => Array.from({ length: DIM }, (_, j) => (j === i ? 1 : 0));

/** Adapter that returns a query vector whose cosine with unit(0) is exactly `score`. */
class ScriptedAdapter extends EmbeddingProvider {
  constructor(score, host = 'local') {
    super({ modelVersion: 'scripted:64', dimensions: DIM, host });
    this.score = score;
    this.received = [];
  }

  async embed(texts) {
    this.received.push(...texts);
    const v = new Array(DIM).fill(0);
    v[0] = this.score;
    v[1] = Math.sqrt(1 - this.score * this.score);
    return { vectors: texts.map(() => v), modelVersion: this.modelVersion, dimensions: DIM };
  }
}

const scriptedDeps = async (score, extraEnv = {}) => {
  const provider = new ScriptedAdapter(score);
  const deps = await buildTestDeps({ provider, seed: false, env: extraEnv });
  const note = {
    id: '64d0000000000000000000aa',
    userId: USER_A,
    subjectId: '64c000000000000000000001',
    title: 'Hidden',
    extractedText: 'zzz'
  };
  deps.repository.addNote(note);
  await deps.repository.replaceChunks(note.id, [
    {
      chunkId: `${note.id}:0`,
      noteId: note.id,
      userId: USER_A,
      subjectId: note.subjectId,
      title: 'Hidden',
      text: 'zzz',
      embedding: unit(0),
      modelVersion: 'scripted:64'
    }
  ]);
  return { deps, provider, note };
};

const search = (deps, q, extra = {}) => deps.searchService.searchNotes({ userId: USER_A, input: { q, ...extra } });

describe('Group B/C/D – integration', () => {
  test('TC-07 AI output that breaks a business rule (foreign user chunk) is blocked and logged', async () => {
    const deps = await buildTestDeps();
    // corrupt the vector store: make a user-B chunk look like it belongs to user A for the vector search only
    const original = deps.searchService.semantic.retrieve.bind(deps.searchService.semantic);
    deps.searchService.semantic.retrieve = async (args) => {
      const hits = await original(args);
      return [
        { ...hits[0], chunkId: '64d000000000000000000007:0', noteId: '64d000000000000000000007', userId: USER_B },
        ...hits
      ];
    };
    const out = await search(deps, 'deadlock');
    expect(out.degradedReason).toBe('rule_violation');
    expect(out.results.map((r) => r.noteId)).not.toContain('64d000000000000000000007');
    expect(out.results.every((r) => r.matchType === 'keyword')).toBe(true);
    expect(deps.sink.find((e) => e.event === 'security' && e.type === 'ai_rule_violation')).toBeTruthy();
  });

  test('TC-08 core workflow runs without the AI component (feature flag OFF)', async () => {
    const provider = new MockEmbeddingAdapter();
    const deps = await buildTestDeps({ provider, env: { SEARCH_SEMANTIC_ENABLED: 'false' } });
    const callsBefore = provider.calls;
    const out = await search(deps, 'deadlock');
    expect(provider.calls).toBe(callsBefore);
    expect(out.semanticUsed).toBe(false);
    expect(out.degradedReason).toBe('flag_off');
    expect(out.results[0].noteId).toBe('64d000000000000000000001');
  });

  test('TC-10 provider can be swapped by configuration only (model_version changes in the log)', async () => {
    const a = await buildTestDeps({ provider: new MockEmbeddingAdapter({ modelVersion: 'provider-A:64' }) });
    const b = await buildTestDeps({ provider: new MockEmbeddingAdapter({ modelVersion: 'provider-B:64' }) });
    const outA = await search(a, 'deadlock');
    const outB = await search(b, 'deadlock');
    expect(outA.semanticUsed && outB.semanticUsed).toBe(true);
    expect(a.sink.at(-1).modelVersion).toBe('provider-A:64');
    expect(b.sink.at(-1).modelVersion).toBe('provider-B:64');
    expect(outA.results.map((r) => r.noteId)).toEqual(outB.results.map((r) => r.noteId));
  });

  test('TC-12 (rrf mode) result above the review threshold (+0.05) is accepted automatically', async () => {
    const { deps, note } = await scriptedDeps(0.45 + 0.05, { SEARCH_FUSION: 'rrf' });
    const out = await search(deps, 'why do processes get stuck');
    expect(out.results.map((r) => r.noteId)).toEqual([note.id]);
    expect(out.results[0]).toMatchObject({ matchType: 'meaning', confidence: 'medium' });
    expect(out.needsReview).toHaveLength(0);
  });

  test('TC-12b (suggest mode, default) the same meaning-only result is only suggested, never auto-accepted', async () => {
    const { deps, note } = await scriptedDeps(0.45 + 0.05);
    expect(deps.config.fusion).toBe('suggest');
    const out = await search(deps, 'why do processes get stuck');
    expect(out.results).toHaveLength(0);
    expect(out.needsReview.map((r) => r.noteId)).toEqual([note.id]);
    expect(out.needsReview[0]).toMatchObject({ matchType: 'meaning', confidence: 'medium' });
  });

  test('suggest mode: main list order is exactly the BM25 order', async () => {
    const deps = await buildTestDeps();
    const query = 'processes waiting resource';
    const lexical = await deps.searchService.lexical.retrieve({ userId: USER_A, query, limit: 50 });
    const out = await search(deps, query);
    expect(out.results.map((r) => r.noteId)).toEqual([...new Set(lexical.map((h) => h.noteId))].slice(0, 20));
  });

  test('TC-13 low-confidence result (threshold - 0.05) goes to human review, not the main list', async () => {
    const { deps, note } = await scriptedDeps(0.45 - 0.05);
    const out = await search(deps, 'why do processes get stuck');
    expect(out.results).toHaveLength(0);
    expect(out.needsReview.map((r) => r.noteId)).toEqual([note.id]);
    expect(out.needsReview[0].confidence).toBe('low');
  });

  test('TC-14 / TC-21 timeout triggers the fallback and is logged', async () => {
    const deps = await buildTestDeps({
      provider: new MockEmbeddingAdapter({ delayMs: 2000 }),
      indexWith: new MockEmbeddingAdapter(),
      env: { SEARCH_AI_TIMEOUT_MS: '100' }
    });
    const t0 = Date.now();
    const out = await search(deps, 'deadlock');
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(out).toMatchObject({ degraded: true, degradedReason: 'timeout', semanticUsed: false });
    expect(out.results.length).toBeGreaterThan(0);
    expect(deps.sink.at(-1)).toMatchObject({ degradedReason: 'timeout', aiError: 'AI_TIMEOUT' });
  });

  test('TC-16 AI result is stored with its metadata (SearchLog record)', async () => {
    const deps = await buildTestDeps();
    const out = await search(deps, 'deadlock');
    const stored = await deps.repository.findSearchLog(out.requestId);
    expect(stored).toMatchObject({ modelVersion: 'mock-hash:64', mode: 'smart', semanticUsed: true });
    expect(stored.ts).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(stored.results[0]).toEqual(
      expect.objectContaining({
        noteId: expect.any(String),
        matchType: expect.any(String),
        confidence: expect.any(String)
      })
    );
  });

  test('TC-17 logging is complete and safe (no raw query, no secrets, no note text)', async () => {
    process.env.GEMINI_API_KEY = 'AIzaSyFAKEKEYFORTEST1234567890'; // pragma: allowlist secret (fake test value / public checksum)
    const deps = await buildTestDeps();
    await search(deps, 'deadlock razi@example.com');
    const line = JSON.stringify(deps.sink.at(-1));
    ['requestId', 'queryHash', 'latencyMs', 'modelVersion', 'results'].forEach((k) => expect(line).toContain(k));
    expect(line).not.toContain('razi@example.com');
    expect(line).not.toContain('deadlock');
    expect(line).not.toContain('AIzaSy');
    expect(line).not.toContain('Coffman');
    delete process.env.GEMINI_API_KEY;
  });

  test('TC-19 existing records are unchanged by AI processing', async () => {
    const deps = await buildTestDeps();
    const before = JSON.stringify([...deps.repository.notes.values()].map(({ indexedAt: _ignored, ...n }) => n));
    await search(deps, 'deadlock');
    await search(deps, 'page fault');
    const after = JSON.stringify([...deps.repository.notes.values()].map(({ indexedAt: _ignored, ...n }) => n));
    expect(after).toBe(before);
  });
});

describe('Regression tests for defects found in Assignment 3', () => {
  test('D-01 a keyword hit whose meaning score is below the floor is NOT labelled "both/high"', async () => {
    const { deps, note } = await scriptedDeps(0.2); // cosine 0.2 < floor 0.35
    await deps.repository.replaceChunks(note.id, [
      {
        chunkId: `${note.id}:0`,
        noteId: note.id,
        userId: USER_A,
        subjectId: note.subjectId,
        title: 'Hidden',
        text: 'processes swapping pages',
        embedding: unit(0),
        modelVersion: 'scripted:64'
      }
    ]);
    const out = await search(deps, 'processes');
    expect(out.results).toHaveLength(1);
    expect(out.results[0]).toMatchObject({ matchType: 'keyword', confidence: 'rule' });
  });

  test('D-01 keyword + weak-but-valid meaning (between floor 0.35 and review threshold 0.45) is "both/medium"', async () => {
    const { deps, note } = await scriptedDeps(0.4);
    await deps.repository.replaceChunks(note.id, [
      {
        chunkId: `${note.id}:0`,
        noteId: note.id,
        userId: USER_A,
        subjectId: note.subjectId,
        title: 'Hidden',
        text: 'processes swapping pages',
        embedding: unit(0),
        modelVersion: 'scripted:64'
      }
    ]);
    const out = await search(deps, 'processes');
    expect(out.results[0]).toMatchObject({ matchType: 'both', confidence: 'medium' });
  });
});

describe('Group E – failure injection', () => {
  test('TC-20 model/API unavailable -> keyword fallback, logged, system usable; circuit opens after 3 failures', async () => {
    const provider = new MockEmbeddingAdapter({ behaviour: 'error' });
    const deps = await buildTestDeps({ provider, indexWith: new MockEmbeddingAdapter() });
    for (let i = 0; i < 3; i += 1) {
      const out = await search(deps, 'deadlock');
      expect(out).toMatchObject({ degraded: true, degradedReason: 'provider_error' });
      expect(out.results[0].noteId).toBe('64d000000000000000000001');
    }
    const callsAfter3 = provider.calls;
    const out4 = await search(deps, 'deadlock');
    expect(out4.degradedReason).toBe('circuit_open');
    expect(provider.calls).toBe(callsAfter3); // AI not called while the breaker is open
  });

  test('TC-22 incomplete input sent directly to the service is rejected by the 2nd validation layer; no model call', async () => {
    const provider = new MockEmbeddingAdapter();
    const deps = await buildTestDeps({ provider });
    const calls = provider.calls;
    await expect(deps.searchService.searchNotes({ userId: USER_A, input: { type: 'notes' } })).rejects.toMatchObject({
      errorCode: 'VALIDATION_ERROR'
    });
    await expect(deps.searchService.searchNotes({ userId: 'not-an-id', input: { q: 'x' } })).rejects.toMatchObject({
      errorCode: 'INVALID_USER'
    });
    expect(provider.calls).toBe(calls);
  });

  test('TC-23 output that violates a business rule (impossible score) is blocked and flagged', async () => {
    const deps = await buildTestDeps();
    deps.searchService.semantic.retrieve = async () => [
      {
        chunkId: '64d000000000000000000002:0',
        noteId: '64d000000000000000000002',
        userId: USER_A,
        score: 42,
        rank: 1,
        source: 'meaning',
        modelVersion: 'mock-hash:64'
      }
    ];
    const out = await search(deps, 'deadlock');
    expect(out.degradedReason).toBe('rule_violation');
    expect(deps.sink.find((e) => e.event === 'security').violations[0].rule).toBe('score_range');
  });

  test('TC-24 sensitive data is masked before a call to an EXTERNAL provider and the attempt is logged', async () => {
    const provider = new ScriptedAdapter(0.9, 'generativelanguage.googleapis.com');
    const deps = await buildTestDeps({ provider, seed: false });
    const note = {
      id: '64d0000000000000000000bb',
      userId: USER_A,
      subjectId: '64c000000000000000000001',
      title: 'n',
      extractedText: 'q'
    };
    deps.repository.addNote(note);
    await deps.repository.replaceChunks(note.id, [
      {
        chunkId: `${note.id}:0`,
        noteId: note.id,
        userId: USER_A,
        subjectId: note.subjectId,
        text: 'q',
        embedding: unit(0),
        modelVersion: 'scripted:64'
      }
    ]);
    await search(deps, 'email razi@example.com about paging');
    expect(provider.received).toEqual(['email [EMAIL] about paging']);
    expect(deps.sink.at(-1).maskedFields).toEqual(['email']);
  });

  test('TC-25 invalid credentials -> handled, fallback used, key not in logs', async () => {
    process.env.GEMINI_API_KEY = 'AIzaWRONGKEY0000000000000000'; // pragma: allowlist secret (fake test value / public checksum)
    const deps = await buildTestDeps({
      provider: new MockEmbeddingAdapter({ behaviour: 'auth' }),
      indexWith: new MockEmbeddingAdapter()
    });
    const out = await search(deps, 'deadlock');
    expect(out).toMatchObject({ degraded: true, degradedReason: 'provider_error' });
    expect(deps.sink.at(-1).aiError).toBe('AI_AUTH_FAILED');
    expect(JSON.stringify(deps.sink)).not.toContain('AIzaWRONGKEY');
    delete process.env.GEMINI_API_KEY;
  });

  test.each(['empty', 'malformed', 'wrong_dimension', 'nan'])(
    'TC-11 (IT) malformed provider output "%s" -> fallback, no crash',
    async (behaviour) => {
      const deps = await buildTestDeps({
        provider: new MockEmbeddingAdapter({ behaviour }),
        indexWith: new MockEmbeddingAdapter()
      });
      const out = await search(deps, 'deadlock');
      expect(out).toMatchObject({ degraded: true, degradedReason: 'malformed_output' });
      expect(out.results.length).toBeGreaterThan(0);
    }
  );
});

describe('Group F/G – AI-specific behaviour (mock) and load', () => {
  test('TC-28 boundary and rare inputs: very short, very long, unusual wording -> result or review, no crash', async () => {
    const deps = await buildTestDeps();
    const queries = ['a', 'x'.repeat(300), '¿qué es un interbloqueo?', '!!!', 'C++ (pointers', '35202-1234567-1'];
    for (const q of queries) {
      const out = await search(deps, q);
      expect(Array.isArray(out.results)).toBe(true);
      expect(Array.isArray(out.needsReview)).toBe(true);
    }
  });

  test('TC-30 not enough data: new user with no notes -> traditional (keyword) path, no meaningless prediction', async () => {
    const deps = await buildTestDeps({ seed: false });
    const out = await search(deps, 'deadlock');
    expect(out).toMatchObject({ results: [], needsReview: [], semanticUsed: false, degradedReason: 'no_vectors' });
  });

  test('a failed-extraction note is still found by its title (keyword), never by meaning', async () => {
    const deps = await buildTestDeps();
    const out = await search(deps, 'whiteboard photo');
    expect(out.results[0]).toMatchObject({ noteId: '64d000000000000000000006', matchType: 'keyword' });
  });

  test('embedding job fails at upload -> note marked failed, still found by keyword, error logged', async () => {
    const deps = await buildTestDeps({ indexWith: new MockEmbeddingAdapter({ behaviour: 'error' }) });
    const statuses = [...deps.repository.notes.values()].map((n) => n.indexStatus);
    expect(statuses.filter((x) => x === 'failed')).toHaveLength(7);
    expect(deps.sink.filter((e) => e.event === 'index_error')).toHaveLength(6);
    const out = await search(deps, 'deadlock');
    expect(out).toMatchObject({ semanticUsed: false, degradedReason: 'no_vectors' });
    expect(out.results[0].noteId).toBe('64d000000000000000000001');
  });

  test('provider factory builds each configured adapter and rejects unknown names', () => {
    const { createEmbeddingProvider } = require('../../services/embeddings/providerFactory');
    const { readSearchConfig } = require('../../config/search.config');
    expect(createEmbeddingProvider(readSearchConfig({ EMBEDDING_PROVIDER: 'local' })).modelVersion).toBe(
      'all-MiniLM-L6-v2:384'
    );
    expect(createEmbeddingProvider(readSearchConfig({ EMBEDDING_PROVIDER: 'gemini' })).host).toBe(
      'generativelanguage.googleapis.com'
    );
    expect(() => createEmbeddingProvider(readSearchConfig({ EMBEDDING_PROVIDER: 'openai' }))).toThrow(
      'Unknown EMBEDDING_PROVIDER'
    );
  });

  test('user opt-out and keyword mode never call the AI', async () => {
    const provider = new MockEmbeddingAdapter();
    const deps = await buildTestDeps({ provider });
    const calls = provider.calls;
    const a = await deps.searchService.searchNotes({
      userId: USER_A,
      input: { q: 'deadlock' },
      userPrefs: { semanticSearchEnabled: false }
    });
    const b = await search(deps, 'deadlock', { mode: 'keyword' });
    expect([a.degradedReason, b.degradedReason]).toEqual(['user_opt_out', 'user_keyword_mode']);
    expect(a.degraded || b.degraded).toBe(false);
    expect(provider.calls).toBe(calls);
  });

  test('cross-user isolation: user A never receives user B notes (R10)', async () => {
    const deps = await buildTestDeps();
    const out = await search(deps, 'PRIVATE deadlock waiting forever processes stuck');
    const ids = [...out.results, ...out.needsReview].map((r) => r.noteId);
    expect(ids).not.toContain('64d000000000000000000007');
    expect(ids).toContain('64d000000000000000000001');
  });

  test('TC-32 concurrent users: 50 simultaneous searches, no lost or duplicated results', async () => {
    const deps = await buildTestDeps();
    const queries = Array.from(
      { length: 50 },
      (_, i) => ['deadlock', 'page fault', 'round robin', 'normal form', 'two-phase locking'][i % 5]
    );
    const outs = await Promise.all(queries.map((q) => search(deps, q)));
    expect(outs).toHaveLength(50);
    expect(new Set(outs.map((o) => o.requestId)).size).toBe(50);
    outs.forEach((o) => {
      const ids = o.results.map((r) => r.noteId);
      expect(new Set(ids).size).toBe(ids.length);
      expect(o.results.length).toBeGreaterThan(0);
    });
    expect(deps.repository.searchLogs).toHaveLength(50);
  });

  test('circuit breaker closes again after the cooldown', () => {
    let now = 0;
    const breaker = new CircuitBreaker({ failureLimit: 2, cooldownMs: 100, now: () => now });
    breaker.recordFailure();
    breaker.recordFailure();
    expect(breaker.isOpen()).toBe(true);
    now = 150;
    expect(breaker.isOpen()).toBe(false);
    breaker.recordSuccess();
    expect(breaker.failures).toBe(0);
  });

  test('SearchService is constructed only from injected collaborators (no vendor import)', () => {
    const source = require('fs').readFileSync(require.resolve('../../services/search/searchService.js'), 'utf8');
    expect(source).not.toMatch(/transformers|googleapis|mongoose/);
    expect(SearchService.length).toBe(1);
    expect(notes).toHaveLength(7);
  });
});

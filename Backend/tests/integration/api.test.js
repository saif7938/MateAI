// HTTP-level tests through the real Express app (app.js), real JWT middleware and routes.
// TC-15 (API part), TC-18, TC-34, TC-36 (API part), legacy rollback switch.
process.env.JWT_ACCESS_SECRET = 'test-only-secret'; // pragma: allowlist secret (fake test value / public checksum)
process.env.NODE_ENV = 'test';

const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../../app');
const { setSearchDeps } = require('../../services/search');
const { buildTestDeps } = require('../helpers/buildTestDeps');
const { MockEmbeddingAdapter } = require('../../services/embeddings/mockEmbeddingAdapter');
const { USER_A, USER_B } = require('../fixtures/demoNotes');

const token = (userId) =>
  `Bearer ${jwt.sign({ userId, email: 'test@example.com' }, process.env.JWT_ACCESS_SECRET, { expiresIn: '5m' })}`;

describe('API – /search', () => {
  let deps;
  beforeEach(async () => {
    deps = await buildTestDeps({ env: { SEARCH_TEAM_USER_IDS: USER_B } });
    setSearchDeps(deps);
  });

  test('TC-15 (API) complete operation: input -> validation -> rules -> AI -> storage -> labelled result', async () => {
    const res = await request(app)
      .get('/api/v1/search')
      .query({ q: 'deadlock', type: 'notes' })
      .set('Authorization', token(USER_A));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ engine: 'hybrid', semanticUsed: true, degraded: false });
    expect(res.body.results.notes[0]).toMatchObject({
      title: 'Deadlocks – Lecture 7',
      subjectName: 'Operating Systems'
    });
    expect(['Keyword match', 'Meaning match', 'Keyword + meaning']).toContain(res.body.results.notes[0].matchLabel);
    expect(res.body.searchId).toBe(deps.repository.searchLogs.at(-1).requestId);
  });

  test('request without a token is rejected before any search code runs', async () => {
    const res = await request(app).get('/search').query({ q: 'deadlock' });
    expect(res.status).toBe(401);
    expect(deps.repository.searchLogs).toHaveLength(0);
  });

  test('TC-02 (API) missing q returns 400 naming the field; AI not called', async () => {
    const res = await request(app).get('/search').set('Authorization', token(USER_A));
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ errorCode: 'VALIDATION_ERROR', details: { field: 'q' } });
    expect(deps.repository.searchLogs).toHaveLength(0);
  });

  test('TC-18 human review decision is saved as feedback (accept one, correct another)', async () => {
    const search = await request(app)
      .get('/search')
      .query({ q: 'deadlock', type: 'notes' })
      .set('Authorization', token(USER_A));
    const [first, second] = search.body.results.notes;
    const accept = await request(app)
      .post('/search/feedback')
      .set('Authorization', token(USER_A))
      .send({ searchId: search.body.searchId, noteId: first.id, verdict: 'helpful' });
    const correct = await request(app).post('/search/feedback').set('Authorization', token(USER_A)).send({
      searchId: search.body.searchId,
      noteId: second.id,
      verdict: 'better_note_exists',
      comment: 'Lecture 7 is <b>better</b>'
    });
    expect(accept.status).toBe(201);
    expect(correct.status).toBe(201);
    expect(deps.repository.feedback.map((f) => [f.verdict, f.userId])).toEqual([
      ['helpful', USER_A],
      ['better_note_exists', USER_A]
    ]);
    expect(deps.repository.feedback[1].comment).toBe('Lecture 7 is better');
    expect(deps.repository.feedback[1].createdAt).toBeTruthy();
  });

  test("feedback for another user's search or an unknown verdict is refused", async () => {
    const search = await request(app).get('/search').query({ q: 'deadlock' }).set('Authorization', token(USER_A));
    const other = await request(app)
      .post('/search/feedback')
      .set('Authorization', token(USER_B))
      .send({ searchId: search.body.searchId, noteId: search.body.results.notes[0].id, verdict: 'helpful' });
    const bad = await request(app)
      .post('/search/feedback')
      .set('Authorization', token(USER_A))
      .send({ searchId: search.body.searchId, noteId: search.body.results.notes[0].id, verdict: 'love_it' });
    expect(other.status).toBe(404);
    expect(bad.status).toBe(400);
  });

  test('TC-34 access control: non-team user cannot open AI logs; attempt is logged', async () => {
    const denied = await request(app).get('/search/logs').set('Authorization', token(USER_A));
    expect(denied.status).toBe(403);
    expect(deps.sink.find((e) => e.type === 'access_denied')).toMatchObject({ userId: USER_A });
    const allowed = await request(app).get('/search/logs').set('Authorization', token(USER_B));
    expect(allowed.status).toBe(200);
  });

  test('TC-36 (API) fallback state carries a clear notice and results still arrive', async () => {
    deps = await buildTestDeps({
      provider: new MockEmbeddingAdapter({ behaviour: 'error' }),
      indexWith: new MockEmbeddingAdapter()
    });
    setSearchDeps(deps);
    const res = await request(app).get('/search').query({ q: 'deadlock' }).set('Authorization', token(USER_A));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ degraded: true, degradedReason: 'provider_error' });
    expect(res.body.notice).toMatch(/keyword results/);
    expect(res.body.results.notes.length).toBeGreaterThan(0);
  });

  test('rollback switch SEARCH_ENGINE=legacy uses the original regex path', async () => {
    deps = await buildTestDeps({ env: { SEARCH_ENGINE: 'legacy' } });
    setSearchDeps(deps);
    const res = await request(app).get('/search').query({ q: 'deadlock' }).set('Authorization', token(USER_A));
    expect(res.body.engine).toBe('legacy');
    expect(res.body.results.notes[0].id).toBe('legacy-note');
  });
});

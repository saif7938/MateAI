// Group B (unit part) + deterministic components: BM25, fusion, confidence policy, chunker
const { Bm25Index } = require('../../services/search/bm25');
const { reciprocalRankFusion, bestChunkPerNote } = require('../../services/search/rankFusion');
const { classify } = require('../../services/search/confidencePolicy');
const { finalize, validateSemanticHits } = require('../../services/search/resultValidator');
const { chunkText } = require('../../services/search/chunker');
const { tokenize, hashQuery, makeExcerpt } = require('../../services/search/textUtils');
const { readSearchConfig } = require('../../config/search.config');

const config = readSearchConfig({});
const docs = [
  { id: 'd1', text: 'deadlock occurs when processes wait for resources in a circular wait' },
  { id: 'd2', text: 'round robin scheduling uses a time quantum' },
  { id: 'd3', text: 'deadlock prevention and deadlock avoidance with the bankers algorithm' }
];

describe('Group B – deterministic business rules', () => {
  test('TC-06 rules give the same output for the same input (10 runs)', () => {
    const outputs = new Set();
    for (let i = 0; i < 10; i += 1) {
      const index = new Bm25Index(docs);
      const fused = reciprocalRankFusion([
        index.search('deadlock waiting processes').map((h, r) => ({
          chunkId: h.doc.id,
          noteId: h.doc.id,
          userId: 'u',
          rank: r + 1,
          score: h.score,
          source: 'keyword'
        }))
      ]);
      outputs.add(JSON.stringify(fused));
    }
    expect(outputs.size).toBe(1);
  });

  test('BM25 ranks the document with more matching terms first and ignores stop words', () => {
    const results = new Bm25Index(docs).search('what is deadlock avoidance');
    expect(results[0].doc.id).toBe('d3');
    expect(results.map((r) => r.doc.id)).not.toContain('d2');
    expect(tokenize('What is THE deadlock?')).toEqual(['deadlock']);
  });

  test('RRF combines two lists with 1/(k+rank) and keeps the best chunk per note', () => {
    const fused = reciprocalRankFusion(
      [
        [{ chunkId: 'a:0', noteId: 'a', userId: 'u', rank: 1, score: 5, source: 'keyword' }],
        [
          { chunkId: 'b:0', noteId: 'b', userId: 'u', rank: 1, score: 0.7, source: 'meaning' },
          { chunkId: 'a:0', noteId: 'a', userId: 'u', rank: 2, score: 0.5, source: 'meaning' }
        ]
      ],
      60
    );
    expect(fused[0].chunkId).toBe('a:0');
    expect(fused[0].fusedScore).toBeCloseTo(1 / 61 + 1 / 62, 10);
    const perNote = bestChunkPerNote([...fused, { ...fused[0], chunkId: 'a:1' }]);
    expect(perNote).toHaveLength(2);
  });

  test('TC-29 confidence exactly at the threshold follows the documented rule (medium, every time)', () => {
    const labels = new Set();
    for (let i = 0; i < 10; i += 1) {
      labels.add(JSON.stringify(classify({ keywordScore: null, meaningScore: config.reviewThreshold }, config)));
    }
    expect([...labels]).toEqual([JSON.stringify({ matchType: 'meaning', confidence: 'medium', route: 'main' })]);
    expect(classify({ keywordScore: null, meaningScore: config.scoreFloor }, config).route).toBe('review');
    expect(classify({ keywordScore: null, meaningScore: config.scoreFloor - 0.0001 }, config).route).toBe('drop');
    expect(classify({ keywordScore: null, meaningScore: config.highThreshold }, config).confidence).toBe('high');
    expect(classify({ keywordScore: 3, meaningScore: 0.1 }, config).matchType).toBe('both');
    expect(classify({ keywordScore: 3, meaningScore: null }, config)).toEqual({
      matchType: 'keyword',
      confidence: 'rule',
      route: 'main'
    });
  });

  test('finalize enforces ownership, de-duplication and the 20-result limit', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      noteId: `n${i}`,
      chunkId: `n${i}:0`,
      userId: 'u1',
      keywordScore: 1,
      meaningScore: null
    }));
    const withBad = [
      { noteId: 'x', chunkId: 'x:0', userId: 'intruder', keywordScore: 9, meaningScore: null },
      ...many,
      many[0]
    ];
    const out = finalize(withBad, { userId: 'u1', config });
    expect(out.results).toHaveLength(20);
    expect(out.results.every((r) => r.userId === 'u1')).toBe(true);
    expect(out.dropped).toEqual({ foreign: 1, belowFloor: 0, duplicate: 1 });
  });

  test('validateSemanticHits flags ownership, score range and model mismatch', () => {
    const v = validateSemanticHits(
      [
        { chunkId: 'a', noteId: 'n', userId: 'other', score: 0.5, modelVersion: 'm' },
        { chunkId: 'b', noteId: 'n', userId: 'u', score: 7, modelVersion: 'm' },
        { chunkId: 'c', noteId: 'n', userId: 'u', score: 0.4, modelVersion: 'z' }
      ],
      { userId: 'u', modelVersion: 'm' }
    );
    expect(v.map((x) => x.rule)).toEqual(['ownership', 'score_range', 'model_version']);
  });

  test('chunker splits long text with overlap and keeps short text whole', () => {
    expect(chunkText('short note')).toEqual(['short note']);
    const long = Array.from({ length: 60 }, (_, i) => `Sentence number ${i} talks about paging.`).join(' ');
    const chunks = chunkText(long, { size: 800, overlap: 100 });
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.every((c) => c.length <= 800)).toBe(true);
    expect(chunkText('')).toEqual([]);
  });

  test('query hash is stable and does not contain the query', () => {
    expect(hashQuery(' Deadlock ')).toBe(hashQuery('deadlock'));
    expect(hashQuery('deadlock')).toMatch(/^[a-f0-9]{64}$/);
  });

  test('excerpt is built around the first query term, also for multi-word queries', () => {
    const text = `${'filler '.repeat(40)}the banker's algorithm avoids deadlock ${'end '.repeat(40)}`;
    expect(makeExcerpt(text, 'how does deadlock avoidance work')).toContain('deadlock');
  });
});

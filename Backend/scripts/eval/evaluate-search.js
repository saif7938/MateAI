/**
 * Full-scale evaluation (Assignment 3, Q4). Compares, on the SAME queries:
 *   M1 legacy   – current MateAI rule: escaped case-insensitive substring, date order, top 20
 *   M2 bm25     – keyword BM25 (services/search/bm25.js, the deterministic core)
 *   M7 dense    – all-MiniLM-L6-v2 cosine search (the AI component alone)
 *   M8 rrf      – BM25 + dense, reciprocal rank fusion, no filtering
 *   M9 deployed – exactly what SearchService returns: dense candidates below the floor
 *                 removed, RRF, confidence policy; low-confidence meaning-only hits go to
 *                 the review list (not counted in the main ranking)
 *   M10 suggest – investigated variant: BM25 top 20 keep their order; up to 5 meaning-only
 *                 hits (>= floor, not already in the BM25 list) shown in a separate
 *                 "possible matches" section. Main-list metrics equal BM25 by construction;
 *                 we report how often the correct passage is found in main OR suggestions.
 *
 *   node scripts/eval/evaluate-search.js --set test|validation [--k 60] [--floor 0.3 --review 0.45 --high 0.6]
 *
 * Writes reports/eval/<set>-results.json and reports/eval/<set>-per-query.csv.
 * Everything is seeded (42); run twice to check reproducibility (TC-39).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { Bm25Index } = require('../../services/search/bm25');
const { reciprocalRankFusion, bestChunkPerNote, keywordFirst } = require('../../services/search/rankFusion');
const { finalize } = require('../../services/search/resultValidator');
const { readSearchConfig } = require('../../config/search.config');
const { LocalMiniLMAdapter } = require('../../services/embeddings/localMiniLMAdapter');
const { mulberry32, shuffle } = require('./random');

const ROOT = path.join(__dirname, '..', '..', '..');
const DATA = path.join(ROOT, 'eval-data');
const OUT = path.join(ROOT, 'reports', 'eval');
const FORMS = ['question', 'keyword', 'keywords3', 'typo'];
const TOP = 20;
const CANDIDATES = 50;
const USER = '64b0000000000000000000ee';

const readVersion = (pkg) =>
  JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'node_modules', pkg, 'package.json'), 'utf8')).version;

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};

const setName = arg('set', 'test');
const baseConfig = readSearchConfig({});
const config = {
  ...baseConfig,
  rrfK: Number(arg('k', baseConfig.rrfK)),
  scoreFloor: Number(arg('floor', baseConfig.scoreFloor)),
  reviewThreshold: Number(arg('review', baseConfig.reviewThreshold)),
  highThreshold: Number(arg('high', baseConfig.highThreshold)),
  maxResults: TOP,
  maxReviewItems: 5
};

// ---------- embeddings with a content-addressed cache ----------
const embedAll = async (adapter, texts, cacheName) => {
  const key = crypto
    .createHash('sha256')
    .update(adapter.modelVersion)
    .update(texts.join('\u0001'))
    .digest('hex')
    .slice(0, 16);
  const file = path.join(DATA, 'cache', `${cacheName}-${key}.f32`);
  if (fs.existsSync(file)) {
    const buf = fs.readFileSync(file);
    return { matrix: new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4), cached: true, ms: 0 };
  }
  const t0 = Date.now();
  const matrix = new Float32Array(texts.length * 384);
  for (let i = 0; i < texts.length; i += 64) {
    const { vectors } = await adapter.embed(texts.slice(i, i + 64));
    vectors.forEach((v, j) => matrix.set(v, (i + j) * 384));
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(matrix.buffer));
  return { matrix, cached: false, ms: Date.now() - t0 };
};

// ---------- retrieval methods ----------
const topK = (scores, k) => {
  const idx = Array.from(scores.keys());
  idx.sort((a, b) => scores[b] - scores[a] || a - b);
  return idx.slice(0, k);
};

const denseSearch = (P, n, qv, k) => {
  const scores = new Float32Array(n);
  for (let p = 0; p < n; p += 1) {
    let s = 0;
    const off = p * 384;
    for (let d = 0; d < 384; d += 1) s += qv[d] * P[off + d];
    scores[p] = s;
  }
  return topK(scores, k).map((p, r) => ({ p, score: scores[p], rank: r + 1 }));
};

const toHit = (pid, rank, score, source) => ({ chunkId: pid, noteId: pid, userId: USER, rank, score, source });

// M9: SearchService with SEARCH_FUSION=rrf (the Assignment 1 design)
const deployed = (bm25Hits, denseHits) => {
  const meaning = denseHits.filter((h) => h.score >= config.scoreFloor);
  const fused = reciprocalRankFusion([bm25Hits, meaning], config.rrfK);
  return finalize(bestChunkPerNote(fused), { userId: USER, config: { ...config, fusion: 'rrf' } });
};

// M10: SearchService with SEARCH_FUSION=suggest (the Assignment 3 decision)
const suggestMode = (bm25Hits, denseHits) => {
  const meaning = denseHits.filter((h) => h.score >= config.scoreFloor);
  return finalize(bestChunkPerNote(keywordFirst(bm25Hits, meaning)), {
    userId: USER,
    config: { ...config, fusion: 'suggest' }
  });
};

const questionRow = ({ q, qv, P, bHits, dHits, out, ranks, dr }) => {
  const off = Number(q.gold.slice(1)) * 384;
  let goldCos = 0;
  for (let d = 0; d < 384; d += 1) goldCos += qv[d] * P[off + d];
  const top = out.results[0];
  return {
    qid: q.qid,
    qword: q.qword,
    overlap: q.overlap,
    article: q.article,
    gold: q.gold,
    goldCos: Number(goldCos.toFixed(4)),
    top1Dense: dHits[0].chunkId,
    top1DenseCos: Number(dHits[0].score.toFixed(4)),
    top1Bm25: bHits[0] ? bHits[0].chunkId : '',
    top1Deployed: top ? top.chunkId : '',
    top1DeployedType: top ? `${top.matchType}/${top.confidence}` : '',
    rank_legacy: ranks.legacy.question.at(-1),
    rank_bm25: ranks.bm25.question.at(-1),
    rank_dense: ranks.dense.question.at(-1),
    rank_rrf: ranks.rrf.question.at(-1),
    rank_deployed: dr
  };
};

const rankOf = (list, gold) => {
  const i = list.indexOf(gold);
  return i < 0 ? null : i + 1;
};

// ---------- metrics ----------
const summarize = (ranks) => {
  const n = ranks.length;
  const at = (k) => ranks.filter((r) => r !== null && r <= k).length / n;
  const mrr = ranks.reduce((s, r) => s + (r !== null && r <= TOP ? 1 / r : 0), 0) / n;
  return { n, R1: at(1), R5: at(5), R20: at(20), MRR20: mrr };
};

const percentile = (values, p) => {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};

const pairedBootstrap = (a, b, iters = 1000, seed = 42) => {
  const rand = mulberry32(seed);
  const rr = (r) => (r !== null && r <= TOP ? 1 / r : 0);
  const n = a.length;
  const diffs = [];
  for (let it = 0; it < iters; it += 1) {
    let s = 0;
    for (let i = 0; i < n; i += 1) {
      const j = Math.floor(rand() * n);
      s += rr(b[j]) - rr(a[j]);
    }
    diffs.push(s / n);
  }
  const mean = a.reduce((s, _x, i) => s + rr(b[i]) - rr(a[i]), 0) / n;
  return { meanDiff: mean, ci95: [percentile(diffs, 2.5), percentile(diffs, 97.5)] };
};

(async () => {
  const data = JSON.parse(fs.readFileSync(path.join(DATA, `${setName}.json`), 'utf8'));
  const { paragraphs, queries } = data;
  const n = paragraphs.length;
  const pids = paragraphs.map((p) => p.id);
  const adapter = new LocalMiniLMAdapter({ modelDir: path.join(__dirname, '..', '..', 'ai-models') });
  const rssBefore = process.memoryUsage().rss;

  const P = await embedAll(
    adapter,
    paragraphs.map((p) => p.text),
    `${setName}-paragraphs`
  );
  const qEmb = {};
  for (const form of FORMS)
    qEmb[form] = await embedAll(
      adapter,
      queries.map((q) => q.forms[form]),
      `${setName}-q-${form}`
    );
  const t0 = Date.now();
  const bm25 = new Bm25Index(paragraphs.map((p) => ({ id: p.id, text: p.text })));
  const bm25BuildMs = Date.now() - t0;

  // legacy: simulated updatedAt order (seeded), as in Assignment 1
  const legacyOrder = shuffle(
    paragraphs.map((_p, i) => i),
    mulberry32(42)
  );
  const lowerTexts = paragraphs.map((p) => p.text.toLowerCase());

  const methods = ['legacy', 'bm25', 'dense', 'rrf', 'deployed', 'suggest'];
  const ranks = {};
  const times = {};
  const extra = { deployedReviewOnly: {}, deployedZero: {}, legacyZero: {}, matchTypes: {}, suggest: {} };
  methods.forEach((m) => {
    ranks[m] = {};
    times[m] = {};
    FORMS.forEach((f) => {
      ranks[m][f] = [];
      times[m][f] = [];
    });
  });
  const perQuery = [];
  const dim = 384;

  for (const form of FORMS) {
    extra.deployedReviewOnly[form] = 0;
    extra.deployedZero[form] = 0;
    extra.legacyZero[form] = 0;
    extra.matchTypes[form] = { keyword: 0, meaning: 0, both: 0 };
    extra.suggest[form] = { foundInMain: 0, foundOnlyInSuggestions: 0, avgSuggestions: 0 };
    queries.forEach((q, qi) => {
      const text = q.forms[form];
      const gold = q.gold;

      let t = process.hrtime.bigint();
      const needle = text.toLowerCase();
      const legacyHits = [];
      if (needle) {
        for (const i of legacyOrder) {
          if (lowerTexts[i].includes(needle)) legacyHits.push(pids[i]);
          if (legacyHits.length === TOP) break;
        }
      }
      times.legacy[form].push(Number(process.hrtime.bigint() - t) / 1e6);
      if (!legacyHits.length) extra.legacyZero[form] += 1;
      ranks.legacy[form].push(rankOf(legacyHits, gold));

      t = process.hrtime.bigint();
      const bHits = bm25.search(text, CANDIDATES).map((h, r) => toHit(h.doc.id, r + 1, h.score, 'keyword'));
      times.bm25[form].push(Number(process.hrtime.bigint() - t) / 1e6);
      ranks.bm25[form].push(
        rankOf(
          bHits.slice(0, TOP).map((h) => h.chunkId),
          gold
        )
      );

      t = process.hrtime.bigint();
      const qv = qEmb[form].matrix.subarray(qi * dim, (qi + 1) * dim);
      const dHits = denseSearch(P.matrix, n, qv, CANDIDATES).map((h) => toHit(pids[h.p], h.rank, h.score, 'meaning'));
      times.dense[form].push(Number(process.hrtime.bigint() - t) / 1e6);
      ranks.dense[form].push(
        rankOf(
          dHits.slice(0, TOP).map((h) => h.chunkId),
          gold
        )
      );

      t = process.hrtime.bigint();
      const fused = reciprocalRankFusion([bHits, dHits], config.rrfK);
      times.rrf[form].push(Number(process.hrtime.bigint() - t) / 1e6);
      ranks.rrf[form].push(
        rankOf(
          fused.slice(0, TOP).map((h) => h.chunkId),
          gold
        )
      );

      t = process.hrtime.bigint();
      const out = deployed(bHits, dHits);
      times.deployed[form].push(Number(process.hrtime.bigint() - t) / 1e6);
      const main = out.results.map((h) => h.chunkId);
      const dr = rankOf(main, gold);
      ranks.deployed[form].push(dr);
      if (!main.length) extra.deployedZero[form] += 1;
      if (dr === null && out.needsReview.some((h) => h.chunkId === gold)) extra.deployedReviewOnly[form] += 1;
      if (out.results[0]) extra.matchTypes[form][out.results[0].matchType] += 1;

      t = process.hrtime.bigint();
      const sug = suggestMode(bHits, dHits);
      times.suggest[form].push(Number(process.hrtime.bigint() - t) / 1e6);
      const sr = rankOf(
        sug.results.map((h) => h.chunkId),
        gold
      );
      ranks.suggest[form].push(sr);
      extra.suggest[form].avgSuggestions += sug.needsReview.length / queries.length;
      if (sr !== null) extra.suggest[form].foundInMain += 1;
      else if (sug.needsReview.some((h) => h.chunkId === gold)) extra.suggest[form].foundOnlyInSuggestions += 1;

      if (form === 'question') perQuery.push(questionRow({ q, qv, P: P.matrix, bHits, dHits, out, ranks, dr }));
    });
  }

  // ---------- aggregate ----------
  const overall = {};
  methods.forEach((m) => {
    overall[m] = {};
    FORMS.forEach((f) => {
      overall[m][f] = {
        ...summarize(ranks[m][f]),
        p50ms: percentile(times[m][f], 50),
        p95ms: percentile(times[m][f], 95)
      };
    });
  });
  const groupBy = (keyFn) => {
    const groups = {};
    queries.forEach((q, i) => {
      const key = keyFn(q);
      if (!groups[key]) groups[key] = [];
      groups[key].push(i);
    });
    const out = {};
    Object.entries(groups).forEach(([key, idx]) => {
      out[key] = {};
      methods.forEach((m) => {
        out[key][m] = summarize(idx.map((i) => ranks[m].question[i]));
      });
    });
    return out;
  };
  const results = {
    set: setName,
    source: data.source,
    seed: data.seed,
    paragraphs: n,
    queries: queries.length,
    config: {
      rrfK: config.rrfK,
      scoreFloor: config.scoreFloor,
      reviewThreshold: config.reviewThreshold,
      highThreshold: config.highThreshold,
      top: TOP,
      candidates: CANDIDATES
    },
    versions: {
      node: process.version,
      model: adapter.modelVersion,
      transformersJs: readVersion('@huggingface/transformers'),
      onnxruntimeNode: readVersion('onnxruntime-node'),
      cpu: `${os.cpus()[0].model} x${os.cpus().length}`
    },
    embedding: {
      paragraphsMs: P.ms,
      paragraphsCached: P.cached,
      queriesMs: Object.fromEntries(FORMS.map((f) => [f, qEmb[f].ms])),
      matrixBytes: P.matrix.byteLength,
      rssMB: { beforeModel: Math.round(rssBefore / 1e6), afterAll: Math.round(process.memoryUsage().rss / 1e6) }
    },
    bm25BuildMs,
    overall,
    byOverlap: groupBy((q) => (q.overlap < 0.5 ? 'low (<50%)' : 'high (>=50%)')),
    byQuestionWord: groupBy((q) => q.qword),
    extra,
    bootstrap: {
      question: {
        deployedVsBm25: pairedBootstrap(ranks.bm25.question, ranks.deployed.question),
        rrfVsBm25: pairedBootstrap(ranks.bm25.question, ranks.rrf.question),
        suggestVsBm25: pairedBootstrap(ranks.bm25.question, ranks.suggest.question),
        denseVsBm25: pairedBootstrap(ranks.bm25.question, ranks.dense.question)
      },
      typo: { deployedVsBm25: pairedBootstrap(ranks.bm25.typo, ranks.deployed.typo) },
      keyword: { deployedVsBm25: pairedBootstrap(ranks.bm25.keyword, ranks.deployed.keyword) }
    },
    goldCosine: {
      p05: percentile(
        perQuery.map((r) => r.goldCos),
        5
      ),
      p25: percentile(
        perQuery.map((r) => r.goldCos),
        25
      ),
      p50: percentile(
        perQuery.map((r) => r.goldCos),
        50
      )
    }
  };
  // precision of the dense top-1 by cosine band (used to set review/high thresholds on validation)
  const bands = [0.2, 0.3, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7];
  results.denseTop1PrecisionAtOrAbove = Object.fromEntries(
    bands.map((b) => {
      const rows = perQuery.filter((r) => r.top1DenseCos >= b);
      return [
        b,
        {
          n: rows.length,
          precision: rows.length ? rows.filter((r) => r.top1Dense === r.gold).length / rows.length : null
        }
      ];
    })
  );

  fs.mkdirSync(OUT, { recursive: true });
  const stamp = arg('tag', '');
  fs.writeFileSync(path.join(OUT, `${setName}${stamp}-results.json`), JSON.stringify(results, null, 2));
  const cols = Object.keys(perQuery[0]);
  fs.writeFileSync(
    path.join(OUT, `${setName}${stamp}-per-query.csv`),
    [cols.join(','), ...perQuery.map((r) => cols.map((c) => JSON.stringify(r[c] ?? '')).join(','))].join('\n')
  );
  const fmt = (o) =>
    `R@1 ${o.R1.toFixed(3)}  R@5 ${o.R5.toFixed(3)}  R@20 ${o.R20.toFixed(3)}  MRR@20 ${o.MRR20.toFixed(3)}  p50 ${o.p50ms.toFixed(2)}ms p95 ${o.p95ms.toFixed(2)}ms`;
  FORMS.forEach((f) => {
    console.log(`\n== ${setName} / ${f} (n=${queries.length})`);
    methods.forEach((m) => console.log(`${m.padEnd(9)} ${fmt(overall[m][f])}`));
  });
  console.log('\nbootstrap (question):', JSON.stringify(results.bootstrap.question));
  console.log('gold cosine percentiles:', JSON.stringify(results.goldCosine));
  console.log('dense top-1 precision:', JSON.stringify(results.denseTop1PrecisionAtOrAbove));
  console.log('embedding:', JSON.stringify(results.embedding));
})();

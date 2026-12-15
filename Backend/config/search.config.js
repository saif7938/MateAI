/**
 * Search configuration (Assignment 3 prototype).
 *
 * Every tunable value of the AI-augmented search lives here and is read from
 * environment variables, so no value (and no secret) is hard-coded in the
 * business modules. Secrets such as GEMINI_API_KEY are only read inside the
 * provider adapter and are never logged.
 */
const path = require('path');

const toBool = (value, fallback) => {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
};

const toNumber = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const toList = (value, fallback) => {
  if (!value) return fallback;
  return String(value)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
};

const readSearchConfig = (env = process.env) => ({
  // 'hybrid' = new SearchService; 'legacy' = original regex controller (rollback switch)
  engine: env.SEARCH_ENGINE || 'hybrid',

  // Feature flag for the AI (semantic) part. Lexical search always runs.
  semanticEnabled: toBool(env.SEARCH_SEMANTIC_ENABLED, true),

  // Which EmbeddingProvider adapter to use: local | gemini | mock
  provider: env.EMBEDDING_PROVIDER || 'local',
  localModelDir: env.EMBEDDING_MODEL_DIR || path.join(__dirname, '..', 'ai-models'),
  localModelName: env.EMBEDDING_MODEL || 'all-MiniLM-L6-v2',
  geminiModel: env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001',
  geminiBaseUrl: env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta',

  // Hosts that note text may be sent to (R9). Checked when the adapter is created.
  providerAllowList: toList(env.EMBEDDING_PROVIDER_ALLOWLIST, ['local', 'generativelanguage.googleapis.com']),

  // Time budget for the AI call (R5, R7)
  aiTimeoutMs: toNumber(env.SEARCH_AI_TIMEOUT_MS, 800),

  // Circuit breaker: skip the AI after N consecutive failures for cooldownMs
  breakerFailureLimit: toNumber(env.SEARCH_BREAKER_FAILURES, 3),
  breakerCooldownMs: toNumber(env.SEARCH_BREAKER_COOLDOWN_MS, 5 * 60 * 1000),

  // Confidence policy for meaning-only matches (R8). Set on the VALIDATION split (A3 Q4a):
  // floor = 5th percentile of the correct passage's cosine; review/high from the precision bands.
  scoreFloor: toNumber(env.SEARCH_SCORE_FLOOR, 0.35),
  reviewThreshold: toNumber(env.SEARCH_REVIEW_THRESHOLD, 0.45),
  highThreshold: toNumber(env.SEARCH_HIGH_THRESHOLD, 0.65),

  // Fusion strategy (A3 decision, Q4(d)):
  //  'suggest' = BM25 keeps the main ranking; meaning-only hits are shown only as "possible matches"
  //  'rrf'     = reciprocal rank fusion of BM25 and meaning lists (A1 design; failed the gate on SQuAD)
  fusion: ['suggest', 'rrf'].includes(env.SEARCH_FUSION) ? env.SEARCH_FUSION : 'suggest',

  // Fusion and limits
  rrfK: toNumber(env.SEARCH_RRF_K, 60),
  candidatesPerRetriever: toNumber(env.SEARCH_CANDIDATES, 50),
  maxResults: toNumber(env.SEARCH_MAX_RESULTS, 20),
  maxReviewItems: toNumber(env.SEARCH_MAX_REVIEW, 5),
  minQueryLength: 1,
  maxQueryLength: toNumber(env.SEARCH_MAX_QUERY_LENGTH, 300),

  // Chunking
  chunkSize: toNumber(env.SEARCH_CHUNK_SIZE, 800),
  chunkOverlap: toNumber(env.SEARCH_CHUNK_OVERLAP, 100),

  // Users allowed to read AI logs and the review queue (no role field exists in User)
  teamUserIds: toList(env.SEARCH_TEAM_USER_IDS, [])
});

module.exports = { readSearchConfig };

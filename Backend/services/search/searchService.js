/**
 * SearchService – orchestrates one note search (Assignment 1, Section 7.1):
 *
 *   validate input -> keyword (BM25) retrieval -> [AI: embed query + vector search,
 *   within a time budget] -> validate AI output -> rank fusion -> business rules
 *   (ownership, de-duplication, confidence, limits) -> log -> response
 *
 * The AI part is optional: if it is switched off, unavailable, slow, malformed
 * or breaks a rule, the service returns the keyword result with degraded=true.
 * It knows no vendor, schema or HTTP details; all collaborators are injected.
 */
const crypto = require('crypto');
const { validateSearchInput, isValidUserId } = require('./inputValidator');
const { reciprocalRankFusion, bestChunkPerNote, keywordFirst } = require('./rankFusion');
const { validateSemanticHits, finalize } = require('./resultValidator');
const { hashQuery } = require('./textUtils');
const { validateEmbeddingResult } = require('../embeddings/embeddingProvider');
const { maskSensitive } = require('../embeddings/providerGuard');
const { AppError } = require('../../middleware/errorHandler');

class CircuitBreaker {
  constructor({ failureLimit, cooldownMs, now = () => Date.now() }) {
    this.failureLimit = failureLimit;
    this.cooldownMs = cooldownMs;
    this.now = now;
    this.failures = 0;
    this.openedAt = null;
  }

  isOpen() {
    if (this.openedAt === null) return false;
    if (this.now() - this.openedAt >= this.cooldownMs) {
      this.openedAt = null; // half-open: allow one try
      this.failures = this.failureLimit - 1;
      return false;
    }
    return true;
  }

  recordSuccess() {
    this.failures = 0;
    this.openedAt = null;
  }

  recordFailure() {
    this.failures += 1;
    if (this.failures >= this.failureLimit) this.openedAt = this.now();
  }
}

// Error code -> fallback reason recorded in the log
const FALLBACK_REASON = { AI_TIMEOUT: 'timeout', AI_MALFORMED_OUTPUT: 'malformed_output' };
// Reasons that are the student's own choice: keyword results are expected, not "degraded"
const USER_CHOICES = ['user_keyword_mode', 'user_opt_out', 'flag_off'];

const round = (value) => (value === null || value === undefined ? null : Number(value.toFixed(4)));
const summarizeHit = (r) => ({
  noteId: String(r.noteId),
  chunkId: String(r.chunkId),
  matchType: r.matchType,
  confidence: r.confidence,
  meaningScore: round(r.meaningScore),
  keywordScore: round(r.keywordScore)
});

const withTimeout = (work, timeoutMs) => {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new AppError('AI step exceeded its time budget.', 504, 'AI_TIMEOUT', { timeoutMs }));
    }, timeoutMs);
  });
  return Promise.race([work(controller.signal), timeout]).finally(() => clearTimeout(timer));
};

class SearchService {
  constructor({ config, repository, lexicalRetriever, semanticRetriever, embeddingProvider, logger, breaker }) {
    this.config = config;
    this.repository = repository;
    this.lexical = lexicalRetriever;
    this.semantic = semanticRetriever;
    this.provider = embeddingProvider; // may be null when AI is not configured
    this.logger = logger;
    this.breaker =
      breaker || new CircuitBreaker({ failureLimit: config.breakerFailureLimit, cooldownMs: config.breakerCooldownMs });
  }

  /** Decide whether the AI step may run; returns null if yes, else the reason. */
  async semanticSkipReason({ userId, mode, userPrefs }) {
    if (!this.config.semanticEnabled) return 'flag_off';
    if (mode === 'keyword') return 'user_keyword_mode';
    if (userPrefs && userPrefs.semanticSearchEnabled === false) return 'user_opt_out';
    if (!this.provider) return 'provider_not_configured';
    if (this.breaker.isOpen()) return 'circuit_open';
    if (!(await this.semantic.hasVectors(userId, this.provider.modelVersion))) return 'no_vectors';
    return null;
  }

  async runSemantic({ userId, subjectId, query, timings }) {
    const started = Date.now();
    const outgoing = this.provider.host === 'local' ? { text: query, found: [] } : maskSensitive(query);
    const embedding = await withTimeout(
      (signal) => this.provider.embed([outgoing.text], { signal }),
      this.config.aiTimeoutMs
    );
    validateEmbeddingResult(embedding, 1, this.provider.dimensions);
    timings.embedMs = Date.now() - started;

    const vectorStarted = Date.now();
    const hits = await this.semantic.retrieve({
      userId,
      subjectId,
      queryVector: embedding.vectors[0],
      modelVersion: embedding.modelVersion,
      limit: this.config.candidatesPerRetriever
    });
    timings.vectorMs = Date.now() - vectorStarted;
    return { hits, modelVersion: embedding.modelVersion, maskedFields: outgoing.found };
  }

  /**
   * AI step with all its fallbacks. Never throws: returns the semantic hits it
   * may use, or an empty list and the reason the keyword result must be used.
   */
  async tryAiStep({ userId, subjectId, query, mode, userPrefs, timings }) {
    const empty = { hits: [], modelVersion: null, maskedFields: [], violations: [], aiError: null };
    const skipReason = await this.semanticSkipReason({ userId, mode, userPrefs });
    if (skipReason) return { ...empty, reason: skipReason };

    try {
      const semantic = await this.runSemantic({ userId, subjectId, query, timings });
      const violations = validateSemanticHits(semantic.hits, { userId, modelVersion: semantic.modelVersion });
      if (violations.length) {
        this.breaker.recordFailure();
        return { ...empty, modelVersion: semantic.modelVersion, violations, reason: 'rule_violation' };
      }
      this.breaker.recordSuccess();
      return {
        ...empty,
        // D-01 fix: a vector-search candidate below the score floor is not a meaning match
        hits: semantic.hits.filter((hit) => hit.score >= this.config.scoreFloor),
        modelVersion: semantic.modelVersion,
        maskedFields: semantic.maskedFields,
        reason: null
      };
    } catch (err) {
      this.breaker.recordFailure();
      return {
        ...empty,
        aiError: err.errorCode || err.name || 'AI_ERROR',
        reason: FALLBACK_REASON[err.errorCode] || 'provider_error'
      };
    }
  }

  writeLog({ requestId, userId, query, mode, ai, timings, latencyMs, outcome }) {
    const semanticUsed = !ai.reason;
    const log = this.logger.write({
      event: 'search',
      requestId,
      userId,
      queryHash: hashQuery(query),
      queryLength: query.length,
      mode,
      semanticUsed,
      degraded: !semanticUsed && !USER_CHOICES.includes(ai.reason),
      degradedReason: ai.reason,
      aiError: ai.aiError,
      modelVersion: ai.modelVersion || this.provider?.modelVersion || null,
      latencyMs,
      timings,
      maskedFields: ai.maskedFields,
      ruleViolations: ai.violations.length,
      dropped: outcome.dropped,
      results: outcome.results.map(summarizeHit),
      reviewCount: outcome.needsReview.length,
      reviewNoteIds: outcome.needsReview.map((r) => String(r.noteId))
    });
    if (ai.violations.length) {
      this.logger.write({ event: 'security', requestId, type: 'ai_rule_violation', violations: ai.violations });
    }
    return log;
  }

  /**
   * @param {object} params
   * @param {string} params.userId   from the verified JWT
   * @param {object} params.input    raw { q, type, subjectId, mode }
   * @param {object} [params.userPrefs] { semanticSearchEnabled }
   */
  async searchNotes({ userId, input, userPrefs = null }) {
    const requestId = crypto.randomUUID();
    const startedAt = Date.now();
    if (!isValidUserId(String(userId))) throw new AppError('Invalid user.', 401, 'INVALID_USER');
    const owner = String(userId);
    const { query, subjectId, mode } = validateSearchInput(input, this.config); // 2nd validation layer
    const timings = {};

    const lexicalStarted = Date.now();
    const keywordHits = await this.lexical.retrieve({
      userId: owner,
      subjectId,
      query,
      limit: this.config.candidatesPerRetriever
    });
    timings.lexicalMs = Date.now() - lexicalStarted;

    const ai = await this.tryAiStep({ userId: owner, subjectId, query, mode, userPrefs, timings });
    const fused =
      this.config.fusion === 'suggest'
        ? keywordFirst(keywordHits, ai.hits)
        : reciprocalRankFusion([keywordHits, ai.hits], this.config.rrfK);
    const outcome = finalize(bestChunkPerNote(fused), { userId: owner, config: this.config });

    const latencyMs = Date.now() - startedAt;
    const log = this.writeLog({ requestId, userId: owner, query, mode, ai, timings, latencyMs, outcome });
    if (this.repository.saveSearchLog) await this.repository.saveSearchLog(log);

    return {
      requestId,
      query,
      mode,
      semanticUsed: log.semanticUsed,
      degraded: log.degraded,
      degradedReason: ai.reason,
      modelVersion: log.modelVersion,
      latencyMs,
      results: outcome.results,
      needsReview: outcome.needsReview
    };
  }
}

module.exports = { SearchService, CircuitBreaker, withTimeout };

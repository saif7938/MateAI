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
const { reciprocalRankFusion, bestChunkPerNote } = require('./rankFusion');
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
      breaker ||
      new CircuitBreaker({ failureLimit: config.breakerFailureLimit, cooldownMs: config.breakerCooldownMs });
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
   * @param {object} params
   * @param {string} params.userId   from the verified JWT
   * @param {object} params.input    raw { q, type, subjectId, mode }
   * @param {object} [params.userPrefs] { semanticSearchEnabled }
   */
  async searchNotes({ userId, input, userPrefs = null }) {
    const requestId = crypto.randomUUID();
    const startedAt = Date.now();
    if (!isValidUserId(String(userId))) {
      throw new AppError('Invalid user.', 401, 'INVALID_USER');
    }
    const { query, subjectId, mode } = validateSearchInput(input, this.config); // 2nd validation layer
    const timings = {};

    const lexicalStarted = Date.now();
    const keywordHits = await this.lexical.retrieve({
      userId: String(userId),
      subjectId,
      query,
      limit: this.config.candidatesPerRetriever
    });
    timings.lexicalMs = Date.now() - lexicalStarted;

    let degradedReason = await this.semanticSkipReason({ userId: String(userId), mode, userPrefs });
    let semanticHits = [];
    let modelVersion = null;
    let maskedFields = [];
    let violations = [];
    let aiError = null;

    if (!degradedReason) {
      try {
        const semantic = await this.runSemantic({ userId: String(userId), subjectId, query, timings });
        modelVersion = semantic.modelVersion;
        maskedFields = semantic.maskedFields;
        violations = validateSemanticHits(semantic.hits, { userId: String(userId), modelVersion });
        if (violations.length) {
          degradedReason = 'rule_violation';
          this.breaker.recordFailure();
        } else {
          // D-01 fix: a vector-search candidate below the score floor is not a meaning match
          semanticHits = semantic.hits.filter((hit) => hit.score >= this.config.scoreFloor);
          this.breaker.recordSuccess();
        }
      } catch (err) {
        this.breaker.recordFailure();
        aiError = err.errorCode || err.name || 'AI_ERROR';
        degradedReason =
          err.errorCode === 'AI_TIMEOUT' ? 'timeout' : err.errorCode === 'AI_MALFORMED_OUTPUT' ? 'malformed_output' : 'provider_error';
      }
    }

    const fused = reciprocalRankFusion([keywordHits, semanticHits], this.config.rrfK);
    const { results, needsReview, dropped } = finalize(bestChunkPerNote(fused), {
      userId: String(userId),
      config: this.config
    });

    const latencyMs = Date.now() - startedAt;
    const semanticUsed = !degradedReason;
    const log = this.logger.write({
      event: 'search',
      requestId,
      userId: String(userId),
      queryHash: hashQuery(query),
      queryLength: query.length,
      mode,
      semanticUsed,
      degraded: semanticUsed ? false : !['user_keyword_mode', 'user_opt_out', 'flag_off'].includes(degradedReason),
      degradedReason,
      aiError,
      modelVersion: modelVersion || this.provider?.modelVersion || null,
      latencyMs,
      timings,
      maskedFields,
      ruleViolations: violations.length,
      dropped,
      results: results.map((r) => ({
        noteId: String(r.noteId),
        chunkId: String(r.chunkId),
        matchType: r.matchType,
        confidence: r.confidence,
        meaningScore: r.meaningScore === null ? null : Number(r.meaningScore.toFixed(4)),
        keywordScore: r.keywordScore === null ? null : Number(r.keywordScore.toFixed(4))
      })),
      reviewCount: needsReview.length,
      reviewNoteIds: needsReview.map((r) => String(r.noteId))
    });
    if (violations.length) {
      this.logger.write({ event: 'security', requestId, type: 'ai_rule_violation', violations });
    }
    if (this.repository.saveSearchLog) await this.repository.saveSearchLog(log);

    return {
      requestId,
      query,
      mode,
      semanticUsed,
      degraded: log.degraded,
      degradedReason,
      modelVersion: log.modelVersion,
      latencyMs,
      results,
      needsReview
    };
  }
}

module.exports = { SearchService, CircuitBreaker, withTimeout };

/**
 * ResultValidator – output validation AFTER the AI and fusion steps.
 *  - validateSemanticHits: rejects an AI result list that breaks a business
 *    rule (foreign userId, impossible score, unknown chunk, wrong model).
 *  - finalize: re-checks ownership, removes duplicates, applies the score
 *    floor through the confidence policy and the result limits (R8, R10).
 */
const { classify } = require('./confidencePolicy');

const validateSemanticHits = (hits, { userId, modelVersion }) => {
  const violations = [];
  hits.forEach((hit) => {
    if (String(hit.userId) !== String(userId)) violations.push({ rule: 'ownership', chunkId: hit.chunkId });
    if (!Number.isFinite(hit.score) || hit.score < -1.0001 || hit.score > 1.0001) {
      violations.push({ rule: 'score_range', chunkId: hit.chunkId });
    }
    if (!hit.noteId) violations.push({ rule: 'missing_note', chunkId: hit.chunkId });
    if (hit.modelVersion && hit.modelVersion !== modelVersion) {
      violations.push({ rule: 'model_version', chunkId: hit.chunkId });
    }
  });
  return violations;
};

const finalize = (noteHits, { userId, config }) => {
  const results = [];
  const needsReview = [];
  const dropped = { foreign: 0, belowFloor: 0, duplicate: 0 };
  const seen = new Set();

  noteHits.forEach((hit) => {
    if (String(hit.userId) !== String(userId)) {
      dropped.foreign += 1;
      return;
    }
    const key = String(hit.noteId);
    if (seen.has(key)) {
      dropped.duplicate += 1;
      return;
    }
    seen.add(key);
    const label = classify(hit, config);
    // 'suggest' strategy: a meaning-only hit never enters the main ranking, it is only suggested
    if (config.fusion === 'suggest' && label.matchType === 'meaning' && label.route === 'main') label.route = 'review';
    if (label.route === 'drop') {
      dropped.belowFloor += 1;
      return;
    }
    const item = { ...hit, matchType: label.matchType, confidence: label.confidence };
    if (label.route === 'review') needsReview.push(item);
    else results.push(item);
  });

  return {
    results: results.slice(0, config.maxResults),
    needsReview: needsReview.slice(0, config.maxReviewItems),
    dropped
  };
};

module.exports = { validateSemanticHits, finalize };

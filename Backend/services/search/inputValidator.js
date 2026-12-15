/**
 * Input validation that runs BEFORE any retriever or AI call (REQ-01, REQ-02).
 * It is used by the controller and again inside SearchService, so a request
 * that bypasses the HTTP layer is still checked (second validation layer).
 */
const { AppError } = require('../../middleware/errorHandler');

const SEARCH_TYPES = ['all', 'subjects', 'notes', 'summaries', 'quizzes', 'flashcards'];
const SEARCH_MODES = ['smart', 'keyword'];
const OBJECT_ID = /^[a-f0-9]{24}$/i;

const sanitizeQuery = (raw) =>
  String(raw)
    .replace(/<[^>]*>/g, ' ') // strip HTML/script tags
    .replace(/\p{Cc}/gu, ' ') // strip control characters (Unicode category Cc)
    .replace(/\s+/g, ' ')
    .trim();

/**
 * @returns {{ query, type, subjectId, mode }} cleaned values
 * @throws AppError(400, 'VALIDATION_ERROR') naming the bad field
 */
const fail = (message, details) => {
  throw new AppError(message, 400, 'VALIDATION_ERROR', details);
};

const checkQuery = (q, subjectId, config) => {
  if (q !== undefined && typeof q !== 'string') fail('Query "q" must be text.', { field: 'q', reason: 'type' });
  // reject very large payloads before doing any string work on them
  if (typeof q === 'string' && q.length > config.maxQueryLength * 4) {
    fail('Query "q" is too long.', { field: 'q', reason: 'max_length', max: config.maxQueryLength });
  }
  const query = typeof q === 'string' ? sanitizeQuery(q) : '';
  if (!query && !subjectId) fail('Query parameter "q" or "subjectId" is required.', { field: 'q', reason: 'missing' });
  if (query.length > config.maxQueryLength) {
    fail('Query "q" is too long.', { field: 'q', reason: 'max_length', max: config.maxQueryLength });
  }
  return query;
};

/**
 * @returns {{ query, type, subjectId, mode }} cleaned values
 * @throws AppError(400, 'VALIDATION_ERROR') naming the bad field
 */
const validateSearchInput = (input, config) => {
  if (input === null || typeof input !== 'object') fail('Search input must be an object.', { field: 'input' });
  const { q, type = 'all', subjectId = '', mode = 'smart' } = input;
  const query = checkQuery(q, subjectId, config);
  if (!SEARCH_TYPES.includes(type)) fail('Invalid search type.', { field: 'type', allowed: SEARCH_TYPES });
  if (!SEARCH_MODES.includes(mode)) fail('Invalid search mode.', { field: 'mode', allowed: SEARCH_MODES });
  if (subjectId && (typeof subjectId !== 'string' || !OBJECT_ID.test(subjectId))) {
    fail('Invalid subjectId.', { field: 'subjectId', reason: 'format' });
  }
  return { query, type, subjectId: subjectId || null, mode };
};

const isValidUserId = (userId) => typeof userId === 'string' && OBJECT_ID.test(userId);

module.exports = { SEARCH_TYPES, SEARCH_MODES, sanitizeQuery, validateSearchInput, isValidUserId };

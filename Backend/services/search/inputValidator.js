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
    .replace(/[\u0000-\u001f\u007f]/g, ' ') // strip control characters
    .replace(/\s+/g, ' ')
    .trim();

/**
 * @returns {{ query, type, subjectId, mode }} cleaned values
 * @throws AppError(400, 'VALIDATION_ERROR') naming the bad field
 */
const validateSearchInput = (input, config) => {
  if (input === null || typeof input !== 'object') {
    throw new AppError('Search input must be an object.', 400, 'VALIDATION_ERROR', { field: 'input' });
  }
  const { q, type = 'all', subjectId = '', mode = 'smart' } = input;

  if (q !== undefined && typeof q !== 'string') {
    throw new AppError('Query "q" must be text.', 400, 'VALIDATION_ERROR', { field: 'q', reason: 'type' });
  }
  if (typeof q === 'string' && q.length > config.maxQueryLength * 4) {
    throw new AppError('Query "q" is too long.', 400, 'VALIDATION_ERROR', {
      field: 'q',
      reason: 'max_length',
      max: config.maxQueryLength
    });
  }
  const query = typeof q === 'string' ? sanitizeQuery(q) : '';

  if (!query && !subjectId) {
    throw new AppError('Query parameter "q" or "subjectId" is required.', 400, 'VALIDATION_ERROR', {
      field: 'q',
      reason: 'missing'
    });
  }
  if (query.length > config.maxQueryLength) {
    throw new AppError('Query "q" is too long.', 400, 'VALIDATION_ERROR', {
      field: 'q',
      reason: 'max_length',
      max: config.maxQueryLength
    });
  }
  if (!SEARCH_TYPES.includes(type)) {
    throw new AppError('Invalid search type.', 400, 'VALIDATION_ERROR', { field: 'type', allowed: SEARCH_TYPES });
  }
  if (!SEARCH_MODES.includes(mode)) {
    throw new AppError('Invalid search mode.', 400, 'VALIDATION_ERROR', { field: 'mode', allowed: SEARCH_MODES });
  }
  if (subjectId && (typeof subjectId !== 'string' || !OBJECT_ID.test(subjectId))) {
    throw new AppError('Invalid subjectId.', 400, 'VALIDATION_ERROR', { field: 'subjectId', reason: 'format' });
  }
  return { query, type, subjectId: subjectId || null, mode };
};

const isValidUserId = (userId) => typeof userId === 'string' && OBJECT_ID.test(userId);

module.exports = { SEARCH_TYPES, SEARCH_MODES, sanitizeQuery, validateSearchInput, isValidUserId };

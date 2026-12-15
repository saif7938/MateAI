/**
 * GET  /search           – workspace search (Assignment 3: hybrid note search)
 * POST /search/feedback  – student's verdict on an AI result (human review)
 * GET  /search/logs      – AI search logs, project team only
 *
 * The response keeps the original shape { query, type, subjectId, results,
 * totalCount } so Search.jsx keeps working, and adds needsReview, degraded,
 * degradedReason and searchId. Notes go through SearchService; subjects,
 * summaries, quizzes and flashcards still use the unchanged legacy helpers.
 */
const { AppError } = require('../middleware/errorHandler');
const { getSearchDeps } = require('../services/search');
const { validateSearchInput } = require('../services/search/inputValidator');
const { makeExcerpt } = require('../services/search/textUtils');
const { VERDICTS } = require('../models/SearchFeedback.model');

const LABELS = { keyword: 'Keyword match', meaning: 'Meaning match', both: 'Keyword + meaning' };

const toNoteResult = (hit, note, chunk, query) => ({
  id: hit.noteId,
  type: 'note',
  title: note?.title || 'Note',
  subjectId: note?.subjectId?._id || note?.subjectId || hit.subjectId,
  subjectName: note?.subjectId?.name || note?.subjectName || 'Subject',
  fileUrl: note?.fileUrl,
  fileType: note?.fileType,
  status: note?.status,
  excerpt: makeExcerpt(chunk?.text || note?.extractedText || '', query),
  chunkId: hit.chunkId,
  matchType: hit.matchType,
  matchLabel: LABELS[hit.matchType],
  confidence: hit.confidence,
  aiGenerated: hit.matchType !== 'keyword',
  path: `/notes/${hit.noteId}`,
  updatedAt: note?.updatedAt
});

const runLegacySearch = async (legacy, { userId, query, type, subjectId, skipNotes = false }) => {
  const regex = query ? new RegExp(legacy.escapeRegex(query), 'i') : null;
  const results = legacy.emptyResults();
  const tasks = [];
  const want = (name) => type === 'all' || type === name;
  if (want('subjects')) tasks.push(legacy.searchSubjects({ userId, regex, query }).then((r) => { results.subjects = r; }));
  if (want('notes') && !skipNotes) tasks.push(legacy.searchNotes({ userId, subjectId, regex, query }).then((r) => { results.notes = r; }));
  if (want('summaries')) tasks.push(legacy.searchSummaries({ userId, subjectId, regex, query }).then((r) => { results.summaries = r; }));
  if (want('quizzes')) tasks.push(legacy.searchQuizzes({ userId, subjectId, regex, query }).then((r) => { results.quizzes = r; }));
  if (want('flashcards')) tasks.push(legacy.searchFlashcards({ userId, subjectId, query }).then((r) => { results.flashcards = r; }));
  await Promise.all(tasks);
  return results;
};

const searchContent = async (req, res, next) => {
  try {
    const { config, repository, searchService, legacy } = getSearchDeps();
    const input = validateSearchInput(req.query, config); // first validation layer
    const userId = String(req.user.userId);
    const { query, type, subjectId } = input;

    if (config.engine === 'legacy' || !query) {
      const results = await runLegacySearch(legacy, { userId, query, type, subjectId });
      return res.status(200).json({
        query,
        type,
        subjectId,
        engine: 'legacy',
        results,
        totalCount: legacy.countResults(results)
      });
    }

    // Other content types: unchanged legacy rules
    const results = await runLegacySearch(legacy, { userId, query, type, subjectId, skipNotes: true });
    let noteSearch = null;

    if (type === 'all' || type === 'notes') {
      const userPrefs = await repository.getUserPrefs(userId);
      noteSearch = await searchService.searchNotes({ userId, input: req.query, userPrefs });
      const all = [...noteSearch.results, ...noteSearch.needsReview];
      const notes = await repository.getNotesByIds(all.map((hit) => hit.noteId));
      const chunks = await repository.getChunksByIds(all.map((hit) => hit.chunkId));
      const noteById = new Map(notes.map((n) => [String(n._id || n.id), n]));
      const chunkById = new Map(chunks.map((c) => [String(c.chunkId), c]));
      const hydrate = (hit) => toNoteResult(hit, noteById.get(String(hit.noteId)), chunkById.get(String(hit.chunkId)), query);
      results.notes = noteSearch.results.map(hydrate);
      noteSearch.needsReview = noteSearch.needsReview.map(hydrate);
    }

    const totalCount = Object.values(results).reduce((sum, items) => sum + items.length, 0);
    return res.status(200).json({
      query,
      type,
      subjectId,
      engine: 'hybrid',
      searchId: noteSearch?.requestId || null,
      mode: noteSearch?.mode || input.mode,
      semanticUsed: noteSearch?.semanticUsed || false,
      degraded: noteSearch?.degraded || false,
      degradedReason: noteSearch?.degradedReason || null,
      notice: noteSearch?.degraded ? 'Meaning search is unavailable right now, so these are keyword results.' : null,
      results,
      needsReview: noteSearch?.needsReview || [],
      totalCount
    });
  } catch (err) {
    return next(err);
  }
};

const submitFeedback = async (req, res, next) => {
  try {
    const { repository } = getSearchDeps();
    const { searchId, noteId, verdict, comment = '' } = req.body || {};
    if (!VERDICTS.includes(verdict)) {
      throw new AppError('Invalid verdict.', 400, 'VALIDATION_ERROR', { field: 'verdict', allowed: VERDICTS });
    }
    if (typeof comment !== 'string' || comment.length > 500) {
      throw new AppError('Comment must be text of at most 500 characters.', 400, 'VALIDATION_ERROR', { field: 'comment' });
    }
    const log = await repository.findSearchLog(searchId);
    if (!log || String(log.userId) !== String(req.user.userId)) {
      throw new AppError('Search not found.', 404, 'NOT_FOUND');
    }
    const shown = new Set([...(log.results || []).map((r) => String(r.noteId)), ...(log.reviewNoteIds || [])]);
    if (!shown.has(String(noteId))) {
      throw new AppError('This note was not part of that search.', 400, 'VALIDATION_ERROR', { field: 'noteId' });
    }
    const saved = await repository.saveFeedback({
      requestId: searchId,
      userId: String(req.user.userId),
      noteId: String(noteId),
      verdict,
      comment: comment.replace(/<[^>]*>/g, '').trim()
    });
    return res.status(201).json({ success: true, feedback: saved });
  } catch (err) {
    return next(err);
  }
};

const requireTeam = (req, _res, next) => {
  const { config, logger } = getSearchDeps();
  if (!config.teamUserIds.includes(String(req.user?.userId))) {
    logger.write({ event: 'security', type: 'access_denied', route: req.originalUrl, userId: String(req.user?.userId) });
    return next(new AppError('You do not have access to search logs.', 403, 'FORBIDDEN'));
  }
  return next();
};

const listLogs = async (_req, res, next) => {
  try {
    const { repository } = getSearchDeps();
    return res.status(200).json({ logs: await repository.listSearchLogs(50) });
  } catch (err) {
    return next(err);
  }
};

module.exports = { searchContent, submitFeedback, requireTeam, listLogs };

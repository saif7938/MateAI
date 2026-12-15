/**
 * Legacy (traditional) search – the ORIGINAL MateAI search helpers, moved here
 * unchanged from controllers/search.controller.js (Assignment 3 refactoring).
 * They still serve subjects, summaries, quizzes and flashcards, and the whole
 * search when SEARCH_ENGINE=legacy (rollback switch).
 */
const Subject = require('../../models/Subject.model');
const Note = require('../../models/Note.model');
const Quiz = require('../../models/Quiz.model');
const FlashcardDeck = require('../../models/Flashcard.model');
const Summary = require('../../models/Summary.model');

const SEARCH_TYPES = ['all', 'subjects', 'notes', 'summaries', 'quizzes', 'flashcards'];

const escapeRegex = (value) => String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const includesQuery = (value, query) => {
  if (!query) return true;
  return String(value || '')
    .toLowerCase()
    .includes(query.toLowerCase());
};

const makeExcerpt = (value, query, maxLength = 180) => {
  const text = String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  if (!query) return text.slice(0, maxLength);

  const index = text.toLowerCase().indexOf(query.toLowerCase());
  if (index === -1) return text.slice(0, maxLength);

  const start = Math.max(0, index - 55);
  const end = Math.min(text.length, index + query.length + 115);
  const prefix = start > 0 ? '...' : '';
  const suffix = end < text.length ? '...' : '';
  return `${prefix}${text.slice(start, end)}${suffix}`;
};

const emptyResults = () => ({
  subjects: [],
  notes: [],
  summaries: [],
  quizzes: [],
  flashcards: []
});

const countResults = (results) => Object.values(results).reduce((total, items) => total + items.length, 0);

const searchSubjects = async ({ userId, regex, query }) => {
  const subjects = await Subject.find({
    userId,
    ...(query ? { name: regex } : {})
  })
    .sort('-updatedAt')
    .limit(12)
    .select('_id name description color createdAt updatedAt');

  return subjects.map((subject) => ({
    id: subject._id,
    type: 'subject',
    title: subject.name,
    excerpt: subject.description || 'Subject workspace',
    color: subject.color,
    path: `/subjects/${subject._id}`,
    createdAt: subject.createdAt,
    updatedAt: subject.updatedAt
  }));
};

const searchNotes = async ({ userId, subjectId, regex, query }) => {
  const filter = {
    userId,
    ...(subjectId ? { subjectId } : {}),
    ...(query
      ? {
          $or: [{ title: regex }, { originalName: regex }, { fileType: regex }, { extractedText: regex }]
        }
      : {})
  };

  const notes = await Note.find(filter)
    .populate('subjectId', 'name')
    .sort('-updatedAt')
    .limit(20)
    .select('_id subjectId title fileUrl fileType originalName extractedText status createdAt updatedAt');

  return notes.map((note) => ({
    id: note._id,
    type: 'note',
    title: note.title,
    subjectId: note.subjectId?._id || note.subjectId,
    subjectName: note.subjectId?.name || 'Subject',
    fileUrl: note.fileUrl,
    fileType: note.fileType,
    status: note.status,
    excerpt: makeExcerpt(note.extractedText || note.originalName || note.fileType, query),
    path: `/notes/${note._id}`,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt
  }));
};

const searchSummaries = async ({ userId, subjectId, regex, query }) => {
  const filter = {
    userId,
    ...(subjectId ? { subjectId } : {}),
    ...(query
      ? {
          $or: [
            { title: regex },
            { overview: regex },
            { keyPoints: regex },
            { revisionQuestions: regex },
            { 'importantTerms.term': regex },
            { 'importantTerms.definition': regex }
          ]
        }
      : {})
  };

  const summaries = await Summary.find(filter)
    .populate('subjectId', 'name')
    .populate('noteId', 'title')
    .sort('-updatedAt')
    .limit(20);

  return summaries.map((summary) => ({
    id: summary._id,
    type: 'summary',
    title: summary.title,
    subjectId: summary.subjectId?._id || summary.subjectId,
    subjectName: summary.subjectId?.name || 'Subject',
    noteId: summary.noteId?._id || summary.noteId,
    noteTitle: summary.noteId?.title || '',
    excerpt: makeExcerpt(
      [summary.overview, ...(summary.keyPoints || []), ...(summary.revisionQuestions || [])].join(' '),
      query
    ),
    path: '/summaries',
    createdAt: summary.createdAt,
    updatedAt: summary.updatedAt
  }));
};

const searchQuizzes = async ({ userId, subjectId, regex, query }) => {
  const filter = {
    userId,
    ...(subjectId ? { subjectId } : {}),
    ...(query
      ? {
          $or: [{ title: regex }, { 'questions.question': regex }, { 'questions.explanation': regex }]
        }
      : {})
  };

  const quizzes = await Quiz.find(filter)
    .populate('subjectId', 'name')
    .sort('-updatedAt')
    .limit(20)
    .select('_id subjectId title questions submitted createdAt updatedAt');

  return quizzes.map((quiz) => {
    const matchedQuestion = (quiz.questions || []).find(
      (question) => includesQuery(question.question, query) || includesQuery(question.explanation, query)
    );

    return {
      id: quiz._id,
      type: 'quiz',
      title: quiz.title,
      subjectId: quiz.subjectId?._id || quiz.subjectId,
      subjectName: quiz.subjectId?.name || 'Subject',
      excerpt: makeExcerpt(matchedQuestion?.question || `${quiz.questions.length} question quiz`, query),
      submitted: quiz.submitted,
      path: `/quiz/${quiz.subjectId?._id || quiz.subjectId}`,
      createdAt: quiz.createdAt,
      updatedAt: quiz.updatedAt
    };
  });
};

const searchFlashcards = async ({ userId, subjectId, query }) => {
  const decks = await FlashcardDeck.find({
    userId,
    ...(subjectId ? { subjectId } : {})
  })
    .populate('subjectId', 'name')
    .sort('-updatedAt')
    .limit(30);

  const matches = [];
  decks.forEach((deck) => {
    deck.cards.forEach((card) => {
      if (!includesQuery(`${card.front} ${card.back}`, query)) return;

      matches.push({
        id: card._id,
        deckId: deck._id,
        type: 'flashcard',
        title: card.front,
        subjectId: deck.subjectId?._id || deck.subjectId,
        subjectName: deck.subjectId?.name || 'Subject',
        excerpt: makeExcerpt(card.back, query),
        status: card.status,
        path: `/flashcards/${deck.subjectId?._id || deck.subjectId}`,
        createdAt: deck.createdAt,
        updatedAt: card.updatedAt
      });
    });
  });

  return matches.slice(0, 30);
};

module.exports = {
  SEARCH_TYPES,
  escapeRegex,
  makeExcerpt,
  emptyResults,
  countResults,
  searchSubjects,
  searchNotes,
  searchSummaries,
  searchQuizzes,
  searchFlashcards
};

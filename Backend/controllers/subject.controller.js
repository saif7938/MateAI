const Subject = require('../models/Subject.model');
const NoteChunk = require('../models/NoteChunk.model');
const Note    = require('../models/Note.model');
const ChatSession = require('../models/ChatSession.model');
const FlashcardDeck = require('../models/Flashcard.model');
const Quiz = require('../models/Quiz.model');
const QuizAttempt = require('../models/QuizAttempt.model');
const Summary = require('../models/Summary.model');
const { AppError } = require('../middleware/errorHandler');

const getSubjectStatsPayload = async (subject) => {
  const [notesCount, readyNotesCount, summariesCount, quizzes, quizAttempts, flashcardDecks] = await Promise.all([
    Note.countDocuments({ userId: subject.userId, subjectId: subject._id }),
    Note.countDocuments({ userId: subject.userId, subjectId: subject._id, status: 'ready' }),
    Summary.countDocuments({ userId: subject.userId, subjectId: subject._id }),
    Quiz.find({ userId: subject.userId, subjectId: subject._id }).select('questions submitted').lean(),
    QuizAttempt.find({ userId: subject.userId, subjectId: subject._id }).select('score total').lean(),
    FlashcardDeck.find({ userId: subject.userId, subjectId: subject._id }).select('cards.status').lean()
  ]);

  const quizQuestionsCount = quizzes.reduce((total, quiz) => total + (quiz.questions?.length || 0), 0);
  const submittedQuizzesCount = quizAttempts.length || quizzes.filter((quiz) => quiz.submitted).length;
  const flashcardsCount = flashcardDecks.reduce((total, deck) => total + (deck.cards?.length || 0), 0);
  const reviewedFlashcardsCount = flashcardDecks.reduce(
    (total, deck) => total + (deck.cards || []).filter((card) => card.status === 'known' || card.status === 'review').length,
    0
  );
  const knownFlashcardsCount = flashcardDecks.reduce(
    (total, deck) => total + (deck.cards || []).filter((card) => card.status === 'known').length,
    0
  );
  const reviewFlashcardsCount = flashcardDecks.reduce(
    (total, deck) => total + (deck.cards || []).filter((card) => card.status === 'review').length,
    0
  );

  return {
    subject: {
      id: subject._id,
      name: subject.name,
      color: subject.color,
      createdAt: subject.createdAt
    },
    stats: {
      notesCount,
      readyNotesCount,
      summariesCount,
      quizzesCount: quizzes.length,
      submittedQuizzesCount,
      quizQuestionsCount,
      quizAttemptsCount: quizAttempts.length,
      quizCorrectCount: quizAttempts.reduce((total, attempt) => total + (attempt.score || 0), 0),
      quizAnsweredCount: quizAttempts.reduce((total, attempt) => total + (attempt.total || 0), 0),
      flashcardDecksCount: flashcardDecks.length,
      flashcardsCount,
      reviewedFlashcardsCount,
      knownFlashcardsCount,
      reviewFlashcardsCount
    }
  };
};

// ── GET /subjects ########################################################
const listSubjects = async (req, res, next) => {
  try {
    const subjects = await Subject.find({ userId: req.user.userId }).sort('-createdAt');

    const result = await Promise.all(subjects.map(async s => {
      const { stats } = await getSubjectStatsPayload(s);
      return {
        id: s._id,
        name: s.name,
        color: s.color,
        notesCount: stats.notesCount,
        readyNotesCount: stats.readyNotesCount,
        quizzesCount: stats.quizzesCount,
        flashcardsCount: stats.flashcardsCount,
        summariesCount: stats.summariesCount,
        createdAt: s.createdAt
      };
    }));

    res.status(200).json({ subjects: result });
  } catch (err) {
    next(err);
  }
};

// ── GET /subjects/:subjectId/stats ########################################################
const getSubjectStats = async (req, res, next) => {
  try {
    const payload = await getSubjectStatsPayload(req.resource);
    res.status(200).json(payload);
  } catch (err) {
    next(err);
  }
};

// ── POST /subjects ########################################################
const createSubject = async (req, res, next) => {
  try {
    const { name, color } = req.body;

    const subject = await Subject.create({ userId: req.user.userId, name, color });

    res.status(201).json({
      id: subject._id, name: subject.name, color: subject.color, createdAt: subject.createdAt
    });
  } catch (err) {
    if (err.code === 11000) {
      return next(new AppError('A subject with this name already exists.', 409, 'DUPLICATE_SUBJECT'));
    }
    next(err);
  }
};

// ── PUT /subjects/:subjectId ########################################################
const updateSubject = async (req, res, next) => {
  try {
    const { name, color } = req.body;
    const subject = req.resource;                   // set by verifyOwner

    if (name)  subject.name  = name;
    if (color) subject.color = color;
    await subject.save();

    res.status(200).json({
      success: true,
      subject: { id: subject._id, name: subject.name, color: subject.color }
    });
  } catch (err) {
    next(err);
  }
};

// ── DELETE /subjects/:subjectId ########################################################
const deleteSubject = async (req, res, next) => {
  try {
    const subject = req.resource;

    await Promise.all([
      Note.deleteMany({ subjectId: subject._id }),
      NoteChunk.deleteMany({ subjectId: subject._id }),
      ChatSession.deleteMany({ subjectId: subject._id }),
      FlashcardDeck.deleteMany({ subjectId: subject._id }),
      Quiz.deleteMany({ subjectId: subject._id }),
      QuizAttempt.deleteMany({ subjectId: subject._id }),
      Summary.deleteMany({ subjectId: subject._id })
    ]);
    await subject.deleteOne();

    res.status(200).json({ success: true, message: 'Subject and associated study data deleted.' });
  } catch (err) {
    next(err);
  }
};

module.exports = { listSubjects, createSubject, getSubjectStats, updateSubject, deleteSubject };

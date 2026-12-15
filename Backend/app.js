/**
 * Express application without the network listener or DB connection, so it
 * can be started by index.js or loaded by integration tests (Assignment 3).
 */
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const path = require('path');

const { globalErrorHandler } = require('./middleware/errorHandler');

// ### Route imports
const authRoutes = require('./routes/auth.routes');
const userRoutes = require('./routes/user.routes');
const subjectRoutes = require('./routes/subject.routes');
const noteRoutes = require('./routes/note.routes');
const chatRoutes = require('./routes/chat.routes');
const quizRoutes = require('./routes/quiz.routes');
const flashcardRoutes = require('./routes/flashcard.routes');
const searchRoutes = require('./routes/search.routes');
const summaryRoutes = require('./routes/summary.routes');
const dashboardRoutes = require('./routes/dashboard.routes');
const resultRoutes = require('./routes/result.routes');

const app = express();

// Global Middleware
app.use(cors({ origin: process.env.CLIENT_ORIGIN || '*' }));
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
}

// IMPORTANT FOR PROFILE PHOTO UPLOADS
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    errorCode: 'RATE_LIMIT_EXCEEDED',
    message: 'Too many requests, try again later.'
  }
});

app.use(globalLimiter);

// Routes
app.use('/auth', authRoutes);
app.use('/users', userRoutes);
app.use('/subjects', subjectRoutes);
app.use('/notes', noteRoutes);
app.use('/dashboard', dashboardRoutes);
app.use('/chat', chatRoutes);
app.use('/flashcards', flashcardRoutes);
app.use('/search', searchRoutes);
app.use('/quizzes', quizRoutes);
app.use('/summaries', summaryRoutes);
app.use('/results', resultRoutes);

// Web frontend API base
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/subjects', subjectRoutes);
app.use('/api/v1/notes', noteRoutes);
app.use('/api/v1/dashboard', dashboardRoutes);
app.use('/api/v1/chat', chatRoutes);
app.use('/api/v1/flashcards', flashcardRoutes);
app.use('/api/v1/search', searchRoutes);
app.use('/api/v1/quizzes', quizRoutes);
app.use('/api/v1/summaries', summaryRoutes);
app.use('/api/v1/results', resultRoutes);

// Health check
app.get('/health', (_req, res) => res.json({ status: 'ok' }));

// 404 handler
app.use((_req, res) => {
  res.status(404).json({
    success: false,
    status: 404,
    errorCode: 'NOT_FOUND',
    message: 'Route not found.'
  });
});

// Global error handler
app.use(globalErrorHandler);

module.exports = app;

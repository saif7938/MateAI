const Note    = require('../models/Note.model');
const Subject = require('../models/Subject.model');
const User    = require('../models/User.model');
const { AppError } = require('../middleware/errorHandler');
const { extractNoteText } = require('../services/noteExtraction.service');
const { getSearchDeps } = require('../services/search');
const NoteChunk = require('../models/NoteChunk.model');
const path = require('path');
const fs = require('fs');

const uploadDir = path.join(__dirname, '..', 'uploads', 'notes');

const safeFileName = (name = 'note') => {
  const ext = path.extname(name);
  const base = path.basename(name, ext)
    .replace(/[^a-z0-9_-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'note';

  return `${Date.now()}-${base}${ext.toLowerCase()}`;
};

const safePathSegment = (value = 'item') => String(value)
  .trim()
  .replace(/[^a-z0-9_-]+/gi, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 80) || 'item';

const mimeToType = (mime = '', originalName = '') => {
  const extension = path.extname(originalName).toLowerCase();

  if (mime === 'application/pdf' || extension === '.pdf') return 'pdf';
  if (mime.startsWith('image/')) return 'image';
  if (['.txt', '.md', '.csv', '.json'].includes(extension) || mime.startsWith('text/') || ['application/json', 'application/csv'].includes(mime)) return 'text';
  if (['.doc', '.docx', '.rtf'].includes(extension) || mime.includes('wordprocessingml') || mime === 'application/msword' || mime === 'application/rtf') return 'word';
  if (['.ppt', '.pptx'].includes(extension) || mime.includes('presentationml') || mime === 'application/vnd.ms-powerpoint') return 'presentation';
  if (['.xls', '.xlsx'].includes(extension) || mime.includes('spreadsheetml') || mime === 'application/vnd.ms-excel') return 'spreadsheet';
  return 'document';
};

const extensionMimeTypes = {
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.csv': 'text/csv',
  '.json': 'application/json',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.rtf': 'application/rtf'
};

const normalizeMimeType = (mime = '', originalName = '') => {
  if (mime && mime !== 'application/octet-stream') return mime;
  return extensionMimeTypes[path.extname(originalName).toLowerCase()] || mime || 'application/octet-stream';
};

const buildDisplayPath = ({ userName, subjectName, title, originalName }) => {
  const ext = path.extname(originalName || '');
  const cleanDisplaySegment = (value, fallback) => String(value || fallback)
    .replace(/[\\/]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  const noteName = `${cleanDisplaySegment(title || path.basename(originalName || 'note', ext), 'note')}${ext}`;

  return [
    cleanDisplaySegment(userName, 'User'),
    cleanDisplaySegment(subjectName, 'Subject'),
    noteName
  ].join('/');
};

// ── POST /notes ########################################################
const uploadNote = async (req, res, next) => {
  try {
    const { subjectId, title } = req.body;
    if (!req.file) return next(new AppError('No file attached.', 400, 'NO_FILE'));
    if (!subjectId) return next(new AppError('subjectId is required.', 400, 'VALIDATION_ERROR'));

    // Verify subject ownership
    const subject = await Subject.findById(subjectId);
    if (!subject) return next(new AppError('Subject not found.', 404, 'NOT_FOUND'));
    if (subject.userId.toString() !== req.user.userId) {
      return next(new AppError('Access forbidden.', 403, 'FORBIDDEN'));
    }

    const user = await User.findById(req.user.userId).select('name email');
    const userFolder = safePathSegment(user?.name || user?.email || req.user.userId);
    const subjectFolder = safePathSegment(subject.name);
    const subjectUploadDir = path.join(uploadDir, userFolder, subjectFolder);
    fs.mkdirSync(subjectUploadDir, { recursive: true });

    const storedFileName = safeFileName(req.file.originalname);
    const storedPath = path.join(subjectUploadDir, storedFileName);
    await fs.promises.writeFile(storedPath, req.file.buffer);

    const fileUrl  = `/uploads/notes/${userFolder}/${subjectFolder}/${storedFileName}`;
    const mimeType = normalizeMimeType(req.file.mimetype, req.file.originalname);
    const fileType = mimeToType(mimeType, req.file.originalname);
    const noteTitle = title || path.parse(req.file.originalname).name;
    const note = await Note.create({
      userId: req.user.userId,
      subjectId,
      title:    noteTitle,
      fileUrl,
      fileType,
      originalName: req.file.originalname,
      mimeType,
      fileSize: req.file.size,
      status:   'processing'
    });

    try {
      note.extractedText = await extractNoteText({
        buffer: req.file.buffer,
        mimeType,
        fileType,
        title: noteTitle
      });
      note.status = 'ready';
      note.extractionError = null;
    } catch (err) {
      note.status = 'failed';
      note.extractedText = null;
      note.extractionError = err.message || 'Text extraction failed.';
    }

    await note.save();

    // Assignment 3: chunk + embed the note for search, outside the request (R4)
    setImmediate(() => {
      getSearchDeps()
        .chunkIndexer.indexNote({
          id: String(note._id),
          userId: String(note.userId),
          subjectId: String(note.subjectId),
          title: note.title,
          extractedText: note.extractedText
        })
        .catch(() => {});
    });

    res.status(201).json({
      id:        note._id,
      title:     note.title,
      fileUrl:   note.fileUrl,
      fileType:  note.fileType,
      subjectId: note.subjectId,
      subjectName: subject.name,
      fileDisplayPath: buildDisplayPath({
        userName: user?.name || user?.email || 'User',
        subjectName: subject.name,
        title: note.title,
        originalName: note.originalName
      }),
      status:    note.status,
      extractionError: note.extractionError,
      createdAt: note.createdAt
    });
  } catch (err) {
    next(err);
  }
};

// ── GET /notes?subjectId=:id ########################################################
const listNotes = async (req, res, next) => {
  try {
    const { subjectId } = req.query;
    if (!subjectId) return next(new AppError('subjectId query param required.', 400, 'VALIDATION_ERROR'));

    const subject = await Subject.findById(subjectId);
    if (!subject) return next(new AppError('Subject not found.', 404, 'NOT_FOUND'));
    if (subject.userId.toString() !== req.user.userId) {
      return next(new AppError('Access forbidden.', 403, 'FORBIDDEN'));
    }

    const notes = await Note.find({ subjectId }).select('_id title fileType status extractionError createdAt').sort('-createdAt');

    res.status(200).json({
      notes: notes.map(n => ({
        id: n._id, title: n.title, fileType: n.fileType, subjectId, subjectName: subject.name, status: n.status, extractionError: n.extractionError, createdAt: n.createdAt
      }))
    });
  } catch (err) {
    next(err);
  }
};

// ── GET /notes/:noteId ########################################################
const getNoteDetails = async (req, res, next) => {
  try {
    const note = req.resource;    // set by verifyOwner
    const [subject, user] = await Promise.all([
      Subject.findById(note.subjectId).select('name'),
      User.findById(note.userId).select('name email')
    ]);

    res.status(200).json({
      id:            note._id,
      title:         note.title,
      fileUrl:       note.fileUrl,
      fileType:      note.fileType,
      originalName:  note.originalName,
      mimeType:      note.mimeType,
      fileSize:      note.fileSize,
      status:        note.status,
      subjectId:     note.subjectId,
      subjectName:   subject?.name || 'Subject',
      fileDisplayPath: buildDisplayPath({
        userName: user?.name || user?.email || 'User',
        subjectName: subject?.name || 'Subject',
        title: note.title,
        originalName: note.originalName
      }),
      extractedText: note.extractedText,
      extractionError: note.extractionError
    });
  } catch (err) {
    next(err);
  }
};

// ── DELETE /notes/:noteId ########################################################
const deleteNote = async (req, res, next) => {
  try {
    const fileUrl = req.resource.fileUrl || '';
    await req.resource.deleteOne();
    await NoteChunk.deleteMany({ noteId: req.resource._id }); // Assignment 3: remove its search chunks

    if (fileUrl.startsWith('/uploads/notes/')) {
      const localPath = path.join(__dirname, '..', fileUrl.replace(/^\/+/, ''));
      fs.promises.unlink(localPath).catch(() => {});
    }

    res.status(200).json({ success: true, message: 'Note deleted.' });
  } catch (err) {
    next(err);
  }
};

module.exports = { uploadNote, listNotes, getNoteDetails, deleteNote };

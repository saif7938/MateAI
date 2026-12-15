const router = require('express').Router();

const { searchContent, submitFeedback, requireTeam, listLogs } = require('../controllers/search.controller');
const { verifyToken }   = require('../middleware/auth.middleware');

// middleware
router.use(verifyToken);

// GET /search?q=&type=&subjectId=&mode=smart|keyword
router.get('/', searchContent);

// POST /search/feedback { searchId, noteId, verdict, comment }
router.post('/feedback', submitFeedback);

// GET /search/logs – project team only (SEARCH_TEAM_USER_IDS)
router.get('/logs', requireTeam, listLogs);

module.exports = router;

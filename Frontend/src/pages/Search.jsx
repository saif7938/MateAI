import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import EmptyState from '../components/EmptyState';
import Loader from '../components/Loader';
import { ConfirmModal } from '../components/Modal';
import { api } from '../services/api';
import '../styles/search-ai.css';

const typeOptions = [
  ['all', 'Everything'],
  ['subjects', 'Subjects'],
  ['notes', 'Notes'],
  ['summaries', 'Summaries'],
  ['quizzes', 'Quizzes'],
  ['flashcards', 'Flashcards']
];

const groups = [
  ['subjects', 'Subjects'],
  ['notes', 'Notes'],
  ['summaries', 'Summaries'],
  ['quizzes', 'Quizzes'],
  ['flashcards', 'Flashcards']
];

export default function Search() {
  const [params, setParams] = useSearchParams();
  const [subjects, setSubjects] = useState([]);
  const [filters, setFilters] = useState({
    q: params.get('q') || '',
    subjectId: params.get('subjectId') || '',
    type: params.get('type') || 'all',
    mode: params.get('mode') || 'smart'
  });
  const [feedback, setFeedback] = useState({});
  const [results, setResults] = useState(null);
  const [hasSearched, setHasSearched] = useState(Boolean(params.get('q') || params.get('subjectId')));
  const [deleteNote, setDeleteNote] = useState(null);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  const totalCount = useMemo(() => {
    if (!results?.results) return 0;
    return Object.values(results.results).reduce((total, items) => total + items.length, 0);
  }, [results]);

  useEffect(() => {
    api.get('/subjects')
      .then((data) => setSubjects(data.subjects || []))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!hasSearched) return;
    runSearch(filters, false);
  }, []);

  const runSearch = async (nextFilters = filters, syncParams = true) => {
    const q = nextFilters.q.trim();
    if (!q && !nextFilters.subjectId) {
      setError('Type a keyword or choose a subject.');
      return;
    }

    setSearching(true);
    setError('');

    try {
      const query = new URLSearchParams();
      if (q) query.set('q', q);
      if (nextFilters.subjectId) query.set('subjectId', nextFilters.subjectId);
      if (nextFilters.type && nextFilters.type !== 'all') query.set('type', nextFilters.type);
      if (nextFilters.mode === 'keyword') query.set('mode', 'keyword');

      const data = await api.get(`/search?${query.toString()}`);
      setResults(data);
      setFeedback({});
      setHasSearched(true);
      if (syncParams) setParams(query);
    } catch (err) {
      setError(err.message);
      setResults(null);
    } finally {
      setSearching(false);
    }
  };

  const handleSearch = () => {
    runSearch(filters);
  };

  const clearSearch = () => {
    const next = { q: '', subjectId: '', type: 'all', mode: filters.mode };
    setFilters(next);
    setResults(null);
    setHasSearched(false);
    setError('');
    setParams({});
  };

  const removeNote = async () => {
    if (!deleteNote) return;

    setDeleting(true);
    setError('');

    try {
      await api.delete(`/notes/${deleteNote.id}`);
      setDeleteNote(null);
      await runSearch(filters, false);
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleting(false);
    }
  };

  // Assignment 3: student's verdict on an AI result is stored as SearchFeedback (human review)
  const sendFeedback = async (item, verdict) => {
    try {
      await api.post('/search/feedback', { searchId: results.searchId, noteId: item.id, verdict });
      setFeedback((prev) => ({ ...prev, [item.id]: verdict }));
    } catch (err) {
      setError(err.message);
    }
  };

  if (loading) return <Loader label="Loading search filters..." />;

  return (
    <div className="search-page-pro">
      <section className="search-hero">
        <div>
          <p className="eyebrow">Workspace Search</p>
          <h2>Find study content</h2>
          <p>Search across subjects, notes, summaries, quizzes, and flashcards.</p>
        </div>
      </section>

      <section className="search-panel-pro workspace-search-panel">
        <div className="search-main-input">
          <span>⌕</span>
          <input
            value={filters.q}
            onChange={(e) => setFilters({ ...filters, q: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSearch();
            }}
            placeholder="Search your workspace..."
          />
        </div>

        <select
          value={filters.subjectId}
          onChange={(e) => setFilters({ ...filters, subjectId: e.target.value })}
        >
          <option value="">All Subjects</option>
          {subjects.map((subject) => (
            <option key={subject.id} value={subject.id}>
              {subject.name}
            </option>
          ))}
        </select>

        <select
          value={filters.type}
          onChange={(e) => setFilters({ ...filters, type: e.target.value })}
        >
          {typeOptions.map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>

        <select
          aria-label="Search mode"
          value={filters.mode}
          onChange={(e) => setFilters({ ...filters, mode: e.target.value })}
        >
          <option value="smart">Smart (keyword + meaning)</option>
          <option value="keyword">Keyword only</option>
        </select>

        <button className="btn btn-primary" type="button" onClick={handleSearch} disabled={searching}>
          {searching ? 'Searching...' : 'Search'}
        </button>

        <button className="btn btn-ghost" type="button" onClick={clearSearch}>
          Clear
        </button>
      </section>

      {error && <div className="alert error">{error}</div>}

      {hasSearched ? (
        <section className="search-results-section">
          <div className="section-head compact">
            <div>
              <h2>Search Results</h2>
              <p>{totalCount} result{totalCount === 1 ? '' : 's'} found.</p>
            </div>
          </div>

          {searching && <Loader label="Searching workspace..." />}

          {!searching && results?.degraded && (
            <div className="ai-fallback-banner" role="status">
              <strong>Fallback mode:</strong> {results.notice} You can keep working as usual.
            </div>
          )}

          {!searching && results?.engine === 'hybrid' && (
            <div className="ai-legend" aria-label="Result labels">
              <span className="match-chip match-keyword">Keyword match</span> rule-based
              <span className="match-chip match-meaning">✦ Meaning match</span> AI
              <span className="match-chip match-both">Keyword + meaning</span> both
            </div>
          )}

          {!searching && totalCount > 0 ? (
            <div className="workspace-search-results">
              {groups.map(([key, label]) => {
                const items = results?.results?.[key] || [];
                if (!items.length) return null;

                return (
                  <section className="workspace-search-group" key={key}>
                    <div className="section-head compact">
                      <div>
                        <h3>{label}</h3>
                        <p>{items.length} match{items.length === 1 ? '' : 'es'}</p>
                      </div>
                    </div>
                    <div className="file-results-grid">
                      {items.map((item) => (
                        <SearchResultCard
                          key={`${key}-${item.id}-${item.deckId || ''}`}
                          item={item}
                          onDeleteNote={key === 'notes' ? () => setDeleteNote(item) : null}
                          verdict={feedback[item.id]}
                          onNotHelpful={item.aiGenerated ? () => sendFeedback(item, 'not_related') : null}
                        />
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          ) : null}

          {!searching && results?.needsReview?.length > 0 && (
            <section className="ai-review-panel" aria-label="Possible matches">
              <h3>Possible matches – please check</h3>
              <p>These notes may be related by meaning, but the match is not certain. They are not in the main list until you confirm them.</p>
              {results.needsReview.map((item) => (
                <article className="ai-review-card" key={`review-${item.id}`}>
                  <div>
                    <span className="match-chip match-meaning">✦ Meaning match</span>
                    <span className="confidence-label">Match strength: {item.confidence}</span>
                    <h4>{item.title}</h4>
                    <p>{item.excerpt}</p>
                  </div>
                  {feedback[item.id] ? (
                    <span className="feedback-saved">
                      {feedback[item.id] === 'confirmed_low_confidence' ? 'Confirmed – thank you' : 'Marked as not related'}
                    </span>
                  ) : (
                    <div className="ai-review-actions">
                      <button className="btn btn-primary" type="button" onClick={() => sendFeedback(item, 'confirmed_low_confidence')}>
                        Yes, relevant
                      </button>
                      <button className="btn btn-ghost" type="button" onClick={() => sendFeedback(item, 'rejected_low_confidence')}>
                        Not related
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </section>
          )}

          {!searching && totalCount === 0 && !results?.needsReview?.length && (
            <EmptyState title="No results found." message="Try another keyword, type, or subject filter." />
          )}
        </section>
      ) : (
        <section className="search-start-card">
          <div className="search-start-icon">⌕</div>
          <h2>Search your workspace</h2>
          <p>Type a keyword or choose a subject, then click Search.</p>
        </section>
      )}

      {deleteNote && (
        <ConfirmModal
          title="Delete note?"
          message={`Delete "${deleteNote.title}" permanently?`}
          onCancel={() => setDeleteNote(null)}
          onConfirm={removeNote}
          busy={deleting}
        />
      )}
    </div>
  );
}

function SearchResultCard({ item, onDeleteNote, verdict, onNotHelpful }) {
  const created = item.createdAt ? new Date(item.createdAt).toLocaleDateString() : 'Recently';
  const typeLabel = item.type || 'result';

  return (
    <article className="file-result-card workspace-result-card">
      <div className={`file-result-icon file-${item.fileType || typeLabel}`}>
        <span>{getTypeIcon(typeLabel)}</span>
        <small>{typeLabel.toUpperCase()}</small>
      </div>

      <div className="file-result-content">
        <h3>{item.title || 'Untitled result'}</h3>
        <p>{item.excerpt || item.subjectName || 'Workspace result'}</p>

        <div className="file-result-meta">
          {item.matchType && (
            <span className={`match-chip match-${item.matchType}`}>
              {item.matchType === 'meaning' ? '✦ ' : ''}
              {item.matchLabel}
            </span>
          )}
          {item.matchType && item.matchType !== 'keyword' && (
            <span className="confidence-label">Match strength: {item.confidence}</span>
          )}
          <span>{item.subjectName || typeLabel}</span>
          <span>{created}</span>
        </div>
      </div>

      <div className="file-result-actions">
        <Link className="btn btn-ghost" to={item.path || '/dashboard'}>
          Open
        </Link>

        {item.fileUrl && (
          <button
            className="btn btn-ghost"
            type="button"
            onClick={() => window.open(item.fileUrl, '_blank', 'noopener,noreferrer')}
          >
            Download
          </button>
        )}

        {onNotHelpful && !verdict && (
          <button className="btn btn-ghost" type="button" onClick={onNotHelpful}>
            Not helpful
          </button>
        )}
        {verdict && <span className="feedback-saved">Feedback saved</span>}

        {onDeleteNote && (
          <button className="btn btn-danger-search" type="button" onClick={onDeleteNote}>
            Delete
          </button>
        )}
      </div>
    </article>
  );
}

function getTypeIcon(type) {
  const icons = {
    subject: 'S',
    note: 'N',
    summary: 'M',
    quiz: 'Q',
    flashcard: 'F'
  };

  return icons[type] || 'R';
}

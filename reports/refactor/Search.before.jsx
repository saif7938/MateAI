import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import EmptyState from '../components/EmptyState';
import Loader from '../components/Loader';
import { ConfirmModal } from '../components/Modal';
import { api } from '../services/api';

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
    type: params.get('type') || 'all'
  });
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

      const data = await api.get(`/search?${query.toString()}`);
      setResults(data);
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
    const next = { q: '', subjectId: '', type: 'all' };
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
                        />
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          ) : null}

          {!searching && totalCount === 0 && (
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

function SearchResultCard({ item, onDeleteNote }) {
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

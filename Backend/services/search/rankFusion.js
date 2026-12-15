/**
 * Reciprocal rank fusion (Cormack et al., 2009): score(d) = sum 1 / (k + rank).
 * Works on chunk lists, then keeps the best chunk per note. Deterministic.
 */
const reciprocalRankFusion = (lists, k = 60) => {
  const fused = new Map(); // chunkId -> entry
  lists.forEach((list) => {
    list.forEach((hit) => {
      const key = String(hit.chunkId);
      if (!fused.has(key)) {
        fused.set(key, {
          chunkId: hit.chunkId,
          noteId: hit.noteId,
          userId: hit.userId,
          subjectId: hit.subjectId,
          fusedScore: 0,
          keywordRank: null,
          keywordScore: null,
          meaningRank: null,
          meaningScore: null,
          matchedTerms: []
        });
      }
      const entry = fused.get(key);
      entry.fusedScore += 1 / (k + hit.rank);
      if (hit.source === 'keyword') {
        entry.keywordRank = hit.rank;
        entry.keywordScore = hit.score;
        entry.matchedTerms = hit.matchedTerms || [];
      } else {
        entry.meaningRank = hit.rank;
        entry.meaningScore = hit.score;
      }
    });
  });
  return [...fused.values()].sort(
    (a, b) => b.fusedScore - a.fusedScore || String(a.chunkId).localeCompare(String(b.chunkId))
  );
};

/** Keep the highest-ranked chunk of each note, but remember if any chunk matched by keyword/meaning. */
const bestChunkPerNote = (fusedChunks) => {
  const byNote = new Map();
  fusedChunks.forEach((chunk) => {
    const key = String(chunk.noteId);
    if (!byNote.has(key)) {
      byNote.set(key, { ...chunk, chunkCount: 1 });
    } else {
      const best = byNote.get(key);
      best.chunkCount += 1;
      if (best.meaningScore === null && chunk.meaningScore !== null) best.meaningScore = chunk.meaningScore;
      if (best.keywordScore === null && chunk.keywordScore !== null) best.keywordScore = chunk.keywordScore;
    }
  });
  return [...byNote.values()];
};

/**
 * 'suggest' strategy: keyword hits keep their BM25 order; meaning scores are attached to them
 * for labelling only; meaning-only hits follow, by score (they are routed to review later).
 */
const keywordFirst = (keywordHits, meaningHits) => {
  const meaningById = new Map(meaningHits.map((h) => [String(h.chunkId), h]));
  const main = keywordHits.map((hit) => ({
    chunkId: hit.chunkId,
    noteId: hit.noteId,
    userId: hit.userId,
    subjectId: hit.subjectId,
    fusedScore: hit.score,
    keywordRank: hit.rank,
    keywordScore: hit.score,
    meaningRank: meaningById.get(String(hit.chunkId))?.rank ?? null,
    meaningScore: meaningById.get(String(hit.chunkId))?.score ?? null,
    matchedTerms: hit.matchedTerms || []
  }));
  const inMain = new Set(main.map((h) => String(h.chunkId)));
  const meaningOnly = meaningHits
    .filter((h) => !inMain.has(String(h.chunkId)))
    .map((hit) => ({
      chunkId: hit.chunkId,
      noteId: hit.noteId,
      userId: hit.userId,
      subjectId: hit.subjectId,
      fusedScore: 0,
      keywordRank: null,
      keywordScore: null,
      meaningRank: hit.rank,
      meaningScore: hit.score,
      matchedTerms: []
    }));
  return [...main, ...meaningOnly];
};

module.exports = { reciprocalRankFusion, bestChunkPerNote, keywordFirst };

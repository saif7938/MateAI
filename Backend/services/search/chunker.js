/**
 * Splits extracted note text into passages of about `size` characters with
 * `overlap` characters of overlap, cutting at sentence ends where possible
 * (Assignment 2, Section 3.1: NoteChunk ~800 chars).
 */
const chunkText = (text, { size = 800, overlap = 100 } = {}) => {
  const clean = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return [];
  if (clean.length <= size) return [clean];

  const chunks = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(clean.length, start + size);
    if (end < clean.length) {
      const sentenceEnd = clean.lastIndexOf('. ', end);
      if (sentenceEnd > start + size / 2) end = sentenceEnd + 1;
    }
    chunks.push(clean.slice(start, end).trim());
    if (end >= clean.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return chunks.filter(Boolean);
};

module.exports = { chunkText };

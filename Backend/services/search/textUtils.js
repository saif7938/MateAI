/**
 * Deterministic text helpers shared by the lexical retriever, the chunker and
 * the excerpt builder. No AI here.
 */
const crypto = require('crypto');

// Small English stop-word list (function words only), so BM25 weights content words.
const STOP_WORDS = new Set(
  (
    'a an the and or but if of to in on at by for with from as is are was were be been being ' +
    'do does did done this that these those it its into than then there their they them he she ' +
    'his her we you your i me my our ours what which who whom whose when where why how not no ' +
    'can could would should will shall may might must has have had having about over under up ' +
    'down out off so such too very just also only same other any each few more most some own'
  ).split(' ')
);

/** Lower-case, split on non-alphanumeric characters, drop stop words. */
const tokenize = (text) =>
  String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9+#]+/)
    .filter((token) => token.length > 0 && !STOP_WORDS.has(token));

/** SHA-256 of the normalised query, so logs never store the raw text (R9). */
const hashQuery = (query) =>
  crypto
    .createHash('sha256')
    .update(
      String(query || '')
        .trim()
        .toLowerCase()
    )
    .digest('hex');

/**
 * Excerpt around the first query term found in the text (the old makeExcerpt
 * only looked for the full phrase, which fails for multi-word queries).
 */
const makeExcerpt = (value, query, maxLength = 180) => {
  const text = String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  const lower = text.toLowerCase();
  const terms = [
    String(query || '')
      .trim()
      .toLowerCase(),
    ...tokenize(query)
  ].filter(Boolean);
  const index = terms.map((term) => lower.indexOf(term)).find((position) => position >= 0);
  if (index === undefined) return text.slice(0, maxLength) + (text.length > maxLength ? '...' : '');
  const start = Math.max(0, index - 55);
  const end = Math.min(text.length, start + maxLength);
  return `${start > 0 ? '...' : ''}${text.slice(start, end)}${end < text.length ? '...' : ''}`;
};

module.exports = { STOP_WORDS, tokenize, hashQuery, makeExcerpt };

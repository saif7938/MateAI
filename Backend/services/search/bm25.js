/**
 * BM25 (Okapi) index over text chunks. Deterministic, no external dependency.
 * Formula from Robertson & Zaragoza (2009), with k1 = 1.5 and b = 0.75 and the
 * non-negative IDF variant used by Lucene: idf = ln(1 + (N - df + 0.5) / (df + 0.5)).
 */
const { tokenize } = require('./textUtils');

class Bm25Index {
  constructor(documents, { k1 = 1.5, b = 0.75 } = {}) {
    this.k1 = k1;
    this.b = b;
    this.documents = documents; // [{ id, text, ...meta }]
    this.termFrequencies = [];
    this.lengths = [];
    this.documentFrequency = new Map();
    this.postings = new Map(); // term -> [docIndex]

    documents.forEach((doc, docIndex) => {
      const tokens = tokenize(doc.text);
      const frequencies = new Map();
      tokens.forEach((token) => frequencies.set(token, (frequencies.get(token) || 0) + 1));
      this.termFrequencies.push(frequencies);
      this.lengths.push(tokens.length);
      frequencies.forEach((_count, term) => {
        this.documentFrequency.set(term, (this.documentFrequency.get(term) || 0) + 1);
        if (!this.postings.has(term)) this.postings.set(term, []);
        this.postings.get(term).push(docIndex);
      });
    });

    const total = this.lengths.reduce((sum, length) => sum + length, 0);
    this.averageLength = documents.length ? total / documents.length : 0;
  }

  idf(term) {
    const n = this.documents.length;
    const df = this.documentFrequency.get(term) || 0;
    return Math.log(1 + (n - df + 0.5) / (df + 0.5));
  }

  /** Returns [{ doc, score, matchedTerms }] sorted by score, only docs sharing a term. */
  search(query, limit = 50) {
    const terms = [...new Set(tokenize(query))];
    const scores = new Map();
    const matched = new Map();

    terms.forEach((term) => {
      const postings = this.postings.get(term);
      if (!postings) return;
      const idf = this.idf(term);
      postings.forEach((docIndex) => {
        const tf = this.termFrequencies[docIndex].get(term);
        const norm = 1 - this.b + (this.b * this.lengths[docIndex]) / (this.averageLength || 1);
        const part = (idf * tf * (this.k1 + 1)) / (tf + this.k1 * norm);
        scores.set(docIndex, (scores.get(docIndex) || 0) + part);
        if (!matched.has(docIndex)) matched.set(docIndex, []);
        matched.get(docIndex).push(term);
      });
    });

    return [...scores.entries()]
      .sort((a, b) => b[1] - a[1] || a[0] - b[0]) // tie-break by insertion order -> deterministic
      .slice(0, limit)
      .map(([docIndex, score]) => ({
        doc: this.documents[docIndex],
        score,
        matchedTerms: matched.get(docIndex)
      }));
  }
}

module.exports = { Bm25Index };

/**
 * SearchLogger – structured JSON log of every search (REQ-11):
 * request id, query hash (never the raw query), mode, AI used or not,
 * fallback reason, model version, latency per stage and each result's
 * match type, score and confidence. Secrets and note text are never written.
 */
const fs = require('fs');
const path = require('path');

class SearchLogger {
  constructor({ sink = null, filePath = null } = {}) {
    this.sink = sink; // array (tests) or null
    this.filePath = filePath;
    if (filePath) fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }

  write(event) {
    const line = { ts: new Date().toISOString(), ...event };
    if (this.sink) this.sink.push(line);
    if (this.filePath) fs.appendFileSync(this.filePath, `${JSON.stringify(line)}\n`);
    return line;
  }
}

module.exports = { SearchLogger };

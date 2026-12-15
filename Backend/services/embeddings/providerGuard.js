/**
 * providerGuard – privacy controls around the AI call (R9, REQ-14).
 *  1. assertAllowedProvider: refuse to use an adapter whose host is not on the allow-list.
 *  2. maskSensitive: remove e-mail addresses, phone numbers, CNIC-style IDs and
 *     long digit strings from text before it is sent to an EXTERNAL provider.
 */
const { AppError } = require('../../middleware/errorHandler');

const PATTERNS = [
  { name: 'email', regex: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, replacement: '[EMAIL]' },
  { name: 'cnic', regex: /\b\d{5}-\d{7}-\d\b/g, replacement: '[ID]' },
  { name: 'phone', regex: /(?:\+?\d[\s-]?){10,14}\d/g, replacement: '[PHONE]' },
  { name: 'api_key', regex: /\b(?:AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9]{20,})\b/g, replacement: '[SECRET]' }
];

const maskSensitive = (text) => {
  let masked = String(text || '');
  const found = [];
  PATTERNS.forEach(({ name, regex, replacement }) => {
    masked = masked.replace(regex, () => {
      found.push(name);
      return replacement;
    });
  });
  return { text: masked, found };
};

const assertAllowedProvider = (provider, allowList) => {
  if (!allowList.includes(provider.host)) {
    throw new AppError('Embedding provider host is not on the allow-list.', 500, 'AI_PROVIDER_NOT_ALLOWED', {
      host: provider.host
    });
  }
  return provider;
};

module.exports = { maskSensitive, assertAllowedProvider };

// Group C (unit part): adapter contract, malformed responses, provider guard, Gemini adapter with mocked fetch
const { validateEmbeddingResult } = require('../../services/embeddings/embeddingProvider');
const { MockEmbeddingAdapter, MOCK_DIM } = require('../../services/embeddings/mockEmbeddingAdapter');
const { GeminiEmbeddingAdapter } = require('../../services/embeddings/geminiEmbeddingAdapter');
const { maskSensitive, assertAllowedProvider } = require('../../services/embeddings/providerGuard');
const { createEmbeddingProvider } = require('../../services/embeddings/providerFactory');
const { readSearchConfig } = require('../../config/search.config');

describe('Group C – AI adapter', () => {
  test('TC-09 adapter returns the standard result object', async () => {
    const result = await new MockEmbeddingAdapter().embed(['deadlock', 'paging']);
    expect(validateEmbeddingResult(result, 2, MOCK_DIM)).toMatchObject({ modelVersion: 'mock-hash:64' });
    expect(result.vectors[0]).toHaveLength(MOCK_DIM);
  });

  test.each([
    ['empty', 'vectors_missing'],
    ['malformed', 'vectors_missing'],
    ['wrong_dimension', 'dimension_mismatch'],
    ['nan', 'non_finite_value']
  ])('TC-11 malformed model response "%s" raises a handled AI_MALFORMED_OUTPUT error', async (behaviour, reason) => {
    const result = await new MockEmbeddingAdapter({ behaviour }).embed(['x']);
    expect(() => validateEmbeddingResult(result, 1, MOCK_DIM)).toThrow(
      expect.objectContaining({ errorCode: 'AI_MALFORMED_OUTPUT', details: { reason } })
    );
  });

  test('TC-24 (unit) sensitive data is masked before an external call', () => {
    const { text, found } = maskSensitive(
      'mail razi@example.com or call +92 300 1234567, CNIC 35202-1234567-1 about paging'
    );
    expect(text).toBe('mail [EMAIL] or call [PHONE], CNIC [ID] about paging');
    expect(found.sort()).toEqual(['cnic', 'email', 'phone']);
  });

  test('provider not on the allow-list is refused at start-up', () => {
    const provider = new MockEmbeddingAdapter({ host: 'evil.example.com' });
    expect(() => assertAllowedProvider(provider, ['local'])).toThrow(
      expect.objectContaining({ errorCode: 'AI_PROVIDER_NOT_ALLOWED' })
    );
    const config = readSearchConfig({ EMBEDDING_PROVIDER: 'gemini', EMBEDDING_PROVIDER_ALLOWLIST: 'local' });
    expect(() => createEmbeddingProvider(config)).toThrow(
      expect.objectContaining({ errorCode: 'AI_PROVIDER_NOT_ALLOWED' })
    );
  });

  describe('GeminiEmbeddingAdapter (mocked fetch, no real key)', () => {
    const OLD = process.env.GEMINI_API_KEY;
    afterEach(() => {
      process.env.GEMINI_API_KEY = OLD;
    });

    test('sends the key in a header, not the URL, and parses vectors', async () => {
      process.env.GEMINI_API_KEY = 'test-key-not-real'; // pragma: allowlist secret (fake test value / public checksum)
      const fetchImpl = jest.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ embeddings: [{ values: [0.6, 0.8] }] })
      }));
      const adapter = new GeminiEmbeddingAdapter({
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        dimensions: 2,
        fetchImpl
      });
      const out = await adapter.embed(['hello']);
      expect(out.vectors).toEqual([[0.6, 0.8]]);
      const [url, options] = fetchImpl.mock.calls[0];
      expect(url).not.toContain('test-key-not-real');
      expect(options.headers['x-goog-api-key']).toBe('test-key-not-real');
    });

    test('TC-25 (unit) invalid credentials raise AI_AUTH_FAILED without echoing the key', async () => {
      process.env.GEMINI_API_KEY = 'wrong-key-123'; // pragma: allowlist secret (fake test value / public checksum)
      const fetchImpl = jest.fn(async () => ({ ok: false, status: 403, json: async () => ({}) }));
      const adapter = new GeminiEmbeddingAdapter({
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        fetchImpl
      });
      await expect(adapter.embed(['x'])).rejects.toMatchObject({ errorCode: 'AI_AUTH_FAILED' });
      await adapter
        .embed(['x'])
        .catch((err) => expect(JSON.stringify({ m: err.message, d: err.details })).not.toContain('wrong-key-123'));
    });

    test('missing key -> AI_NOT_CONFIGURED', async () => {
      delete process.env.GEMINI_API_KEY;
      const adapter = new GeminiEmbeddingAdapter({
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        fetchImpl: jest.fn()
      });
      await expect(adapter.embed(['x'])).rejects.toMatchObject({ errorCode: 'AI_NOT_CONFIGURED' });
    });
  });
});

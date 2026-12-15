// Group A: input validation (deterministic) – TC-01 … TC-05, REQ-01/REQ-02
const { validateSearchInput, sanitizeQuery } = require('../../services/search/inputValidator');
const { readSearchConfig } = require('../../config/search.config');

const config = readSearchConfig({});
const codeOf = (fn) => {
  try {
    fn();
    return 'NO_ERROR';
  } catch (err) {
    return { code: err.errorCode, status: err.status, field: err.details?.field, reason: err.details?.reason };
  }
};

describe('Group A – input validation', () => {
  test('TC-01 valid input is accepted', () => {
    expect(
      validateSearchInput(
        { q: 'deadlock', type: 'notes', subjectId: '64c000000000000000000001', mode: 'smart' },
        config
      )
    ).toEqual({
      query: 'deadlock',
      type: 'notes',
      subjectId: '64c000000000000000000001',
      mode: 'smart'
    });
  });

  test('TC-02 missing required field is rejected and names the field', () => {
    expect(codeOf(() => validateSearchInput({ type: 'all' }, config))).toEqual({
      code: 'VALIDATION_ERROR',
      status: 400,
      field: 'q',
      reason: 'missing'
    });
  });

  test('TC-03 wrong data type is rejected with a type error', () => {
    expect(codeOf(() => validateSearchInput({ q: ['a', 'b'] }, config))).toMatchObject({
      code: 'VALIDATION_ERROR',
      field: 'q',
      reason: 'type'
    });
    expect(codeOf(() => validateSearchInput({ q: 42 }, config))).toMatchObject({ field: 'q', reason: 'type' });
    expect(codeOf(() => validateSearchInput(null, config))).toMatchObject({ code: 'VALIDATION_ERROR', field: 'input' });
  });

  test('TC-04 out-of-range length rejected; boundary values (1 and 300 chars) accepted', () => {
    expect(validateSearchInput({ q: 'a' }, config).query).toBe('a');
    expect(validateSearchInput({ q: 'x'.repeat(300) }, config).query).toHaveLength(300);
    expect(codeOf(() => validateSearchInput({ q: 'x'.repeat(301) }, config))).toMatchObject({
      field: 'q',
      reason: 'max_length'
    });
    expect(codeOf(() => validateSearchInput({ q: '   ' }, config))).toMatchObject({ field: 'q', reason: 'missing' });
    expect(codeOf(() => validateSearchInput({ q: 'ok', type: 'videos' }, config))).toMatchObject({ field: 'type' });
    expect(codeOf(() => validateSearchInput({ q: 'ok', mode: 'turbo' }, config))).toMatchObject({ field: 'mode' });
    expect(codeOf(() => validateSearchInput({ q: 'ok', subjectId: '../etc' }, config))).toMatchObject({
      field: 'subjectId'
    });
  });

  test('TC-05 unsafe or oversized input is sanitised or rejected', () => {
    expect(sanitizeQuery('<script>alert(1)</script>deadlock')).toBe('alert(1) deadlock');
    expect(sanitizeQuery('dead\u0000lock\u0007')).toBe('dead lock');
    expect(validateSearchInput({ q: '<b>page</b> fault' }, config).query).toBe('page fault');
    expect(codeOf(() => validateSearchInput({ q: 'y'.repeat(5000) }, config))).toMatchObject({ reason: 'max_length' });
  });
});

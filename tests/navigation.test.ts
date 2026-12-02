import { describe, expect, it } from 'vitest';
import { isTrustedDocumentUrl } from '../electron/security';
const expected = 'file:///C:/test/resources/app.asar/dist/index.html';
describe('packaged document identity', () => {
  it('accepts the loaded resource and its accessible same-document fragment', () => {
    expect(isTrustedDocumentUrl(expected, expected)).toBe(true);
    expect(isTrustedDocumentUrl(expected+'#main-content', expected)).toBe(true);
  });
  it.each([
    expected+'?APP_ENV=personal',
    'file:///C:/test/resources/app.asar/dist/other.html',
    'file:///C:/another-profile/dist/index.html#main-content',
    'https://example.com/index.html',
    'data:text/html,hello',
    'not a URL',
  ])('rejects an untrusted resource: %s', actual => {
    expect(isTrustedDocumentUrl(actual, expected)).toBe(false);
  });
});

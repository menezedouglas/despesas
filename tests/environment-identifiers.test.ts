import { describe, expect, it } from 'vitest';
import { parseConfiguredIdentifiers, parseOptionalAccountIdentifiers } from '../electron/environment';

describe('comma-separated local bank identifiers', () => {
  it('recognizes every configured item with surrounding whitespace', () => {
    expect(parseConfiguredIdentifiers(' item-a, item-b ,item-c, item-d ')).toEqual(['item-a', 'item-b', 'item-c', 'item-d']);
  });

  it('removes empty entries and repeated IDs without changing their order', () => {
    expect(parseConfiguredIdentifiers('item-a,,item-b, item-a, ,item-c,')).toEqual(['item-a', 'item-b', 'item-c']);
  });

  it('distinguishes an absent variable from an explicitly cleared selection', () => {
    expect(parseConfiguredIdentifiers(undefined)).toBeUndefined();
    expect(parseConfiguredIdentifiers('')).toEqual([]);
    expect(parseConfiguredIdentifiers(' , ')).toEqual([]);
  });
});

describe('optional account configuration', () => {
  it.each([undefined, '', ' , '])('keeps saved account choices when the optional value is %s', value => {
    expect(parseOptionalAccountIdentifiers(value)).toBeUndefined();
  });
  it('honors a nonempty explicit account list', () => {
    expect(parseOptionalAccountIdentifiers(' account-a, account-b, account-a ')).toEqual(['account-a','account-b']);
  });
});

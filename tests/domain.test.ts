import { describe, expect, it } from 'vitest';
import { calculatePending, calculatePositions, parseBrlCents, splitEqual, todayInTimezone, validateShares } from '../src/domain';
import type { Expense, Settlement } from '../src/shared/model';

const expense = (overrides: Partial<Expense> = {}): Expense => ({ id: 'e1', description: 'Jantar', date: '2026-12-02', amountCents: 12000, payerId: 'douglas', groupId: 'dinner', shares: [{ personId: 'ana', amountCents: 4000 }, { personId: 'bruno', amountCents: 4000 }, { personId: 'douglas', amountCents: 4000 }], category: '', note: '', method: 'manual', sourceText: '', parserVersion: '', version: 1, cancelled: false, createdAt: '2026-12-02T15:00:00Z', updatedAt: '2026-12-02T15:00:00Z', ...overrides });
const settlement = (overrides: Partial<Settlement> = {}): Settlement => ({ id: 's1', fromId: 'ana', toId: 'douglas', groupId: 'dinner', amountCents: 2500, date: '2026-12-02', version: 1, cancelled: false, createdAt: '2026-12-02T15:00:00Z', ...overrides });

describe('integer money and shares', () => {
  it('distributes cents in stable ID order, independently of selection order', () => {
    expect(splitEqual(10000, ['bruno', 'douglas', 'ana'])).toEqual([{ personId: 'ana', amountCents: 3334 }, { personId: 'bruno', amountCents: 3333 }, { personId: 'douglas', amountCents: 3333 }]);
    expect(splitEqual(125, ['ana'])).toEqual([{ personId: 'ana', amountCents: 125 }]);
  });
  it('rejects unsafe integers, empty or duplicate participants, and inconsistent shares', () => {
    for (const value of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) expect(() => splitEqual(value, ['ana'])).toThrow();
    expect(() => splitEqual(100, [])).toThrow();
    expect(() => splitEqual(100, ['ana', 'ana'])).toThrow();
    expect(() => validateShares(100, [{ personId: 'ana', amountCents: 99 }])).toThrow();
    expect(() => validateShares(100, [{ personId: 'ana', amountCents: 50 }, { personId: 'ana', amountCents: 50 }])).toThrow();
    expect(() => validateShares(100, [{ personId: 'ana', amountCents: 0 }, { personId: 'bruno', amountCents: 100 }])).not.toThrow();
  });
  it('parses exact BRL cents, rejecting ambiguous decimal precision', () => {
    expect(parseBrlCents('R$ 1.234,56')).toBe(123456);
    expect(parseBrlCents('10,5')).toBe(1050);
    expect(parseBrlCents('10')).toBe(1000);
    expect(() => parseBrlCents('1,234')).toThrow();
    expect(() => parseBrlCents('1.234.56')).toThrow();
  });
});

describe('pair balances and independent positions', () => {
  it('keeps spending at 120 while the partial payment leaves 15 and 40 to receive', () => {
    expect(calculatePending([expense()], [settlement()])).toEqual([{ fromId: 'ana', toId: 'douglas', groupId: 'dinner', amountCents: 1500 }, { fromId: 'bruno', toId: 'douglas', groupId: 'dinner', amountCents: 4000 }]);
    const positions = calculatePositions([expense()], [settlement()]);
    expect(positions).toEqual({ ana: -1500, bruno: -4000, douglas: 5500 });
    expect(Object.values(positions).reduce((sum, amount) => sum + amount, 0)).toBe(0);
  });
  it('nets reciprocal obligations within the same pair and context only', () => {
    const items = [expense({ amountCents: 1000, payerId: 'ana', groupId: null, shares: [{ personId: 'bruno', amountCents: 1000 }] }), expense({ id: 'e2', amountCents: 400, payerId: 'bruno', groupId: null, shares: [{ personId: 'ana', amountCents: 400 }] }), expense({ id: 'e3', amountCents: 1000, payerId: 'bruno', groupId: 'dinner', shares: [{ personId: 'ana', amountCents: 1000 }] })];
    expect(calculatePending(items, [])).toEqual([{ fromId: 'ana', toId: 'bruno', groupId: 'dinner', amountCents: 1000 }, { fromId: 'bruno', toId: 'ana', groupId: null, amountCents: 600 }]);
  });
  it('shows a payable and a receivable even if one person nets to zero', () => {
    const items = [expense({ amountCents: 1000, payerId: 'ana', groupId: null, shares: [{ personId: 'bruno', amountCents: 1000 }] }), expense({ id: 'e2', amountCents: 1000, payerId: 'douglas', groupId: null, shares: [{ personId: 'ana', amountCents: 1000 }] })];
    expect(calculatePositions(items, []).ana).toBe(0);
    expect(calculatePending(items, [])).toHaveLength(2);
  });
  it('preserves payments as an amount to return after cancellation', () => {
    expect(calculatePending([expense({ cancelled: true })], [settlement()])).toEqual([{ fromId: 'douglas', toId: 'ana', groupId: 'dinner', amountCents: 2500 }]);
    expect(calculatePending([expense({ cancelled: true })], [settlement({ cancelled: true })])).toEqual([]);
  });
  it('keeps prior-month obligations accumulated', () => {
    expect(calculatePending([expense({ date: '2026-11-01' })], [settlement()])[0].amountCents).toBe(1500);
  });
});

describe('local calendar clock', () => {
  it('uses the configured timezone rather than the host date', () => {
    const now = new Date('2026-12-02T01:00:00Z');
    expect(todayInTimezone('America/Sao_Paulo', now)).toBe('2026-12-01');
    expect(todayInTimezone('Asia/Tokyo', now)).toBe('2026-12-02');
    expect(() => todayInTimezone('Invalid/Timezone', now)).toThrow();
  });
});

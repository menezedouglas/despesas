import type { Expense, PairBalance, Settlement } from '../shared/model';
import { assertCents, safeAdd, validateShares } from './money';

export function calculatePending(expenses: Expense[], settlements: Settlement[]): PairBalance[] {
  const pairs = new Map<string, { first: string; second: string; groupId: string | null; amount: number }>();
  function add(fromId: string, toId: string, groupId: string | null, amount: number): void {
    if (fromId === toId || amount === 0) return;
    const [first, second] = [fromId, toId].sort();
    const key = JSON.stringify([groupId, first, second]);
    const pair = pairs.get(key) ?? { first, second, groupId, amount: 0 };
    pair.amount = safeAdd(pair.amount, fromId === first ? amount : -amount);
    pairs.set(key, pair);
  }
  for (const expense of expenses) {
    if (expense.cancelled) continue;
    validateShares(expense.amountCents, expense.shares);
    for (const share of expense.shares) add(share.personId, expense.payerId, expense.groupId, share.amountCents);
  }
  for (const settlement of settlements) {
    if (settlement.cancelled) continue;
    assertCents(settlement.amountCents);
    add(settlement.fromId, settlement.toId, settlement.groupId, -settlement.amountCents);
  }
  return [...pairs.values()].filter((pair) => pair.amount !== 0).map((pair) => ({
    fromId: pair.amount > 0 ? pair.first : pair.second,
    toId: pair.amount > 0 ? pair.second : pair.first,
    groupId: pair.groupId,
    amountCents: Math.abs(pair.amount),
  })).sort((left, right) => {
    const a = JSON.stringify([left.fromId, left.toId, left.groupId]);
    const b = JSON.stringify([right.fromId, right.toId, right.groupId]);
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

export function calculatePositions(expenses: Expense[], settlements: Settlement[]): Record<string, number> {
  const positions: Record<string, number> = {};
  const add = (id: string, amount: number) => { positions[id] = safeAdd(positions[id] ?? 0, amount); };
  for (const expense of expenses) {
    if (expense.cancelled) continue;
    validateShares(expense.amountCents, expense.shares);
    add(expense.payerId, expense.amountCents);
    for (const share of expense.shares) add(share.personId, -share.amountCents);
  }
  for (const settlement of settlements) {
    if (settlement.cancelled) continue;
    assertCents(settlement.amountCents);
    add(settlement.fromId, settlement.amountCents);
    add(settlement.toId, -settlement.amountCents);
  }
  return positions;
}

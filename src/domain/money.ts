import type { Share } from '../shared/model';

export function assertCents(value: number, allowZero = false): void {
  if (!Number.isSafeInteger(value) || (allowZero ? value < 0 : value <= 0)) {
    throw new Error('Informe um valor em centavos inteiros dentro do limite permitido.');
  }
}

export function safeAdd(left: number, right: number): number {
  const result = left + right;
  if (!Number.isSafeInteger(result)) throw new Error('A soma ultrapassa o limite monetário permitido.');
  return result;
}

export function parseBrlCents(input: string): number {
  const text = input.trim().replace(/^R\$\s*/i, '').replace(/\s+/g, '');
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(text)) {
    throw new Error('Informe o valor no formato brasileiro, por exemplo 1.234,56.');
  }
  const [whole, decimal = ''] = text.replace(/\./g, '').split(',');
  const cents = Number(whole) * 100 + Number(decimal.padEnd(2, '0'));
  assertCents(cents);
  return cents;
}

export function validateShares(totalCents: number, shares: Share[]): void {
  assertCents(totalCents);
  if (!shares.length) throw new Error('Escolha ao menos uma pessoa responsável.');
  const seen = new Set<string>();
  let total = 0;
  for (const share of shares) {
    if (!share.personId || seen.has(share.personId)) throw new Error('Escolha cada pessoa responsável uma única vez.');
    seen.add(share.personId);
    assertCents(share.amountCents, true);
    total = safeAdd(total, share.amountCents);
  }
  if (total !== totalCents) throw new Error('A soma das parcelas precisa ser igual ao valor da despesa.');
}

export function splitEqual(totalCents: number, personIds: string[]): Share[] {
  assertCents(totalCents);
  if (!personIds.length) throw new Error('Escolha ao menos uma pessoa responsável.');
  if (personIds.some((id) => !id) || new Set(personIds).size !== personIds.length) throw new Error('Escolha cada pessoa responsável uma única vez.');
  const ids = [...personIds].sort();
  const base = Math.floor(totalCents / ids.length);
  const remainder = totalCents % ids.length;
  return ids.map((personId, index) => ({ personId, amountCents: base + (index < remainder ? 1 : 0) }));
}

export function formatBrl(cents: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);
}

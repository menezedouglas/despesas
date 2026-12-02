import { describe, expect, it } from 'vitest';
import { parseDescription } from '../src/domain';
import type { ParseContext, Person } from '../src/shared/model';

const person = (id: string, name: string, aliases: string[] = []): Person => ({ id, name, aliases, archived: false, version: 1 });
const context: ParseContext = { ownerId: 'owner', today: '2026-12-02', revision: 4, people: [person('owner', 'Você', ['Douglas']), person('ana', 'Ana'), person('ana-paula', 'Ana Paula', ['Aninha']), person('bruno', 'Bruno')] };
const parse = (text: string, override: Partial<ParseContext> = {}) => parseDescription(text, { ...context, ...override });

describe('Portuguese interpretation acceptance matrix', () => {
  it('suggests the buyer as payer but asks for responsibilities', () => {
    const result = parse('Ana comprou comida por 10 reais');
    expect(result.description.value?.toLowerCase()).toContain('comida');
    expect(result.amountCents.value).toBe(1000);
    expect(result.payerId).toMatchObject({ value: 'ana', status: 'suggested' });
    expect(result.date).toMatchObject({ value: '2026-12-02', status: 'suggested' });
    expect(result.participantIds.status).toBe('missing');
    expect(result.ready).toBe(false);
  });
  it('recognizes informal value and today without assigning a bare name a role', () => {
    const result = parse('10 conto comida ana hj');
    expect(result.amountCents.value).toBe(1000);
    expect(result.date.value).toBe('2026-12-02');
    expect(result.payerId.status).toBe('ambiguous');
  });
  it('recognizes an explicitly named payer after the description', () => {
    const result = parse('Comida por 10 reais, quem pagou foi a Ana');
    expect(result.payerId).toMatchObject({ value: 'ana', status: 'identified' });
    expect(result.participantIds.status).toBe('missing');
  });
  it('matches the full name before a shorter name and parses written money', () => {
    const result = parse('Ana Paula pagou vinte reais no almoço');
    expect(result.payerId.value).toBe('ana-paula');
    expect(result.amountCents.value).toBe(2000);
    expect(parse('Aninha pagou vinte e cinco reais no almoço').amountCents.value).toBe(2500);
  });
  it('recognizes the owner and yesterday', () => {
    const result = parse('Paguei 25 no mercado ontem');
    expect(result.payerId.value).toBe('owner');
    expect(result.amountCents.value).toBe(2500);
    expect(result.date.value).toBe('2026-12-01');
  });
  it('does not infer responsibilities from accompanying someone', () => {
    const result = parse('Com Ana gastei 30 no mercado');
    expect(result.payerId.value).toBe('owner');
    expect(result.participantIds.status).toBe('missing');
  });
  it('recognizes explicit equal responsibilities and makes a reviewable draft', () => {
    const result = parse('Ana pagou 10 reais de comida, dividido igualmente entre eu e Ana');
    expect(result.payerId.value).toBe('ana');
    expect(result.participantIds.value).toEqual(['ana', 'owner']);
    expect(result.ready).toBe(true);
  });
  it('gives explicit payment precedence over buying and handles negation', () => {
    expect(parse('Ana comprou a comida, mas eu paguei 30').payerId.value).toBe('owner');
    const negated = parse('Ana não pagou os 20, paguei eu');
    expect(negated.payerId.value === 'owner' || negated.payerId.status === 'ambiguous').toBe(true);
    expect(negated.payerId.value).not.toBe('ana');
  });
  it('separates total, quantities, partial dates, card identifiers and unit prices', () => {
    const partialDate = parse('Ana comprou 2 lanches no dia 10 por 25 reais');
    expect(partialDate.amountCents.value).toBe(2500);
    expect(partialDate.date.status).toBe('ambiguous');
    expect(partialDate.text).toContain('2 lanches');
    expect(parse('2 lanches de 10 reais cada, total 20, pagos por Ana').amountCents.value).toBe(2000);
    const card = parse('Cartão final 1234, Ana pagou R$ 90 em 10/11');
    expect(card.amountCents.value).toBe(9000);
    expect(card.date.value).toBe('2026-11-10');
    expect(card.text).toContain('1234');
  });
  it.each(['Ana mercado 1,234', 'Ana pagou 20 e recebeu 5 de volta'])('asks for effective total when ambiguous: %s', (text) => {
    expect(parse(text).amountCents.status).toBe('ambiguous');
    expect(parse(text).ready).toBe(false);
  });
  it.each(['Ana e Bruno pagaram 20 e 10', 'mercado 20, farmácia 35'])('requires one expense per confirmation: %s', (text) => {
    expect(parse(text).kind).toBe('multiple');
    expect(parse(text).ready).toBe(false);
    expect(parse(text).questions.join(' ')).toContain('vez');
  });
  it('recognizes a settlement, an ambiguous Pix and a hypothesis', () => {
    expect(parse('Ana me devolveu os 50').kind).toBe('settlement');
    expect(parse('pix de 50 pra Ana').kind).toBe('ambiguous');
    expect(parse('Se Ana pagar 20 amanhã a gente divide').kind).toBe('hypothetical');
    expect(parse('Se Ana pagar 20 amanhã a gente divide').ready).toBe(false);
  });
  it('keeps recognized fields when a name is unknown or duplicated', () => {
    const misspelled = parse('Brnno pagou 20');
    expect(misspelled.amountCents.value).toBe(2000);
    expect(misspelled.payerId.status).toBe('ambiguous');
    const duplicated = parse('Ana pagou 20', { people: [...context.people, person('other-ana', 'Ana')] });
    expect(duplicated.payerId.status).toBe('ambiguous');
  });
  it('resolves only active profile people in the selected group', () => {
    const result = parse('Ana pagou 20', { groupId: 'g1', memberIds: ['owner', 'bruno'] });
    expect(result.payerId.value).toBeNull();
    expect(result.payerId.evidence.join(' ')).not.toContain('ana-paula');
  });
  it('keeps original text, evidence and revision to reject stale interpretation', () => {
    const text = 'Ana não pagou R$ 20,00 — eu paguei, ontem';
    const result = parse(text);
    expect(result.text).toBe(text);
    expect(result.revision).toBe(4);
    expect(result.parserVersion).toBeTruthy();
    expect(result.amountCents.evidence.length).toBeGreaterThan(0);
    expect(result.date.evidence.length).toBeGreaterThan(0);
  });
  it('handles valid absolute dates and rejects invalid dates', () => {
    expect(parse('Ana pagou 20 em 31/01/2026').date.value).toBe('2026-01-31');
    expect(parse('Ana pagou 20 em 31/02/2026').date.status).toBe('ambiguous');
    expect(parse('Paguei 20 anteontem').date.value).toBe('2026-11-30');
  });
  it('preserves centavos in written monetary values and honors explicit corrections', () => {
    expect(parse('Ana pagou vinte reais e cinquenta centavos no almoço').amountCents.value).toBe(2050);
    expect(parse('Ana pagou dez reais e cinco centavos no almoço').amountCents.value).toBe(1005);
    expect(parse('Ana pagou 20 no mercado, na verdade 30').amountCents.value).toBe(3000);
    expect(parse('Ana pagou 20 no mercado, na verdade 30').kind).toBe('expense');
  });
  it('rejects nonpositive money and planned payment as completed expenses', () => {
    expect(parse('Ana pagou -20 no mercado').amountCents.status).toBe('ambiguous');
    expect(parse('Ana pagou 0 no mercado').amountCents.status).toBe('ambiguous');
    expect(parse('Ana vai pagar 20 amanhã').kind).toBe('hypothetical');
  });
});

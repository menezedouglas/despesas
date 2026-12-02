import type { FieldStatus, ParseContext, ParsedDraft, ParsedField, Person } from '../shared/model';
import { addCalendarDays, isCalendarDate } from './dates';
import { parseBrlCents } from './money';

export const PARSER_VERSION = 'local-1.0.0';
const fold = (text: string): string => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const field = <T>(status: FieldStatus = 'missing', value: T | null = null, evidence: string[] = []): ParsedField<T> => ({ status, value, evidence });
interface Span { start: number; end: number; text: string }
interface Mention extends Span { ids: string[] }
interface MoneyCandidate extends Span { value: number | null; rank: number; unit: boolean; ambiguous: boolean }

const numberWords: Record<string, number> = { zero: 0, um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezassete: 17, dezessete: 17, dezoito: 18, dezenove: 19, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90, cem: 100, cento: 100, duzentos: 200, duzentas: 200, trezentos: 300, trezentas: 300, quatrocentos: 400, quinhentos: 500, seiscentos: 600, setecentos: 700, oitocentos: 800, novecentos: 900, mil: 1000 };
const wordPattern = Object.keys(numberWords).sort((a, b) => b.length - a.length).join('|');

function readNumberWords(text: string): number {
  let total = 0;
  let chunk = 0;
  for (const word of text.split(/\s+/).filter((item) => item !== 'e')) {
    const value = numberWords[word];
    if (value === 1000) { total += (chunk || 1) * 1000; chunk = 0; }
    else chunk += value;
  }
  return total + chunk;
}

function findMentions(text: string, people: Person[]): Mention[] {
  const names = new Map<string, string[]>();
  for (const person of people) {
    for (const raw of [person.name, ...person.aliases]) {
      const name = fold(raw.trim());
      if (!name) continue;
      names.set(name, [...new Set([...(names.get(name) ?? []), person.id])]);
    }
  }
  const alternatives = [...names.keys()].sort((a, b) => b.length - a.length).map(escapeRegex);
  if (!alternatives.length) return [];
  const regex = new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives.join('|')})(?![\\p{L}\\p{N}])`, 'gu');
  return [...text.matchAll(regex)].map((match) => ({ start: match.index!, end: match.index! + match[0].length, text: match[0], ids: names.get(match[0])! }));
}

function interpretDate(text: string, today: string): { result: ParsedField<string>; spans: Span[] } {
  const spans: Span[] = [];
  const dates: ParsedField<string>[] = [];
  for (const match of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b|\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?\b/g)) {
    let value: string;
    if (match[1]) value = `${match[1]}-${match[2]}-${match[3]}`;
    else {
      const year = match[6] ? match[6].length === 2 ? `20${match[6]}` : match[6] : today.slice(0, 4);
      value = `${year}-${match[5].padStart(2, '0')}-${match[4].padStart(2, '0')}`;
    }
    dates.push(field(isCalendarDate(value) ? (match[1] || match[6] ? 'identified' : 'suggested') : 'ambiguous', isCalendarDate(value) ? value : null, [match[0]]));
    spans.push({ start: match.index!, end: match.index! + match[0].length, text: match[0] });
  }
  const relatives: Record<string, number> = { anteontem: -2, ontem: -1, hoje: 0, hj: 0, amanha: 1 };
  for (const match of text.matchAll(/\b(anteontem|ontem|hoje|hj|amanha)\b/g)) {
    dates.push(field('identified', addCalendarDays(today, relatives[match[1]]), [match[0]]));
    spans.push({ start: match.index!, end: match.index! + match[0].length, text: match[0] });
  }
  for (const match of text.matchAll(/\b(?:no\s+)?dia\s+(\d{1,2})\b/g)) {
    const value = `${today.slice(0, 8)}${match[1].padStart(2, '0')}`;
    dates.push(field('ambiguous', isCalendarDate(value) ? value : null, [match[0]]));
    spans.push({ start: match.index!, end: match.index! + match[0].length, text: match[0] });
  }
  if (dates.length === 0) return { result: field('suggested', today, [`Data padrão: ${today}`]), spans };
  const distinct = new Set(dates.map((item) => item.value));
  if (distinct.size > 1) return { result: field<string>('ambiguous', null, dates.flatMap((item) => item.evidence)), spans };
  return { result: dates.find((item) => item.status === 'ambiguous') ?? dates[0], spans };
}

function interpretMoney(text: string, dateSpans: Span[]): { result: ParsedField<number>; spans: MoneyCandidate[]; multiple: boolean } {
  const candidates: MoneyCandidate[] = [];
  const masked = (start: number, end: number) => dateSpans.some((span) => start < span.end && end > span.start);
  const addCandidate = (match: RegExpMatchArray, numericText: string, wordValue?: number) => {
    const start = match.index!;
    const end = start + match[0].length;
    if (masked(start, end) || candidates.some((span) => start < span.end && end > span.start)) return;
    const before = text.slice(Math.max(0, start - 45), start);
    const after = text.slice(end, end + 35);
    if (/\b(?:final|cartao|conta|agencia|cpf|id)\s*$/.test(before)) return;
    const total = /\b(?:total|valor\s+total)\s*(?:(?:de|foi|e)\s*)?:?\s*$/.test(before);
    const currency = /r\$|reais?|contos?|pila(?:s)?/.test(match[0]);
    const unit = /^\s*(?:cada|por\s+unidade)\b/.test(after);
    const quantity = /^\s+(?:lanches?|unidades?|itens?|pessoas?|ingressos?|parcelas?|dias?|meses?)\b/.test(after);
    if (quantity && !currency && !total) return;
    let value: number | null = null;
    try { value = wordValue === undefined ? parseBrlCents(numericText) : wordValue * 100; }
    catch { /* An uncertain number is retained as ambiguous evidence. */ }
    if (value !== null && (!Number.isSafeInteger(value) || value <= 0)) value = null;
    const negative = /-\s*$/.test(before);
    candidates.push({ start, end, text: match[0], value, rank: total ? 100 : currency ? 50 : /\b(?:por|paguei|pagou|gastei|total|gastou)\s*(?:os\s+)?$/.test(before) ? 30 : 10, unit, ambiguous: value === null || negative });
  };
  const writtenNumber = `(?:${wordPattern})(?:\\s+(?:e\\s+)?(?:${wordPattern}))*`;
  const compoundRegex = new RegExp(`\\b(\\d+|${writtenNumber})\\s+reais?\\s+e\\s+(\\d{1,2}|${writtenNumber})\\s+centavos?\\b`, 'g');
  for (const match of text.matchAll(compoundRegex)) {
    const start = match.index!;
    const end = start + match[0].length;
    if (masked(start, end)) continue;
    const whole = /^\d+$/.test(match[1]) ? Number(match[1]) : readNumberWords(match[1]);
    const cents = /^\d+$/.test(match[2]) ? Number(match[2]) : readNumberWords(match[2]);
    const amount = whole * 100 + cents;
    const valid = Number.isSafeInteger(amount) && amount > 0 && cents < 100;
    candidates.push({ start, end, text: match[0], value: valid ? amount : null, rank: 50, unit: false, ambiguous: !valid });
  }
  for (const match of text.matchAll(/(?:r\$\s*)?\b\d+(?:[.,]\d+)*(?:\s*(?:reais?|contos?|pila(?:s)?))?\b/g)) addCandidate(match, match[0].replace(/r\$|reais?|contos?|pila(?:s)?/g, '').trim());
  const wordsRegex = new RegExp(`\\b(?:${wordPattern})(?:\\s+(?:e\\s+)?(?:${wordPattern}))*(?:\\s+reais?)?\\b`, 'g');
  for (const match of text.matchAll(wordsRegex)) {
    const before = text.slice(Math.max(0, match.index! - 35), match.index!);
    const hasCurrency = /\breais?\b/.test(match[0]);
    if (!hasCurrency && !/\b(?:pagou|paguei|gastei|gastou|total|por)\s*(?:os?\s+)?$/.test(before)) continue;
    addCandidate(match, match[0], readNumberWords(match[0].replace(/\s+reais?$/, '')));
  }
  if (candidates.length === 0) return { result: field('missing'), spans: candidates, multiple: false };
  const correction = /\b(?:na\s+verdade|corrigindo|correcao|o\s+correto\s+e)\b/.exec(text);
  if (correction) {
    const corrected = candidates.filter((candidate) => candidate.start > correction.index && !candidate.unit);
    if (corrected.length === 1) {
      const chosen = corrected[0];
      return { result: field(chosen.ambiguous ? 'ambiguous' : 'identified', chosen.value, candidates.map((candidate) => candidate.text)), spans: candidates, multiple: false };
    }
  }
  const total = candidates.filter((candidate) => candidate.rank === 100);
  const cashBack = /\b(?:troco|desconto|de\s+volta|recebeu)\b/.test(text) && candidates.length > 1;
  const multiple = !total.length && !cashBack && !candidates.some((candidate) => candidate.unit) && candidates.length > 1 && (/\bpagaram\b/.test(text) || /[,;].*\b\p{L}+[\s\p{L}]*\d/u.test(text));
  if (cashBack || multiple || total.length > 1) return { result: field<number>('ambiguous', null, candidates.map((candidate) => candidate.text)), spans: candidates, multiple };
  const eligible = total.length ? total : candidates.filter((candidate) => !candidate.unit);
  const ranked = [...eligible].sort((a, b) => b.rank - a.rank);
  if (!ranked.length || (ranked.length > 1 && !total.length)) return { result: field<number>('ambiguous', null, candidates.map((candidate) => candidate.text)), spans: candidates, multiple: false };
  const chosen = ranked[0];
  return { result: field(chosen.ambiguous ? 'ambiguous' : 'identified', chosen.value, [chosen.text]), spans: candidates, multiple: false };
}

function interpretPayer(text: string, mentions: Mention[], ownerAvailable: boolean, ownerId: string): ParsedField<string> {
  const claims: { id: string | null; evidence: string; index: number; ambiguous: boolean }[] = [];
  const buyers: Mention[] = [];
  let negated = false;
  for (const mention of mentions) {
    const before = text.slice(Math.max(0, mention.start - 55), mention.start);
    const after = text.slice(mention.end, mention.end + 45);
    if (/^\s+nao\s+(?:pagou|comprou)\b/.test(after)) { negated = true; continue; }
    if (/^\s+(?:pagou|bancou|adiantou)\b/.test(after) || /\b(?:quem\s+pagou\s+foi|pag[oa]s?\s+por|pagador(?:a)?(?:\s+foi)?)\s+(?:[ao]\s+)?$/.test(before)) {
      claims.push({ id: mention.ids.length === 1 ? mention.ids[0] : null, evidence: `${before.slice(-25)}${mention.text}${after.slice(0, 15)}`.trim(), index: mention.start, ambiguous: mention.ids.length !== 1 });
    } else if (/^\s+(?:comprou|gastou)\b/.test(after)) buyers.push(mention);
  }
  for (const match of text.matchAll(/\b(?:eu\s+)?(?:paguei|gastei|banquei|adiantei)\b|\bpag[oa]s?\s+por\s+(?:mim|eu)\b/g)) {
    const before = text.slice(Math.max(0, match.index! - 12), match.index!);
    if (/\bnao\s*$/.test(before)) { negated = true; continue; }
    claims.push({ id: ownerAvailable ? ownerId : null, evidence: match[0], index: match.index!, ambiguous: !ownerAvailable });
  }
  const claimIds = new Set(claims.map((claim) => claim.id));
  if (claimIds.size > 1 && /\b(?:mas|na verdade|corrigindo)\b/.test(text)) {
    const last = [...claims].sort((a, b) => b.index - a.index)[0];
    return field(last.ambiguous ? 'ambiguous' : 'identified', last.id, [last.evidence]);
  }
  if (claims.length) {
    if (claimIds.size !== 1 || claims.some((claim) => claim.ambiguous)) return field<string>('ambiguous', null, claims.map((claim) => claim.evidence));
    return field('identified', claims[0].id, claims.map((claim) => claim.evidence));
  }
  if (buyers.length === 1 && buyers[0].ids.length === 1 && !negated) return field('suggested', buyers[0].ids[0], [`${buyers[0].text} comprou`]);
  if (mentions.length || /\b(?:pagou|pagaram|paguei|gastei|pagos?\s+por)\b/.test(text) || negated) return field<string>('ambiguous', null, mentions.map((mention) => mention.text));
  return field('missing');
}

function interpretParticipants(text: string, mentions: Mention[], context: ParseContext): ParsedField<string[]> {
  const split = /\b(?:(?:dividid[oa]s?|ratead[oa]s?|dividir|ratear)(?:\s+igualmente)?\s+entre|responsaveis?\s*:?|(?:somente|so)\s+para)\s*/.exec(text);
  if (!split) return field('missing');
  const start = split.index + split[0].length;
  const section = text.slice(start).split(/[.;]/)[0];
  const end = start + section.length;
  if (/\btodos(?:\s+do\s+grupo)?\b/.test(section) && context.groupId && context.memberIds?.length) return field('identified', [...context.memberIds].sort(), [section.trim()]);
  const selected = mentions.filter((mention) => mention.start >= start && mention.end <= end);
  const ids = selected.flatMap((mention) => mention.ids.length === 1 ? mention.ids : []);
  let ambiguous = selected.some((mention) => mention.ids.length !== 1);
  const ownerMention = /\b(?:eu|mim|voce)\b/.test(section);
  if (ownerMention) {
    if (!context.groupId || context.memberIds?.includes(context.ownerId)) ids.push(context.ownerId);
    else ambiguous = true;
  }
  let remainder = section;
  for (const mention of [...selected].sort((a, b) => b.start - a.start)) remainder = `${remainder.slice(0, mention.start - start)} ${remainder.slice(mention.end - start)}`;
  remainder = remainder.replace(/\b(?:eu|mim|voce|e|a|o|os|as|igualmente|partes|iguais)\b/g, '').replace(/[\s,\-—]/g, '');
  if (remainder || !ids.length) ambiguous = true;
  return field(ambiguous ? 'ambiguous' : 'identified', ids.length ? [...new Set(ids)].sort() : null, [section.trim()]);
}

function interpretDescription(original: string, text: string, mentions: Mention[], moneySpans: Span[], dateSpans: Span[]): ParsedField<string> {
  let end = text.length;
  for (const pattern of [/\b(?:dividid[oa]s?|ratead[oa]s?|dividir)(?:\s+igualmente)?\s+entre\b/, /\bquem\s+pagou\s+foi\b/, /\bpag[oa]s?\s+por\b/, /\bmas\s+(?:eu\s+)?paguei\b/]) {
    const match = pattern.exec(text);
    if (match) end = Math.min(end, match.index);
  }
  const mask = Array.from(original.slice(0, end));
  for (const span of [...mentions, ...moneySpans, ...dateSpans]) {
    for (let index = span.start; index < Math.min(span.end, end); index++) mask[index] = ' ';
  }
  let value = mask.join('').replace(/\b(?:R\$|reais?|contos?|pila(?:s)?)\b/gi, ' ');
  value = value.replace(/\b(?:paguei|gastei|banquei|adiantei|pagou|pagaram|comprou|gastou|total|eu|ontem|hoje|hj)\b/gi, ' ').replace(/\b(?:n[aã]o|cart[aã]o\s+final\s+\d+)\b/gi, ' ');
  value = value.replace(/^[\s,;:.\-—]+|[\s,;:.\-—]+$/g, '').replace(/\s+/g, ' ');
  const glue = /^(?:por|no|na|nos|nas|de|do|da|dos|das|em|com|a|o|os|as|foi|pelo|pela)\s+|\s+(?:por|no|na|de|em|com|a|o|os|as)$/gi;
  let previous = '';
  while (previous !== value) { previous = value; value = value.replace(glue, '').trim(); }
  if (!/[\p{L}]/u.test(value) || /^(?:de volta|recebeu|pagamento)$/i.test(value)) return field('missing');
  // A bare unknown subject followed by "pagou" is a payer question, not a description.
  if (/^\s*[\p{L}]+(?:\s+[\p{L}]+)?\s+pagou\b/u.test(text) && !mentions.length && !/\b(?:no|na|de|por)\s+[\p{L}]/u.test(text)) return field('missing');
  return field('identified', value.charAt(0).toLocaleUpperCase('pt-BR') + value.slice(1), [original.slice(0, end).trim()]);
}

export function parseDescription(original: string, context: ParseContext): ParsedDraft {
  const text = fold(original);
  const people = context.people.filter((person) => !person.archived && (!context.groupId || context.memberIds?.includes(person.id)));
  const mentions = findMentions(text, people);
  const dates = interpretDate(text, context.today);
  const money = interpretMoney(text, dates.spans);
  const payer = interpretPayer(text, mentions, people.some((person) => person.id === context.ownerId), context.ownerId);
  const participants = interpretParticipants(text, mentions, context);
  let kind: ParsedDraft['kind'] = 'expense';
  const questions: string[] = [];
  if (/\bse\s+.+\b(?:pagar|comprar|gastar)\b|\b(?:se pagar|quando pagar|pretendo|vou pagar|vai pagar|vamos pagar|ira pagar|iria pagar|pagara)\b/.test(text)) {
    kind = 'hypothetical'; questions.push('Este gasto já foi pago? Registre somente depois de confirmar a realização.');
  } else if (/\b(?:me\s+devolveu|me\s+reembolsou|me\s+acertou|acertou\s+comigo)\b/.test(text)) {
    kind = 'settlement'; questions.push('Você quer registrar este valor como um acerto de uma pendência?');
  } else if (/\bpix\b/.test(text) && !/\b(?:pagou|paguei|compra|comprei|mercado|restaurante|almoço|almoco)\b/.test(text)) {
    kind = 'ambiguous'; questions.push('Este Pix foi uma despesa ou um acerto entre pessoas?');
  } else if (money.multiple || /\bpagaram\b/.test(text)) {
    kind = 'multiple'; questions.push('Qual gasto você quer registrar primeiro? Registre um lançamento por vez.');
  }
  const description = interpretDescription(original, text, mentions, money.spans, dates.spans);
  if (description.status === 'missing') questions.push('Qual foi o gasto?');
  if (money.result.status === 'missing') questions.push('Qual foi o valor total pago?');
  else if (money.result.status === 'ambiguous' && kind !== 'multiple') questions.push('Qual foi o total efetivamente pago, considerando troco, descontos e valores unitários?');
  if (dates.result.status === 'ambiguous') questions.push('Em qual data completa o gasto foi pago?');
  if (payer.status === 'missing' || payer.status === 'ambiguous') questions.push('Quem pagou este gasto? Escolha uma pessoa cadastrada.');
  if (participants.status === 'missing' || participants.status === 'ambiguous') questions.push('Quem deve arcar com este gasto e como ele será dividido?');
  const complete = (item: ParsedField<unknown>) => item.value !== null && item.status !== 'missing' && item.status !== 'ambiguous';
  return { text: original, parserVersion: PARSER_VERSION, revision: context.revision ?? 0, kind, description, amountCents: money.result, date: dates.result, payerId: payer, participantIds: participants, questions, ready: kind === 'expense' && [description, money.result, dates.result, payer, participants].every(complete) };
}

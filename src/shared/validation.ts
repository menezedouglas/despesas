import { z } from 'zod';
export const idSchema = z.string().min(1).max(200);
export const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const d = new Date(value + 'T12:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}, 'Informe uma data válida.');
export const centsSchema = z.number().int().positive().max(1_000_000_000_000).safe();
export const keySchema = z.string().min(8).max(200);
const versionSchema = z.number().int().positive();
export const expenseSchema = z.object({ key: keySchema, id: idSchema.optional(), expectedVersion: versionSchema.optional(), description: z.string().trim().min(1).max(300), date: dateSchema, amountCents: centsSchema, payerId: idSchema, groupId: idSchema.nullable(), accountId:idSchema.nullable().optional(), shares: z.array(z.object({ personId: idSchema, amountCents: z.number().int().min(0).max(1_000_000_000_000).safe() }).strict()).min(1).max(500), category: z.string().trim().max(80).default('Outros'), note: z.string().max(3000).default(''), method: z.enum(['manual','interpreted','imported']), sourceText: z.string().max(5000).default(''), parserVersion: z.string().max(80).default(''), movementId: idSchema.optional() }).strict();
export const personSchema = z.object({ id: idSchema.optional(), expectedVersion: versionSchema.optional(), name: z.string().trim().min(1).max(100), aliases: z.array(z.string().trim().min(1).max(100)).max(30), archived: z.boolean() }).strict();
export const groupSchema = z.object({ id: idSchema.optional(), expectedVersion: versionSchema.optional(), name: z.string().trim().min(1).max(100), memberIds: z.array(idSchema).max(500), archived: z.boolean() }).strict();
export const settlementSchema = z.object({ key: keySchema, fromId: idSchema, toId: idSchema, groupId: idSchema.nullable(), amountCents: centsSchema, date: dateSchema }).strict();
export const cancelSchema = z.object({ key: keySchema, id: idSchema, expectedVersion: versionSchema }).strict();
export const preferencesSchema = z.object({ theme: z.enum(['light','dark','system']), timezone: z.string().max(100).refine(v => { try { new Intl.DateTimeFormat('en',{ timeZone:v }); return true; } catch { return false; } }, 'Fuso horário inválido.') }).strict();
export const interpretationSchema = z.object({ text: z.string().max(5000), groupId: idSchema.nullable(), revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER) }).strict();
export const reviewSchema = z.object({ key: keySchema, id: idSchema, action: z.enum(['ignore','restore','link']), expenseId: idSchema.optional() }).strict();
export const bankConfigurationSchema = z.object({ itemIds: z.array(idSchema).max(5), accountIds: z.array(idSchema).max(100) }).strict();
export const importPeriodSchema=z.object({dateFrom:dateSchema,dateTo:dateSchema}).strict().refine(period=>period.dateFrom<=period.dateTo,{message:'A data inicial deve ser anterior ou igual à data final.',path:['dateTo']});
export const accountSettingsSchema=z.object({accountId:idSchema,defaultPersonId:idSchema.nullable(),paymentAccountId:idSchema.nullable()}).strict();
export const billSettingsSchema=z.object({billId:idSchema,paymentAccountId:idSchema.nullable()}).strict();
export function publicError(error: unknown): string {
  if (error instanceof z.ZodError) return 'Confira os campos informados. ' + error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join(' ');
  if (error instanceof Error && error.message.startsWith('BUSINESS:')) return error.message.slice(9);
  return 'Não foi possível concluir a operação. Seu rascunho foi preservado. Tente novamente.';
}
export function business(message: string): never { throw new Error('BUSINESS:' + message); }

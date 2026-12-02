import { z } from 'zod';

export const categories = ['Food', 'Transport', 'Stay', 'Shopping', 'Activities', 'Other'];
const text = z.string();
const optionalText = text.nullable();
const category = z.enum(categories);
const fixed = z.strictObject({user_id: text, amount_paise: text, note: text});

export const intentResponse = z.strictObject({
  clarification: optionalText,
  intent: z.strictObject({
    description: text, category, payer_id: text, total_before_tax_paise: optionalText, quoted_total_paise: text,
    tax_rate_bps: z.number().int(), tax_inclusive: z.boolean(),
    fixed_allocations: z.array(fixed),
    remaining_split_mode: z.enum(['equal','fixed_plus_equal','fixed_only']),
    remaining_participants: z.array(text), occurred_at: optionalText, payment_ref_id: optionalText
  }).nullable()
});

export const receiptResponse = z.strictObject({
  merchant_name: text, category, total_paise: text, subtotal_paise: text,
  occurred_at: optionalText, payment_ref_id: optionalText,
  line_items: z.array(z.strictObject({name:text, quantity:z.number().int(), unit_price_paise:text})),
  adjustments: z.array(z.strictObject({label:text, amount_paise:text}))
});

export const coachResponse = z.strictObject({wording:z.enum(['direct','planning'])});

const money = z.string().regex(/^(0|[1-9]\d{0,18})$/).refine(x => /^\d+$/.test(x) && BigInt(x) <= 9223372036854775807n);
const signedMoney = z.string().regex(/^(0|-?[1-9]\d{0,18})$/).refine(x => {
  if (!/^-?\d+$/.test(x)) return false;
  const v = BigInt(x);
  return v >= -9223372036854775808n && v <= 9223372036854775807n;
});
const label = z.string().trim().min(1).max(200);
export const draftSchema = z.strictObject({
  merchant:label, category, payer:label, occurred:z.iso.datetime({offset:true}),
  reference:z.string().max(180).nullable(), declared:money.nullable(),
  rule:z.strictObject({
    subtotal:money, taxBps:z.number().int().min(0).max(10000), inclusive:z.boolean(),
    fixed:z.array(z.strictObject({user:label,amount:money,note:z.string().max(200)})).max(500),
    rest:z.array(label).max(500),
    items:z.array(z.strictObject({id:label,name:label,quantity:z.number().int().min(1).max(1000000),unit:money})).max(500),
    adjustments:z.array(z.strictObject({label,amount:signedMoney})).max(100)
  })
});

export function rosterEntries(roster) {
  if (!Array.isArray(roster) || !roster.length) throw new Error('An active group roster is required.');
  return roster.map(member => {
    const id = member.user_id || member.id || member.user;
    const name = member.name || member.display_name || member.displayName;
    if (typeof id !== 'string' || typeof name !== 'string' || !id || !name) throw new Error('Invalid active group roster.');
    return {id, name, aliases:(Array.isArray(member.aliases) ? member.aliases : member.alias ? [member.alias] : []).map(a => typeof a === 'string' ? a : a.alias).filter(Boolean)};
  });
}

export function validateDraft(draft, roster) {
  const result = draftSchema.safeParse(draft);
  if (!result.success) throw new Error('Draft fields could not be validated. Review the amount, date and receipt details.');
  const {payer,rule} = result.data;
  const active = new Set(roster.map(member => member.id));
  const participants = [...rule.rest, ...rule.fixed.map(entry => entry.user)];
  if (!active.has(payer) || participants.some(id => !active.has(id))) throw new Error('Draft references a member outside the active group.');
  if (participants.length !== new Set(participants).size || (!participants.length && !rule.items.length)) throw new Error('Review the participants before continuing.');
  if (BigInt(rule.subtotal) <= 0n || (draft.declared !== null && BigInt(draft.declared) <= 0n)) throw new Error('The receipt needs a positive amount.');
  const fixedTotal = rule.fixed.reduce((sum, row) => sum + BigInt(row.amount), 0n);
  if (fixedTotal > BigInt(rule.subtotal) || (!rule.rest.length && !rule.items.length && fixedTotal !== BigInt(rule.subtotal))) throw new Error('Fixed shares do not fit the bill.');
  return result.data;
}

export function openAiSchema(schema) {
  const result = z.toJSONSchema(schema, {target:'draft-7'});
  delete result.$schema;
  // The OpenAI strict schema dialect accepts integer types but not int range
  // annotations emitted by Zod. The runtime Zod parser enforces them locally.
  function scrub(node) {
    if (!node || typeof node !== 'object') return;
    delete node.minimum;
    delete node.maximum;
    for (const child of Object.values(node)) scrub(child);
  }
  scrub(result);
  return result;
}

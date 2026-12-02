import {createHash} from 'node:crypto';
import digests from './fixtures/digests.json' with {type:'json'};
import {receipts} from './fixtures/catalog.mjs';

const ask = clarification => ({clarification});
const normalize = s => s.normalize('NFKC').replace(/[’']/g,"'").toLowerCase().trim();
const quote = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const amountPart = String.raw`\d[\d,]*(?:\.\d+)?`;
const rupees = new RegExp(String.raw`(?:₹|\bINR\b|\bRs\.?\s*)\s*(${amountPart})|\b(${amountPart})\s*(?:rupees?|rupaye|rs)\b`,'gi');
const firstNumber = new RegExp(String.raw`\b(${amountPart})(?![\d.])`,'g');

function paise(amount) {
  const match = /^(\d+(?:,\d+)*)(?:\.(\d{1,2}))?$/.exec(amount);
  if (!match || (amount.includes(',') && !/^(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?$/.test(amount))) return null;
  const value = BigInt(match[1].replaceAll(',','')) * 100n + BigInt((match[2] || '').padEnd(2,'0'));
  return value.toString();
}

function namesFor(member) {
  return [...new Set([member.name,...member.aliases,member.name.split(/\s+/)[0]].map(normalize).filter(Boolean))];
}
function resolveName(name, roster, me) {
  const clean = normalize(name).replace(/^the\s+/, '');
  if (/^(i|me|myself|maine|main|my)$/.test(clean)) return me;
  const exact = roster.filter(member => namesFor(member).includes(clean));
  return exact.length === 1 ? exact[0].id : null;
}
function resolveList(chunk, roster, me) {
  let list = chunk.trim().replace(/\b(?:split|divide|share|equally|evenly|only|ke beech|mein|me)\s*$/i,'');
  if (/^(?:all|everyone|everybody|sab|all of us)$/i.test(list.trim())) return roster.map(m => m.id);
  const parts = list.split(/\s*(?:,|\band\b|\baur\b|&)\s*/i).filter(Boolean);
  const ids = parts.map(word => resolveName(word.trim(),roster,me));
  return ids.every(Boolean) && ids.length === new Set(ids).size ? ids : null;
}

function categoryFor(text) {
  const categories = [
    ['Food', /breakfast|lunch|dinner|cafe|restaurant|mocktail|food|pizza|khana|coffee|paneer|shack|snack|grocer/i],
    ['Transport', /cab|taxi|uber|ride|auto|train|bus|petrol|flight|fuel|transport/i],
    ['Stay', /hotel|airbnb|villa|hostel|stay|rent/i], ['Shopping', /shop|souvenir|market/i],
    ['Activities', /ticket|museum|tour|surf|kayak|activity|activities/i]
  ];
  return categories.find(([,pattern]) => pattern.test(text))?.[0] || 'Other';
}

function merchantFor(text) {
  const named = /\b(?:at|for|on)\s+(?:the\s+)?([^₹\d.!?;\n,]+)/i.exec(text)?.[1]?.split(/\b(?:with|and|split|excluding|except|among|between|including|plus|before|after|paid|cost|total|for everyone)\b/i)[0].trim();
  const fallback = /\b(breakfast|lunch|dinner|taxi|cab|uber|villa|hotel|groceries|snacks|mocktail|coffee|petrol|tickets|khana|pizza)\b/i.exec(text)?.[1];
  const candidate = named?.replace(/[\s:,]+$/,'') || fallback || 'Group expense';
  return candidate[0].toUpperCase() + candidate.slice(1,120);
}

function payerFor(text, roster, me) {
  if (/\b(?:or|ya)\b[^.!?;]{0,25}\b(?:paid|pays?|ne)\b/i.test(text)) return null;
  if (/\b(?:i\s+(?:paid|spent|bought)|maine\b|paid\s+by\s+me\b)/i.test(text)) return me;
  const matches = [];
  for (const member of roster) {
    for (const alias of namesFor(member)) {
      const n = quote(alias);
      if (new RegExp(String.raw`(?:^|[^\p{L}\d_])${n}(?![\p{L}\d_])\s+(?:paid|pays?|spent|bought|ne\b)|\bpaid\s+by\s+${n}(?![\p{L}\d_])`,'iu').test(text)) matches.push(member.id);
    }
  }
  const unique = [...new Set(matches)];
  return unique.length === 1 ? unique[0] : null;
}

export function demoParse(text, roster, me, occurred) {
  if (/[?]/.test(text) || /\b(?:maybe|not sure|uncertain|either)\b/i.test(text)) return ask('Which payer, amount and participants should I use?');
  const payer = payerFor(text,roster,me);
  if (!payer) return ask('Who paid for the expense? Use one full member name or “I paid”.');
  const withoutPercentages = text.replace(/\d+(?:\.\d+)?\s*%/g, '');
  let amounts = [...withoutPercentages.matchAll(rupees)].map(x => x[1] || x[2]);
  if (!amounts.length) amounts = [...withoutPercentages.matchAll(firstNumber)].map(x => x[1]);
  if (!amounts.length) return ask('What was the total amount in rupees?');
  if (/(?:^|\s)-\s*(?:₹|rs|inr|\d)|(?:₹|rs|inr)\s*-/i.test(text)) return ask('Enter a positive bill amount.');
  const values = amounts.map(paise);
  if (values.some(v => !v || BigInt(v) <= 0n || BigInt(v) > 9223372036854775807n)) return ask('Enter a positive rupee amount with at most two decimal places.');
  let taxBps = 0;
  const tax = /(?:GST|tax)\s*(?:of|at|@)?\s*(\d+(?:\.\d+)?)\s*%|(\d+(?:\.\d+)?)\s*%\s*(?:GST|tax)/i.exec(text);
  if (tax) {
    const scaled = paise(tax[1] || tax[2]);
    if (!scaled || BigInt(scaled) > 10000n) return ask('What tax rate should I use, to two decimal places?');
    taxBps = Number(scaled);
  } else if (/\bGST\b|\b(?:plus|add|including|inclusive of|extra)\s+tax\b/i.test(text)) return ask('What tax rate applies?');
  const inclusive = /\b(?:inclusive|including|includes|included|tax-included)\b/i.test(text);
  const extra = /\b(?:extra|before tax|pre-tax|plus|add|additional|exclusive)\b|\+\s*\d/i.test(text);
  if (taxBps && inclusive === extra) return ask('Does the quoted amount include GST, or should GST be added?');
  const fixed = [];
  for (const member of roster) {
    const aliases = namesFor(member).map(quote).join('|');
    const pattern = new RegExp(String.raw`(?:^|[^\p{L}\d_])(${aliases})(?![\p{L}\d_])\s+(?:(?:has|had|owes|pays\s+only|takes|share\s+is|only\s+owes)\s+)(?:only\s+)?(?:a\s+)?(?:₹|rs\.?|INR)?\s*(${amountPart})`,'iu');
    const match = pattern.exec(text);
    if (match) {
      if (!resolveName(match[1],roster,me)) return ask('Which member should receive the fixed share? Use their full name.');
      const amount = paise(match[2]);
      if (!amount) return ask('What is the exact fixed share?');
      fixed.push({user:member.id,amount,note:'Fixed share'});
    }
  }
  if (values.length > 1 && !fixed.length) return ask('Which amount is the bill total, and who has a fixed share?');
  if (fixed.length && values.length > fixed.length + 2) return ask('Which amounts are fixed shares, and what is the bill total?');
  if (fixed.reduce((sum,row) => sum + BigInt(row.amount),0n) > BigInt(values[0])) return ask('The fixed shares exceed the bill. What should the total and fixed allocations be?');
  const byDefault = roster.map(m => m.id);
  let rest = byDefault;
  const exclusion = /\b(?:except|excluding|without|exclude|skip|other than)\s+(.+?)(?=[.;!?\n]|$)/i.exec(text);
  const hinglishExclusion = /\b([\p{L}][\p{L} ]*?)\s+ko\s+chhod\s+ke\b/iu.exec(text);
  const inclusion = /\b(?:among|between|split\s+(?:equally\s+)?with|shared\s+with|split\s+only\s+among)\s+(.+?)(?=[.;!?\n]|$)/i.exec(text);
  const all = /\b(?:everyone|everybody|sab|equally|equally among all|evenly|all of us)\b/i.test(text);
  if (exclusion || hinglishExclusion) {
    let excluded;
    if (exclusion) excluded = resolveList(exclusion[1],roster,me);
    else {
      const candidates = roster.filter(person => namesFor(person).some(n => new RegExp(String.raw`\b${quote(n)}\s+ko\s+chhod\s+ke\b`,'i').test(text)));
      if (candidates.length === 1) excluded = [candidates[0].id];
    }
    if (!excluded?.length) return ask('Who should be excluded? Use the full names of group members.');
    rest = byDefault.filter(id => !excluded.includes(id));
  } else if (inclusion) {
    const participants = resolveList(inclusion[1],roster,me);
    if (!participants?.length) return ask('Which group members should share this expense?');
    rest = participants;
  } else if (!all) return ask('Should everyone split this equally, or which members should share it?');
  rest = rest.filter(id => !fixed.some(row => row.user === id));
  if (!rest.length && fixed.reduce((sum,row) => sum + BigInt(row.amount),0n) !== BigInt(values[0])) return ask('Who should split the remaining amount?');
  return {draft:{merchant:merchantFor(text),category:categoryFor(text),payer,occurred,reference:null,declared:null,
    rule:{subtotal:values[0],taxBps,inclusive,fixed,rest,items:[],adjustments:[]}}};
}

export function demoReceipt(buffer) {
  const hash = createHash('sha256').update(buffer).digest('hex');
  return structuredClone(receipts[digests[hash] || 'simple']);
}

export function demoEmbedding(draft) {
  let merchant = normalize(draft.merchant || '');
  if (/^(goa beach shack|baga bay foods pvt\.? ltd\.?)$/.test(merchant)) merchant = 'baga beach kitchen';
  const vector = new Array(1536).fill(0);
  function add(term,weight) {
    const hash = createHash('sha256').update(term).digest();
    vector[hash.readUInt16BE(0)%vector.length] += weight;
  }
  add('merchant/'+merchant,8);
  add('category/'+draft.category,2);
  for (const word of merchant.split(/\W+/).filter(Boolean)) add('word/'+word,1);
  for (const item of draft.rule?.items || []) add('item/'+normalize(item.name),1);
  const length = Math.hypot(...vector);
  return vector.map(v => v/length);
}

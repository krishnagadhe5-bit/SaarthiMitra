import type { Lang } from '../types';
import { HI } from './phrases.hi';
import { MR } from './phrases.mr';
import { HI_EXTRA } from './phrases.extra.hi';
import { MR_EXTRA } from './phrases.extra.mr';
import { HI_LOGS } from './phrases.logs.hi';
import { MR_LOGS } from './phrases.logs.mr';
import { HI_SERVICES } from './phrases.services.hi';
import { MR_SERVICES } from './phrases.services.mr';
import { HI_TOLLS } from './phrases.tolls.hi';
import { MR_TOLLS } from './phrases.tolls.mr';
import { HI_UI } from './phrases.ui.hi';
import { MR_UI } from './phrases.ui.mr';

/**
 * Phrase translation. Screens are written in English; every visible string is looked up here when the
 * language is Hindi or Marathi (see components/T.tsx, which translates Text, Alert and the shared inputs).
 *
 *  - Exact phrases: { 'Save': 'सहेजें' }
 *  - Templates for text with values: { 'Showing {} places within {} km': '{2} किमी के अंदर {1} जगहें' }
 *    `{}` matches any value in the English string; use {1}, {2} in the translation to place them in any order.
 *
 * A phrase that is missing from a table is shown in English (so nothing ever disappears).
 */
const tables: Record<Lang, Record<string, string>> = { en: {}, hi: { ...HI, ...HI_EXTRA, ...HI_LOGS, ...HI_SERVICES, ...HI_TOLLS, ...HI_UI }, mr: { ...MR, ...MR_EXTRA, ...MR_LOGS, ...MR_SERVICES, ...MR_TOLLS, ...MR_UI } };

interface Pattern { re: RegExp; out: string }
const compiled: Partial<Record<Lang, Pattern[]>> = {};

function patternsFor(lang: Lang): Pattern[] {
  const cached = compiled[lang];
  if (cached) return cached;
  const list: Pattern[] = [];
  // most specific (longest) templates first, so "Call {}" never hides "Call {} (national emergency number) first."
  const entries = Object.entries(tables[lang]).sort((a, b) => b[0].length - a[0].length);
  for (const [key, out] of entries) {
    if (!key.includes('{}')) continue;
    const src = key.split('{}').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.+?)');
    list.push({ re: new RegExp(`^${src}$`), out });
  }
  compiled[lang] = list;
  return list;
}

/** Translate one English phrase into `lang`. Returns the English text when no translation exists. */
export function tx(lang: Lang, text: string): string {
  if (lang === 'en' || !text) return text;
  const lead = text.match(/^\s*/)?.[0] ?? '';
  const tail = text.match(/\s*$/)?.[0] ?? '';
  const core = text.trim();
  if (!core) return text;
  const direct = tables[lang][core];
  if (direct) return lead + direct + tail;
  for (const p of patternsFor(lang)) {
    const m = p.re.exec(core);
    if (!m) continue;
    let i = 0;
    const filled = p.out.replace(/\{(\d)?\}/g, (_x, n: string | undefined) => {
      if (n) return m[Number(n)] ?? '';
      i += 1;
      return m[i] ?? '';
    });
    return lead + filled + tail;
  }
  return text;
}

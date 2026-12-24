// Report languages. Check ids, commands and code stay the same in every language, so scripts keep working.
import en from './en.js';

// Every check fully translated: name, why it matters and how to fix it.
const FULL = ['ar', 'zh', 'ja', 'ko', 'hi', 'es', 'fr', 'de', 'pt'];
// Interface, scores, categories and check names translated. The why and how-to-fix texts are still in English.
const NAMES_ONLY = ['bn', 'cs', 'el', 'fa', 'fil', 'he', 'id', 'it', 'ml', 'nl', 'pl', 'ro', 'ru', 'sv', 'ta', 'th', 'tr', 'uk', 'ur', 'vi'];
export const LANGUAGES = ['en', ...FULL, ...NAMES_ONLY];
export const isFull = (code) => code === 'en' || FULL.includes(code);
// Older or alternative codes for the same language.
const ALIASES = { iw: 'he', in: 'id', tl: 'fil', cmn: 'zh', jp: 'ja', kr: 'ko', ua: 'uk', gr: 'el', cz: 'cs' };
const loaded = { en };

/** "ar-AE", "AR" and "ar" all mean Arabic. Returns null for a language golive does not have. */
export function resolveLang(value = 'en') {
  const given = String(value).trim().toLowerCase().split(/[-_.]/)[0];
  const code = Object.hasOwn(ALIASES, given) ? ALIASES[given] : given;
  return LANGUAGES.includes(code) ? code : null;
}

export async function loadLang(value) {
  const code = resolveLang(value);
  if (!code) {
    throw Object.assign(new Error(`--lang: golive does not speak "${value}" yet. Run golive langs to see all ${LANGUAGES.length}.`), { code: 'USAGE' });
  }
  loaded[code] ??= (await import(`./${code}.js`)).default;
  return loaded[code];
}

/** Translator for a language that is already loaded. Falls back to English, key by key. */
export function ui(lang = 'en') {
  const pack = loaded[lang] || en;
  return (key, vars = {}) => {
    const v = pack.ui[key] ?? en.ui[key] ?? key;
    return typeof v === 'function' ? v(vars) : v.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
  };
}

export const direction = (lang = 'en') => (loaded[lang] || en).dir;
export const severityLabel = (lang, sev) => (loaded[lang] || en).severity[sev] || sev;

/** A copy of the report with its check names, risks, fixes and labels in another language. */
export async function localize(report, lang) {
  const pack = await loadLang(lang);
  const code = resolveLang(lang);
  if (code === 'en') return { ...report, lang: 'en' };
  const result = (r) => {
    const t = pack.checks[r.id];
    const out = Array.isArray(t) ? { ...r, title: t[0], risk: t[1], fix: t[2] } : { ...r, title: t || r.title };
    // Specialist findings keep their own English title and fix; the reason they matter is golive's.
    if (r.tool && pack.risks[r.category]) out.risk = pack.risks[r.category];
    if (r.stakeLabel) out.stakeLabel = pack.stakes[r.stake] || r.stakeLabel;
    return out;
  };
  return {
    ...report,
    lang: code,
    categories: report.categories.map((c) => ({ ...c, label: pack.categories[c.key] || c.label })),
    results: report.results.map(result),
    priorities: report.priorities.map(result),
    ...(report.suite ? { suite: report.suite.map((s) => ({ ...s, label: pack.tools[s.name] || s.label })) } : {}),
  };
}

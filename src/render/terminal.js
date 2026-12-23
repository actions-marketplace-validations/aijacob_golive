import { c, padEnd, padStart, cmdName, visibleLength as visible } from '../ansi.js';
import { bigNumber } from './bigdigits.js';
import { VERSION } from '../version.js';
import { ui, severityLabel } from '../i18n/index.js';

const TAGLINE = "Don't launch. golive.";
const W = 76;

export function verdictStyle(verdict) {
  if (verdict === 'GO') return { color: c.lime, pill: c.onLime };
  if (verdict === 'CAUTION') return { color: c.amber, pill: c.onAmber };
  return { color: c.red, pill: c.onRed };
}

export function scoreColor(score) {
  if (score >= 85) return c.lime;
  if (score >= 65) return c.amber;
  return c.red;
}

export function header(sub = '') {
  const left = `${c.lime('●')} ${c.bold(c.paper('golive'))} ${c.faint('v' + VERSION)}`;
  const right = c.muted(sub || TAGLINE);
  const gap = Math.max(2, W - 2 - visible(left) - visible(right));
  return `\n  ${left}${c.faint(' ' + '·'.repeat(gap - 2) + ' ')}${right}\n`;
}

export function bar(score, width = 22) {
  const filled = Math.round((score / 100) * width);
  return scoreColor(score)('█'.repeat(filled)) + c.faint('░'.repeat(width - filled));
}

const SEV_TAG = {
  critical: (s) => c.red(s),
  high: (s) => c.amber(s),
  medium: (s) => c.paper(s),
  low: (s) => c.muted(s),
};

export function renderReport(report, { all = false, top = 5, hints = true } = {}) {
  const out = [];
  const t = ui(report.lang);
  const { color, pill } = verdictStyle(report.verdict);
  out.push(header());
  const checksRun = report.results.filter((r) => r.status !== 'skip').length;
  out.push(`  ${c.bold(c.paper(report.target))}${c.muted(`  ·  ${t('profile', { name: report.profile })}  ·  ${t('checks', { n: checksRun })}  ·  ${(report.durationMs / 1000).toFixed(1)}s`)}`);
  if (report.title) out.push(`  ${c.muted(truncate(report.title, W - 4))}`);
  out.push('');

  const digits = bigNumber(report.score);
  const verdictLine = [
    `${pill(` ${report.verdict} `)}  ${c.muted(t('grade'))} ${c.bold(color(report.grade))}`,
    verdictSubtitle(report),
    '',
  ];
  digits.forEach((d, i) => out.push(`  ${color(d)}    ${verdictLine[i] || ''}`));
  out.push('');

  const labelW = Math.max(...report.categories.map((cat) => visible(cat.label))) + 2;
  for (const cat of report.categories) {
    out.push(`  ${padEnd(c.paper(cat.label), labelW)} ${bar(cat.score)}  ${padStart(scoreColor(cat.score)(String(cat.score)), 3)}${cat.counts.fail ? c.red(`  ${t('nFailed', { n: cat.counts.fail })}`) : ''}`);
  }
  out.push('');

  if (report.suite) out.push(...renderCrew(report, t));

  const items = all ? report.priorities : report.priorities.slice(0, top);
  if (items.length) {
    out.push(`  ${c.bold(c.paper(t('fixFirst')))}  ${c.muted(t('ranked'))}`);
    out.push('');
    items.forEach((p, i) => {
      const mark = p.status === 'fail' ? c.red('✗') : c.amber('!');
      const n = c.muted(padStart(String(i + 1), 2));
      const stake = c.muted(p.stakeLabel);
      const sev = SEV_TAG[p.severity](severityLabel(report.lang, p.severity));
      const left = `  ${n}  ${mark}  ${c.bold(c.paper(p.title))}`;
      const right = `${stake}  ${sev}`;
      out.push(`${padEnd(left, W - visible(right))}${right}`);
      if (p.detail) out.push(`        ${c.muted(truncate(p.detail, W - 8))}`);
      if (p.risk) for (const line of wrap(p.risk, W - 8)) out.push(`        ${c.paper(line)}`);
      if (p.fix) {
        const lines = wrap(p.fix, W - 10);
        lines.forEach((line, j) => out.push(`        ${j === 0 ? c.lime('→ ') : '  '}${c.sky(line)}`));
      }
      const who = witnesses(p, t);
      if (who) out.push(`        ${c.muted(who)}`);
      out.push('');
    });
    if (!all && report.priorities.length > items.length) {
      out.push(`  ${c.muted(t('more', { n: report.priorities.length - items.length, flag: '--all' }))}`);
      out.push('');
    }
  } else if (report.priorities.length) {
    out.push(`  ${c.muted(t('toFix', { n: report.priorities.length, flag: '--all' }))}`);
    out.push('');
  } else {
    out.push(`  ${c.lime(t('nothing'))}`);
    out.push('');
  }

  if (all) {
    out.push(`  ${c.bold(c.paper(t('passed')))}`);
    for (const r of report.results.filter((x) => x.status === 'pass')) out.push(`  ${c.lime('✓')} ${padEnd(c.paper(r.title), 40)} ${c.muted(truncate(r.detail, 32))}`);
    const skipped = report.results.filter((x) => x.status === 'skip');
    if (skipped.length) {
      out.push('');
      out.push(`  ${c.bold(c.paper(t('skipped')))}`);
      for (const r of skipped) out.push(`  ${c.faint('–')} ${padEnd(c.muted(r.title), 40)} ${c.faint(truncate(r.detail, 32))}`);
    }
    out.push('');
  }

  const k = report.counts;
  out.push(`  ${c.red(t('nFailed', { n: k.fail }))} ${c.faint('·')} ${c.amber(t('nWarnings', { n: k.warn }))} ${c.faint('·')} ${c.lime(t('nPassed', { n: k.pass }))} ${c.faint('·')} ${c.muted(t('nSkipped', { n: k.skip }))}`);

  if (report.detected.trackers.length) out.push(`  ${c.muted(t('detected'))} ${c.paper(report.detected.trackers.join(', '))}`);
  for (const note of report.notes || []) out.push(`  ${c.amber(t('note'))} ${c.paper(note)}`);

  if (t('specialistEnglish')) out.push(`  ${c.muted(t('specialistEnglish'))}`);

  if (hints) {
    const target = `${report.input}${report.full ? ' --full' : ''}`;
    out.push('');
    const g = cmdName();
    const rows = [
      report.full ? [`${g} report ${target}`, t('nextReport')] : [`${g} full ${target}`, t('nextFull')],
      [`${g} card ${target}`, t('nextCard')],
      [`${g} kit ${report.input}`, t('nextKit')],
      [`${g} fix ${target}`, t('nextFix')],
    ];
    const w = Math.max(...rows.map(([x]) => x.length)) + 3;
    rows.forEach(([x, why], i) => out.push(`  ${c.muted(padEnd(i ? '' : t('next'), visible(t('next'))))}  ${c.paper(x.padEnd(w))}${c.muted(why)}`));
  }
  out.push('');
  return out.join('\n');
}

export function verdictText(report) {
  const t = ui(report.lang);
  const crit = report.criticalFails.length;
  if (crit) return t('subCritical', { n: crit });
  if (report.verdict === 'GO') return t('subGo');
  return t(report.verdict === 'CAUTION' ? 'subCaution' : 'subNoGo');
}

export function verdictSubtitle(report) {
  return verdictStyle(report.verdict).color(verdictText(report));
}

// Who found it: the specialist that reported it, and every other tool that agreed.
export function witnesses(p, t) {
  const also = (p.confirmedBy || []).join(', ');
  if (p.tool) return t('foundBy', { tool: p.tool }) + (also ? `, ${t('alsoFoundBy', { tools: also })}` : '');
  return also ? t('alsoFoundBy', { tools: also }) : '';
}

function renderCrew(report, t) {
  const out = [`  ${c.bold(c.paper(t('checkedBy')))}`, ''];
  const own = report.results.filter((r) => !r.tool && !r.plugin && r.status !== 'skip').length;
  const row = (name, score, label, right) => `  ${padEnd(name, 13)}${padStart(score, 4)}  ${padEnd(label, 34)}${right}`;
  out.push(row(c.paper('golive'), c.lime('✓'), c.muted(truncate(t('core'), 32)), c.muted(t('checks', { n: own }))));
  for (const s of report.suite) {
    if (s.status === 'ran') out.push(row(c.paper(s.name), scoreColor(s.score)(String(s.score)), c.muted(truncate(s.label, 32)), c.muted([t('findings', { n: s.findings }), s.note].filter(Boolean).join(', '))));
    else {
      out.push(row(c.muted(s.name), c.faint('–'), c.faint(truncate(s.label, 32)), c.muted(s.status === 'failed' ? t('didNotFinish') : t('notRun'))));
      out.push(`  ${' '.repeat(19)}${c.faint(s.reason)}`);
      if (s.hint) out.push(`  ${' '.repeat(19)}${c.sky(s.hint)}`);
    }
  }
  if (report.merged) out.push('', `  ${c.muted(t('merged', { n: report.merged }))}`);
  out.push('');
  return out;
}

export function truncate(s = '', n) {
  s = String(s);
  if (visible(s) <= n) return s;
  let out = '';
  for (const ch of s) {
    if (visible(out + ch) > n - 1) break;
    out += ch;
  }
  return out + '…';
}

export function wrap(text = '', width = 70) {
  const lines = [];
  let line = '';
  for (const word of String(text).split(/\s+/)) {
    if (visible(`${line} ${word}`.trim()) <= width) {
      line = `${line} ${word}`.trim();
      continue;
    }
    if (line) lines.push(line);
    line = '';
    // Chinese, Japanese and Thai run on without spaces, so a long run is cut to fit.
    if (/[^\x00-\u024f]/.test(word)) {
      for (const ch of word) {
        if (visible(line + ch) > width) {
          lines.push(line);
          line = '';
        }
        line += ch;
      }
    } else line = word;
  }
  if (line) lines.push(line);
  return lines;
}

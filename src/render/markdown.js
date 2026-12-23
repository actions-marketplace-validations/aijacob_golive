import { ui, severityLabel } from '../i18n/index.js';
import { witnesses } from './terminal.js';

const ICON = { pass: '✅', warn: '⚠️', fail: '❌', skip: '➖' };
const VERDICT = { GO: '🟢 GO', CAUTION: '🟡 CAUTION', 'NO-GO': '🔴 NO-GO' };

export function renderMarkdown(report, { top = 8, previous = null } = {}) {
  const lines = [];
  const t = ui(report.lang);
  lines.push('<!-- golive-report -->');
  let delta = '';
  if (previous && typeof previous.score === 'number') {
    const d = report.score - previous.score;
    delta = d === 0 ? ' (no change)' : d > 0 ? ` (▲ ${d})` : ` (▼ ${Math.abs(d)})`;
  }
  lines.push(`### golive: **${report.score}/100** · ${VERDICT[report.verdict]} · ${t('grade')} ${report.grade}${delta}`);
  lines.push('');
  lines.push(`\`${report.target}\` · ${t('profile', { name: report.profile })} · ${t('nFailed', { n: report.counts.fail })}, ${t('nWarnings', { n: report.counts.warn })}, ${t('nPassed', { n: report.counts.pass })}`);
  lines.push('');
  lines.push(`| ${t('category')} | ${t('score')} |`);
  lines.push('|---|---:|');
  for (const c of report.categories) lines.push(`| ${c.label} | ${c.score} |`);
  lines.push('');
  if (report.suite) {
    lines.push(`| ${t('tool')} | ${t('area')} | ${t('score')} | |`);
    lines.push('|---|---|---:|---|');
    for (const s of report.suite) {
      const note = s.status === 'ran' ? t('findings', { n: s.findings }) : `${s.status === 'failed' ? t('didNotFinish') : t('notRun')}: ${escapeMd(s.reason || '')}${s.hint ? ` (${escapeMd(s.hint)})` : ''}`;
      lines.push(`| [${s.name}](${s.repo}) | ${s.label} | ${s.status === 'ran' ? s.score : '–'} | ${note} |`);
    }
    lines.push('');
    if (report.merged) lines.push(t('merged', { n: report.merged }), '');
  }
  if (report.priorities.length) {
    lines.push(`**${t('fixFirst')}** (${t('ranked')})`);
    lines.push('');
    report.priorities.slice(0, top).forEach((p, i) => {
      lines.push(`${i + 1}. ${ICON[p.status]} **${p.title}** · ${severityLabel(report.lang, p.severity)} · ${p.stakeLabel}  `);
      if (p.detail) lines.push(`   ${escapeMd(p.detail)}  `);
      const who = witnesses(p, t);
      if (p.fix) lines.push(`   → ${p.fix}${who ? '  ' : ''}`);
      if (who) lines.push(`   <sub>${who}</sub>`);
    });
    if (report.priorities.length > top) {
      lines.push('');
      lines.push(`<details><summary>+ ${report.priorities.length - top}</summary>`);
      lines.push('');
      for (const p of report.priorities.slice(top)) lines.push(`- ${ICON[p.status]} **${p.title}**: ${escapeMd(p.detail)}`);
      lines.push('');
      lines.push('</details>');
    }
  } else {
    lines.push(t('nothing'));
  }
  for (const note of report.notes || []) lines.push(`> ${t('note')} ${escapeMd(note)}`);
  if (t('specialistEnglish')) lines.push('', `<sub>${t('specialistEnglish')}</sub>`);
  lines.push('');
  lines.push(`<sub>Scanned by [golive](https://github.com/aijacob/golive) v${report.version}. Don't launch. golive.</sub>`);
  return lines.join('\n');
}

function escapeMd(s = '') {
  return String(s).replace(/\|/g, '\\|').replace(/</g, '&lt;');
}

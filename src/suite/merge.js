// Several tools notice the same problem. This map says which of their rules mean the same thing as one of
// golive's own checks, so the report shows one finding and says who confirmed it.
//
// Rules are matched by id, never by guessing from the wording. A value that is not a golive check id
// (for example "share-image-size") joins findings that only the specialists report.

export const SAME_AS = {
  pagelift: {
    'PL-H01': 'h1', 'PL-T02': 'contact', 'PL-T03': 'privacy-page', 'PL-T04': 'https', 'PL-T05': 'mixed-content', 'PL-T06': 'status',
    'PL-T08': 'stale-year', 'PL-S01': 'viewport', 'PL-S03': 'page-weight', 'PL-S08': 'image-alt', 'PL-M01': 'analytics',
    'PL-X01': 'title', 'PL-X02': 'meta-description', 'PL-X03': 'og-tags', 'PL-X04': 'lang', 'PL-X05': 'favicon', 'PL-X06': 'noindex',
    'PL-X07': 'rtl-dir', 'PL-X08': 'canonical',
    'PL-H02': 'multiple-h1', 'PL-F02': 'field-label', 'PL-S11': 'control-name', 'PL-M03': 'internal-utm', 'PL-H05': 'hype-copy', 'PL-W04': 'text-walls',
  },
  citable: {
    ACC001: 'ai-crawlers', ACC002: 'robots-txt', ACC004: 'js-only', ACC005: 'noindex', ACC007: 'sitemap', ACC009: 'robots-txt',
    ACC010: 'broken-links', ACC011: 'canonical', ACC012: 'canonical', ACC013: 'llms-txt', ENT001: 'structured-data', ENT002: 'structured-data',
    ENT009: 'og-tags', STR006: 'title', STR007: 'meta-description', STR010: 'lang', STR011: 'image-alt',
    STR001: 'multiple-h1', CON002: 'hype-copy', STR004: 'text-walls',
  },
  hoistline: {
    'page-status': 'status', 'missing-og-title': 'og-tags', 'missing-og-description': 'og-tags', 'missing-og-image': 'og-image', 'image-relative-url': 'og-image',
    'image-mixed-content': 'og-image', 'image-unreachable': 'og-image', 'image-blocked': 'og-image', 'image-not-image': 'og-image',
    'missing-twitter-card': 'twitter-card', 'missing-canonical': 'canonical', 'missing-favicon': 'favicon', 'missing-title': 'title', 'canonical-mismatch': 'canonical',
  },
  dhad: { 'DH-C01': 'placeholder-copy', 'DH-D02': 'lang', 'DH-D01': 'rtl-dir' },
  doesitclick: {
    viewport: 'viewport', 'image-alt': 'image-alt', 'broken-link': 'broken-links', 'field-label': 'field-label', 'control-name': 'control-name', 'broken-image': 'failed-request', 'failed-request': 'failed-request',
  },
  signalflag: {
    'page/http-error': 'status', 'presence/no-tracking': 'analytics', 'duplicate/pageview': 'duplicate-tags', 'duplicate/init': 'duplicate-tags',
    'consent/no-cmp': 'consent', 'attribution/params-stripped': 'utm-survival', 'attribution/internal-utm': 'internal-utm',
  },
  crowsnest: {
    'security-headers:missing-hsts-header': 'hsts', 'security-headers:missing-content-security-policy': 'csp', 'security-headers:no-clickjacking-protection': 'clickjacking',
    'security-headers:missing-x-content-type-options': 'nosniff', 'security-headers:missing-referrer-policy': 'referrer-policy',
    'https-redirect': 'https-redirect', 'mixed-content': 'mixed-content', 'info-disclosure': 'server-leak', 'tls-config:tls-certificate-expiring-soon': 'tls-expiry',
  },
};

const RISK = {
  conversion: 'Visitors who were ready to act leave instead.',
  discover: 'Search engines and AI assistants find, understand or quote you less.',
  social: 'Shared links look worse than they should, so fewer people click.',
  rtl: 'Arabic readers see a page that feels broken or machine-translated.',
  reliability: 'People see this the moment they open the page.',
  tracking: 'You pay for traffic you cannot measure, or measure it wrongly.',
  security: 'It gives an attacker more to work with.',
};
const RANK = { critical: 4, high: 3, medium: 2, low: 1 };
// Only clear problems count as failures. The rest are things to look at.
const statusOf = (f) => (RANK[f.severity] >= RANK.high ? 'fail' : 'warn');

/**
 * Fold specialist findings into golive's own results.
 * Returns { results, merged }: the combined list, and how many duplicates were folded away.
 */
export function mergeFindings(own, runs) {
  const results = own.map((r) => ({ ...r }));
  const byId = new Map(results.map((r) => [r.id, r]));
  const shared = new Map();
  let merged = 0;
  const confirm = (target, tool, f) => {
    target.confirmedBy = [...new Set([...(target.confirmedBy || []), tool.name])];
    target.also = [...(target.also || []), { tool: tool.name, id: f.id, detail: f.detail }];
    merged += 1;
  };
  for (const { tool, findings } of runs) {
    for (const f of findings) {
      if (f.severity === 'info') continue;
      const key = SAME_AS[tool.name]?.[f.id];
      const mine = key && byId.get(key);
      // golive found it too: one finding, one more witness.
      if (mine && (mine.status === 'fail' || mine.status === 'warn')) { confirm(mine, tool, f); continue; }
      // Same question, same page, and golive passed it: one report should not argue with itself.
      if (mine && mine.status === 'pass' && tool.samePage) continue;
      // golive could not check it, or the specialist looked further (more pages, a real browser), so its finding stands.
      const sharedKey = key || `${tool.name}:${f.id}`;
      const twin = shared.get(sharedKey);
      if (twin) {
        if (twin.tool !== tool.name) confirm(twin, tool, f);
        else twin.detail = [twin.detail, f.detail].filter(Boolean).join('; ');
        // The tool that rates it higher usually explains it better, so its wording leads.
        if (RANK[f.severity] > RANK[twin.severity]) Object.assign(twin, { severity: f.severity, status: statusOf(f), title: f.title, detail: f.detail, fix: f.fix || twin.fix });
        continue;
      }
      const r = {
        id: `${tool.name}:${f.id}`,
        category: tool.category,
        title: f.title,
        severity: f.severity,
        stake: tool.stake,
        status: statusOf(f),
        detail: f.detail,
        risk: RISK[tool.category] || '',
        fix: f.fix || `See ${tool.repo} for this rule.`,
        tool: tool.name,
      };
      shared.set(sharedKey, r);
      results.push(r);
    }
  }
  return { results, merged };
}

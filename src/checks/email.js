// Email authentication, read from public DNS. Launch emails (sign-up confirmations, receipts, newsletters) land in
// spam without it, and Gmail, Yahoo and Outlook reject bulk mail from domains that do not have it.
import dns from 'node:dns/promises';
import { defineCheck } from '../model.js';
import { isPreviewHost } from './discover.js';

const ABSENT = /^(ENOTFOUND|ENODATA|NXDOMAIN)$/;

export function createDns({ timeout = 5000, resolver = new dns.Resolver({ timeout, tries: 2 }) } = {}) {
  // Some offices, containers and CI runners answer address lookups but say "no data" for everything else.
  // The .com name servers always exist, so if those are missing too, the network is hiding records.
  let honest;
  const canSeeRecords = () => (honest ??= resolver.resolveNs('com').then((ns) => ns.length > 0, () => false));
  const read = async (fn) => {
    try {
      return await fn();
    } catch (err) {
      if (!ABSENT.test(err.code)) throw err; // the lookup itself failed: not the same as "no record"
      if (await canSeeRecords()) return [];
      throw new Error('this network hides mail records; try from another connection');
    }
  };
  return {
    txt: (name) => read(async () => (await resolver.resolveTxt(name)).map((parts) => parts.join(''))),
    mx: (name) => read(() => resolver.resolveMx(name)),
  };
}

// The domain email would come from, or null when it does not handle email.
async function mailDomain(ctx) {
  const host = ctx.finalUrl.hostname.replace(/^www\./, '');
  const mx = await ctx.dns().mx(host);
  // "MX 0 ." is the standard way to say a domain never receives mail.
  return mx.some((m) => m.exchange && m.exchange !== '.') ? host : null;
}

async function withMail(ctx, r, fn) {
  if (ctx.isLocal) return r.skip('local scan');
  if (isPreviewHost(ctx.finalUrl.hostname)) return r.skip('preview deployment');
  try {
    const domain = await mailDomain(ctx);
    if (!domain) return r.skip('this domain does not receive email');
    return await fn(domain);
  } catch (err) {
    return r.skip(`could not read DNS: ${err.code || err.message}`);
  }
}

export default [
  defineCheck({
    id: 'email-spf',
    category: 'trust',
    title: 'Email sender verified (SPF)',
    severity: 'medium',
    stake: 'revenue',
    risk: 'Sign-up emails and receipts from your domain land in spam, or never arrive.',
    fix: 'Add one TXT record starting `v=spf1` that lists the services you send from. Your email provider gives you the exact text.',
    run: (ctx, r) => withMail(ctx, r, async (domain) => {
      const spf = (await ctx.dns().txt(domain)).filter((t) => /^v=spf1(\s|$)/i.test(t));
      if (!spf.length) return r.fail(`no SPF record on ${domain}`);
      if (spf.length > 1) return r.fail(`${spf.length} SPF records on ${domain}; only one is allowed, so receivers ignore them all`);
      if (/(^|\s)\+?all(\s|$)/i.test(spf[0])) return r.fail(`the SPF record ends in "+all", which lets anyone send as ${domain}`);
      return r.pass(`found on ${domain}`);
    }),
  }),

  defineCheck({
    id: 'email-dmarc',
    category: 'trust',
    title: 'Domain protected from spoofing (DMARC)',
    severity: 'medium',
    stake: 'trust',
    risk: 'Anyone can send email that looks like it came from you, and large inboxes trust your real email less.',
    fix: 'Add a TXT record at `_dmarc.yourdomain.com`: `v=DMARC1; p=none; rua=mailto:you@yourdomain.com`. Move to `p=quarantine` once the reports look clean.',
    run: (ctx, r) => withMail(ctx, r, async (domain) => {
      // A subdomain inherits the policy of the domain above it.
      const labels = domain.split('.');
      for (let i = 0; i <= labels.length - 2; i++) {
        const name = labels.slice(i).join('.');
        const record = (await ctx.dns().txt(`_dmarc.${name}`)).find((t) => /^v=DMARC1\b/i.test(t));
        if (!record) continue;
        const policy = /;\s*p\s*=\s*(\w+)/i.exec(record)?.[1]?.toLowerCase();
        if (!policy) return r.fail(`the DMARC record on ${name} has no policy (p=)`);
        if (policy === 'none') return r.pass(`p=none on ${name} (reports only; tighten it when they look clean)`);
        return r.pass(`p=${policy} on ${name}`);
      }
      return r.fail(`no DMARC record on ${domain}`);
    }),
  }),
];

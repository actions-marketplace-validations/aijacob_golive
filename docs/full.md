# golive full

`golive` on its own runs 62 checks in a few seconds with nothing to install. `golive full` also calls in seven specialist tools, merges what they find and gives you one score and one list.

```bash
npx github:aijacob/golive full acme.com
npx github:aijacob/golive full ./dist
npx github:aijacob/golive full acme.com --my-site
```

`--full` works with the other commands too: `report`, `card`, `badge`, `fix`, `watch`, `vs`.

## The specialists

| Tool | What it adds | Scores under | Needs |
|---|---|---|---|
| [pagelift](https://github.com/aijacob/pagelift) | Why the landing page is not converting | Conversion | Node 18 |
| [citable](https://github.com/aijacob/citable) | Whether AI answers can find, read and quote you, across up to 10 pages | Search & AI | Python 3.9 |
| [hoistline](https://github.com/aijacob/hoistline) | What your link looks like on 8 platforms | Social & Brand | Node 20 |
| [dhad](https://github.com/aijacob/dhad) | Arabic and right-to-left problems. Only runs when the page has such text | Arabic & RTL | Node 20 |
| [doesitclick](https://github.com/aijacob/doesitclick) | Opens the page in a real browser, desktop and mobile | Reliability | Python, Playwright |
| [signalflag](https://github.com/aijacob/signalflag) | Which pixels fire, consent behaviour, UTM and click id survival | Tracking | Node 20, a browser, `--my-site` |
| [crowsnest](https://github.com/aijacob/crowsnest) | Security configuration, with the evidence | Security | uv or pipx, `--my-site` |

`golive tools` shows which of them your machine can run, and the command that enables the rest. A tool that cannot run is listed with the reason. It never lowers the score.

## `--my-site`

Two specialists do more than read a page:

- **crowsnest** sends requests that probe how the server is set up. It asks its user to confirm they are authorised to test the site.
- **signalflag** opens the page with test UTMs and click ids. Those visits show up in the site's own analytics, with `signalflag_test` as the source.

On a live address, golive skips both unless you add `--my-site`, which says you own the site or have permission to test it. A config file cannot say it for you, `golive vs` never applies it to the other site, and neither does the MCP server.

doesitclick loads the page like an ordinary visitor, so expect two page views in your analytics.

## How findings are merged

Several tools notice the same missing viewport tag. golive keeps one finding and says who confirmed it. The matching is a list of rule ids in [`src/suite/merge.js`](../src/suite/merge.js), not a guess from the wording.

- If golive failed or warned on something, a specialist that agrees becomes a witness.
- If golive passed it, and the specialist read the same page, the pass stands. The report does not argue with itself.
- If the specialist looked further (more pages, or a real browser), its finding is added.

## How the score works

A category's score is the plain average of golive's own score and each specialist's score for that category. hoistline, doesitclick, signalflag and crowsnest do not report a score, so golive starts them at 100 and takes off 40 for a critical finding, 15 for high, 5 for medium and 1 for low.

Two categories exist only in a full scan: Conversion (weight 15) and Arabic & RTL (weight 10). A full score and a quick score are therefore different numbers. `golive watch` keeps a separate baseline for each.

## Choosing tools

```bash
golive full acme.com --with citable,pagelift
golive full acme.com --without doesitclick
golive full acme.com --only conversion
```

In `golive.config.json`:

```json
{ "url": "https://acme.com", "full": true, "without": ["doesitclick"] }
```

A specialist you already run as a [plugin](plugins.md) is not run twice.

## What it downloads, and how it is kept safe

- Every specialist is pinned to one exact version in [`src/suite/tools.js`](../src/suite/tools.js). Updating one is a change to golive that goes through review.
- citable and doesitclick are single Python files fetched at a fixed commit. Their SHA-256 is checked before every run, including runs from the cache.
- npm tools run through npx and PyPI tools through uvx or pipx, by exact version, from packages published by the author. On npm the names `pagelift`, `dhad` and `mailproof` belong to unrelated projects, so golive never uses them.
- Tools start without a shell, and without your credentials: environment variables that look like tokens, keys, passwords or webhooks are removed first.
- Nothing is sent anywhere except to the site being scanned and the package registries. Pages with trackers load those trackers when a real browser opens them.

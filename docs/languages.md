# Languages

```bash
npx github:aijacob/golive acme.com --lang ar
npx github:aijacob/golive report acme.com --full --lang ja
```

Or set `"lang": "es"` in `golive.config.json`. `golive langs` prints this list.

| Everything translated | Interface, scores and check names |
|---|---|
| English `en` | Bengali `bn` |
| Arabic `ar` | Czech `cs` |
| Chinese, Simplified `zh` | Dutch `nl` |
| French `fr` | Filipino `fil` |
| German `de` | Greek `el` |
| Hindi `hi` | Hebrew `he` |
| Japanese `ja` | Indonesian `id` |
| Korean `ko` | Italian `it` |
| Portuguese `pt` | Malayalam `ml` |
| Spanish `es` | Persian `fa` |
| | Polish `pl` |
| | Romanian `ro` |
| | Russian `ru` |
| | Swedish `sv` |
| | Tamil `ta` |
| | Thai `th` |
| | Turkish `tr` |
| | Ukrainian `uk` |
| | Urdu `ur` |
| | Vietnamese `vi` |

In the second column, the "why it matters" and "how to fix it" texts are still in English, and the report says so.

Good to know:

- What was found on your page (`missing`, `2 of 3 broken: /pricing`) and the specialists' own findings stay in English in every language. So do check ids, commands and code, so scripts keep working.
- Arabic, Hebrew, Persian and Urdu HTML reports are laid out right to left. Terminals differ in how well they show right-to-left text, so for those languages `golive report` reads best.
- The Launch Card, roast mode and the launch kit are in English.
- The translations have not been reviewed by native speakers yet. If something reads oddly, please open an issue or a pull request.

## Improve or finish a translation

Each language is one file in [`src/i18n`](../src/i18n). To finish one from the second column, turn a check's name into a list of three texts:

```js
// before
status: 'La pagina si carica (200 OK)',

// after: name, why it matters, how to fix it
status: ['La pagina si carica (200 OK)', '…', '…'],
```

Keep everything between backticks exactly as it is in English. When all 62 checks are done, move the code from `NAMES_ONLY` to `FULL` in [`src/i18n/index.js`](../src/i18n/index.js) and set `specialistEnglish` to say that only technical details are in English. `npm test` checks that nothing is missing and no code was changed.

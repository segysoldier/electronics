# Working on this code

Rules for people and AI assistants, following [Ponytail](https://github.com/DietrichGebert/ponytail) (MIT). The full text is in `.claude/skills/ponytail`.

Before writing code, stop at the first line that works:
1. Does this need to exist at all?
2. Is it already in this code?
3. Does Node or the browser do it?
4. Does a package already in `web/package.json` do it?
5. Only then write the least that works, and fix causes instead of symptoms.

Mark a known limit with a `shortcut:` comment that says when to replace it. Never cut checks on input, permissions, money or data loss.

## Rules of this app
- Money is whole paise. Dates are `YYYY-MM-DD` in local time.
- Stock changes only through `move()` in `lib/stock.js`, money only through `addMoney()` in `lib/money.js`.
- Balances are added up from entries, never stored.
- `quote()` in `lib/sales.js` is the only place a bill is worked out.
- Every route in `lib/api.js` names the permission it needs. Purchase prices go only to roles with `cost`.
- Database changes are new steps at the end of `MIGRATIONS` in `lib/db.js`. Never edit an old step.
- The server has no packages. Screens use Astryx components.
- After changing `web`, run `npm run build` there and commit `public`.

Before a release run `npm test`, then the checks in `.claude/skills/ecc-security-review` and `.claude/skills/ecc-verification-loop`.

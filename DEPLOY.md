# Deploy the Decision Tree account API

The website stays on GitHub Pages. Accounts, sign-in codes, and saved processes live in a Cloudflare Worker with a dedicated D1 database.

Do not reuse `harvest-town-test-db` or `harvest-town-help`.

These steps create Cloudflare resources. They are for the person deploying later. This repository change does not create or deploy them.

## Resources to create

| Kind | Recommended name | Purpose |
| --- | --- | --- |
| D1 database | `decision-tree-db` | Accounts, hashed codes, hashed sessions, per-account processes |
| Worker | `decision-tree-api` | Sign-in and saved-process API |
| Worker binding | `DB` | Connects the Worker to `decision-tree-db` |
| Email binding | `EMAIL` | Sends one-time codes through Cloudflare Email Sending |
| Secret | `AUTH_PEPPER` | HMAC key for hashing codes and session tokens |
| Var | `EMAIL_FROM` | `signin@littlefieldgames.com` |
| Var | `EMAIL_FROM_NAME` | `Decision Tree` |
| Var | `ALLOWED_ORIGINS` | `https://dal-field.github.io` plus any local preview origins you need |

Email Sending is already enabled on `littlefieldgames.com`. The Worker sends from `signin@littlefieldgames.com`. The daily quota is 200 emails; the Worker also caps sign-in emails at 180 per UTC day.

## 1. Create the D1 database

From `worker/`:

```bash
npm install
npx wrangler d1 create decision-tree-db
```

Copy the returned `database_id` into `worker/wrangler.jsonc`, replacing the placeholder `00000000-0000-4000-8000-000000000001`.

## 2. Apply the schema

```bash
npx wrangler d1 migrations apply decision-tree-db --remote
```

## 3. Set the hashing secret

```bash
npx wrangler secret put AUTH_PEPPER
```

Use a long random value. Do not commit it.

## 4. Deploy the Worker

```bash
npx wrangler deploy
```

Note the `https://decision-tree-api.<your-subdomain>.workers.dev` URL from the deploy output.

Confirm the Worker has:

- D1 binding `DB` → `decision-tree-db`
- Email binding `EMAIL`, allowed sender `signin@littlefieldgames.com`
- Secret `AUTH_PEPPER`
- Vars `EMAIL_FROM`, `EMAIL_FROM_NAME`, `ALLOWED_ORIGINS`

## 5. Point the GitHub Pages app at the Worker

Edit `js/config.js` and set `configured` to the Worker URL, with no trailing slash:

```js
const configured = "https://decision-tree-api.<your-subdomain>.workers.dev";
```

Commit that change and let GitHub Pages publish `main`. Until `apiBaseUrl` is set, the live site shows **Sign-in is not configured** and does not open the editor.

On `localhost` or `127.0.0.1`, an empty config uses `http://127.0.0.1:8787` so local development can talk to `wrangler dev`.

## Local Worker test

```bash
cd worker
npm install
cp .dev.vars.example .dev.vars   # then put a local AUTH_PEPPER in .dev.vars
npm test
```

Local `wrangler dev` simulates email. It does not send real messages. Do not set `"remote": true` on the email binding unless you intend to send mail.

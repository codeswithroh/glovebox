# Running Glovebox

Written for whoever runs this next, with no context assumed. The short version: users' vaults run in their own T3N tenants, so there is no key-holding server to operate. What we run is a static site, two small functions, an npm package and CI.

## What runs where

| Thing | Where | Owner today | Cost |
|---|---|---|---|
| Landing, dashboard, stats page | Vercel project `glovebox` (root `apps/web`) | rohitpurkait | free tier |
| `/t3/*` relay | Vercel rewrite to `cn-api.sg.testnet.t3n.terminal3.io` | same | free |
| `/api/report`, `/api/stats` | Vercel functions, Blob store `glovebox-stats` | same | free tier |
| `glovebox-mcp` | npm | codeswithroh | free |
| Contract | Each user's tenant, `z:<did>:glovebox` | each user | user's credits |
| CI | GitHub Actions, `.github/workflows/contract.yml` | codeswithroh | free |

## Deploy

```bash
pnpm install
pnpm contract:test && pnpm contract:build   # only if the contract changed
vercel deploy --prod                         # from the repo root; the project builds apps/web
cd packages/mcp && pnpm build && npm publish # bump version in package.json first
```

The Vercel project needs `BLOB_READ_WRITE_TOKEN`, which linking the Blob store sets.

## Common failures

| Symptom | Cause | Fix |
|---|---|---|
| Dashboard says it couldn't verify the enclave | Trust manifest fetch failed or the server is flagged unsafe | Check `/t3/api/trust-manifest` returns JSON; T3N status in their Telegram |
| `insufficient_credit` on an owner action | Owner balance under the 10,000 reservation ([BUGS.md #6](BUGS.md)) | Ask for credits: https://t.me/terminal3developer |
| Agent tool returns "out of credits" | The agent DID spent its budget | Dashboard → Agents → +1,000, or `npx glovebox-mcp fund <did> 1000` |
| Agent gets 403 | Grant revoked or expired | Create a new agent; the key stays sealed |
| `egress_denied` | The key's host isn't in that agent's grant | Edit the agent's hosts or create one with access |
| `bad_body` | Non-JSON body; T3N only sends JSON ([BUGS.md #4](BUGS.md)) | Use the API's JSON form, if it has one |
| Activity page errors with "scope is ambiguous" | Account in two T3N organisations ([BUGS.md #2](BUGS.md)) | Delete the extra organisation |
| `/stats` shows "offline" | Blob token missing or function error | `vercel logs`, check the env var |

## Stats

Owners opt in during setup, or turn it on and off later (dashboard Connect page, `npx glovebox-mcp stats on|off`). A report holds the owner DID, agent DIDs and counts. `/api/report` accepts a DID only if `z:<did>:glovebox` is registered on the node. To remove a row: `vercel blob del users/<did-hex>.json`.

## Handing over to Terminal 3

1. Transfer the GitHub repo (Settings → Transfer) or add T3 maintainers.
2. Transfer the Vercel project to T3's team, or point a T3 domain at it. `STATS_URL` in `packages/core` and `STATS_PAGE` in the CLI hold the site URL.
3. `npm owner add <t3-npm-user> glovebox-mcp`.
4. For mainnet: change `NODE` in `apps/web/vite.config.ts`, `apps/web/vercel.json` and `apps/web/api/_store.ts`, and `setEnvironment("testnet")` in `packages/mcp/src/owner.ts`, `packages/mcp/src/server.ts` and `apps/web/src/app/t3.ts`.

Nothing else holds state that belongs to users.

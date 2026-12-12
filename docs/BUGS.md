# T3N platform findings

Found while building Glovebox on testnet with `@terminal3/t3n-sdk` 5.47.1, December 2026. Each one has a script in [`app-t3n/`](../app-t3n) that reproduces it (`cd app-t3n && npx tsx <script>`, with `T3N_API_KEY` in `../.env`). Ordered by how much they matter to someone building on T3N.

| # | Finding | Severity | Repro |
|---|---|---|---|
| 1 | A tenant owner can read their contract's private map entries, and `adminReadable: false` doesn't stop it | High for shared deployments | `adminread.ts`, `adminlock.ts` |
| 2 | The activity log fails for an account in more than one organisation | High for agent products | `logdbg2.ts`, `delorg.ts` |
| 3 | `createOrganisation` isn't idempotent, which makes #2 easy to hit | Medium | `agenttest.ts` (step `agent`) |
| 4 | The HTTP host only sends JSON bodies and sets `content-type` itself | Medium | `selftest.ts ct` |
| 5 | `invoke()` drops the node's error body | Medium | `agenttest.ts calls` |
| 6 | A session call needs 10,000 credits available, even one that costs 110 | Low, but it confuses new users | `cost.ts` |
| 7 | A fresh DID calling another tenant's contract gets `InsufficientCredit` before any permission check | Low | `fresh.ts` |

## 1. Owner can read "private" maps

**What happens.** The contract writes a sealed key to its private map `z:<tenant>:keys`. The tenant owner then calls `tenant.maps.entryGet("keys", "<owner>:httpbin")` from the SDK and gets the full record, key value included. Calling `tenant.maps.update("keys", { adminReadable: false })` succeeds, the read still returns the value, and the owner can set the flag back to `true`.

**Why it matters.** If one operator deploys a contract and lets other users store secrets in it, the operator can read those secrets through the control plane. The contract code never has to leak anything. Docs that describe maps as readable "only by the contract" lead builders to that design.

**What Glovebox does.** Each user registers Glovebox under their own tenant, so the only person who can read a vault through the control plane is its owner. There is no shared vault.

**Suggested fix.** Either make `adminReadable: false` binding and one-way, or document that private maps are private from other tenants and agents, not from their own tenant.

## 2. Activity log and multiple organisations

**What happens.** After an account belongs to two organisations, `getActivityLog()` fails with "report scope is ambiguous". Deleting the extra organisation fixes it. After that, entries from before the scope change no longer show up.

**Why it matters.** Audit is a selling point, and the failure shows up only after a second organisation exists, which can be days after setup. Earlier entries disappearing from the owner's view looks like data loss to the user.

**What Glovebox does.** Setup reuses `myOrgs()[0]` when the account already has an organisation and records the organisation ID right after creating one.

**Suggested fix.** Accept an `org` parameter on `getActivityLog()`, or default to the user's personal scope plus all their organisations.

## 3. `createOrganisation` isn't idempotent

A retry after a network error creates a second organisation with the same name, and the account then hits #2. An idempotency key, or a "get or create by name" call, would prevent it.

## 4. JSON-only HTTP host

**What happens.** `http::call` with a non-JSON string body fails with `host/http.parse_payload`. With a JSON body, the host adds `content-type: application/json`, and a caller-supplied `content-type` header is sent as a second header.

**Why it matters.** Form-encoded APIs, such as Stripe's REST API and OAuth token endpoints, can't receive a body from a contract.

**What Glovebox does.** The contract refuses non-JSON bodies with `bad_body` and treats `content-type` as a reserved header, so the agent gets a clear reason instead of a host error.

**Suggested fix.** Pass bytes through and let the caller set `content-type`, or document the JSON-only rule on the HTTP host page.

## 5. `invoke()` drops error bodies

When an agent call fails, the thrown error carries `status` and `reason` but not the body that the node returned. Telling "grant expired" apart from "contract refused" takes reading `err.reason` and guessing. Glovebox maps known reasons to messages in `explain()` (`packages/core`). Returning the body, or a stable `code`, would make agent errors self-explanatory.

## 6. 10,000-credit reservation

A session `execute` needs 10,000 credits available up front, even though `list` costs about 110. An account with 9,000 credits can't read its own vault, and the error names the reservation, not the price. The dashboard warns before setup when the balance is under 12,000. Agent `invoke()` reserves less, so agents with 1,000–2,000 credits work.

Measured costs on testnet:

| Operation | Credits |
|---|---|
| Register contract + 3 maps | ~2,000–2,500 |
| Owner `list` | ~110 |
| `call` that goes out | ~150 |
| `call` refused in the contract | ~80 |

## 7. Credit check before permission check

A brand-new DID with 0 credits calling another tenant's contract gets `InsufficientCredit` (10,000 required) instead of a permission error. Nothing leaks, but the user is told to buy credits for a call that would be refused anyway.

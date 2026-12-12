# How Glovebox works

## Pieces

| Piece | Runs where | Holds |
|---|---|---|
| `contracts/glovebox` | The user's own T3N tenant, inside Intel TDX | Sealed keys (`keys` map), daily counters (`usage` map) |
| `glovebox-mcp` | The developer's machine, started by Claude Code, Cursor or Codex | One agent API key that can only call `call` and `list` |
| Dashboard (`/app`) | The browser | An encrypted T3N session for the owner, nothing stored |
| Site relay (`/t3/*`) | Vercel rewrite | Nothing; it forwards encrypted T3N traffic |
| Stats (`/api/*`) | Vercel functions + Blob | Opted-in DIDs and call counts |

## One call, end to end

1. Claude Code calls the MCP tool: `glovebox_call { key: "openai", method: "GET", path: "/v1/models" }`.
2. `glovebox-mcp` sends `invoke(call)` to the T3N node with the agent's API key and `pii_did` = the owner's DID. The node bills the agent's credits.
3. The node checks the agent's delegation grant: the function is `call`, the grant hasn't expired, and it hasn't been revoked.
4. Inside the enclave, the contract loads `<owner>:openai` from `keys` and checks:
   - method in the key's allowed list
   - path is relative, has no `..`, `//`, `@`, `\` or encoded traversal, and starts with an allowed prefix
   - no caller header that is reserved (`authorization`, `content-type`, hop headers) or contains the key
   - body is JSON
   - today's count is under the daily limit
5. The contract builds `https://api.openai.com/v1/models`, adds the key (header or query parameter, in the key's format) and calls the T3N HTTP host. The host enforces the grant's `allowed_hosts`, so a key's host outside the agent's grant fails as `egress_denied`.
6. In the response body, the key as sent (raw, URL-encoded, and the full header value, which is base64 for basic auth) is replaced with `[sealed by glovebox]`.
7. The contract writes an activity entry with `gb_op`, `gb_result`, `gb_key`, `gb_host`, `gb_method`, `gb_status` or `gb_reason`. Refusals are logged too.
8. The agent gets `{ status, body }` or `{ refused, reason }`.

## Who sees what

| | Key value | Key name and host | Request and response |
|---|---|---|---|
| Coding agent / model | never | yes | yes, key redacted |
| `glovebox-mcp` process | never | yes | yes, key redacted |
| Contract in the enclave | yes | yes | yes |
| T3N node operator | no (TDX) | in activity labels | no |
| Vault owner | yes, via T3N owner tools ([BUGS.md #1](BUGS.md)) | yes | in the activity log |
| Glovebox site and stats | never | never | never; counts only, if opted in |

## Threats it covers

Mapped to the [Agent Threat Catalogue](https://github.com/wardumb-t3/t3n-awesome/tree/main/threats) in Awesome Trusted AI:

| Threat | How Glovebox handles it |
|---|---|
| T1 Data exfiltration via prompt injection | The key is never in the agent's context, so injected text can't make the agent print it. Requests can only go to the key's own host. |
| T3 Credential leakage | Keys are sealed in the enclave and used only for outbound calls to the host they're bound to. Echoes in responses are redacted. |
| T4 Over-broad access | One agent DID per tool, granted only `call` and `list`, only on the hosts you pick, with an expiry. Revoke one agent without touching the key. |
| T5 No audit trail | Every call and refusal is in T3N's activity log with the agent DID, key, host, method and result. |
| T2 Runaway spend (partial) | Per-key daily call limit and per-agent credit budget. Glovebox doesn't inspect what a paid API charges. |

## Storage layout

- `z:<owner>:keys` — `<owner-did>:<name>` → `{ name, host, value, inject, format, methods, path_prefixes, daily_limit }`
- `z:<owner>:usage` — `<owner-did>:<name>:<day>` → call count
- `z:<owner>:config` — control-plane only: `contract_id`, `version`, `org`, `agents` (JSON), `share_stats`

`seal` and `forget` check that the caller is the owner and not acting through delegation. Agents hold grants for `call` and `list` only, so they get a 403 from the node for anything else.

## Releasing a new contract version

1. Change `contracts/glovebox`, bump `version` in `Cargo.toml`, `CONTRACT_VERSION` in `src/lib.rs` and `packages/core/src/index.ts`.
2. `pnpm contract:test`, then `pnpm contract:build`. The script prints the sha256; write it to `contracts/glovebox/glovebox.wasm.sha256`. CI rebuilds on Linux and fails if the hash differs.
3. Owners upgrade with `npx glovebox-mcp setup` (re-registers, keeps maps). Clients keep working with any vault at `MIN_CONTRACT_VERSION` or newer.

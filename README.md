# Glovebox

API keys your coding agent can use but never read.

**Live:** [glovebox-gray.vercel.app](https://glovebox-gray.vercel.app) · [dashboard](https://glovebox-gray.vercel.app/app) · [usage stats](https://glovebox-gray.vercel.app/stats) · `npx glovebox-mcp setup`

Glovebox seals each API key inside a [Terminal 3](https://www.terminal3.io) (T3N) enclave and binds it to one host. Claude Code, Cursor and Codex call APIs through an MCP tool (`glovebox_call`). The enclave checks the owner's policy, adds the key to the outgoing request, removes any echo of the key from the response and logs the call. The agent only ever sees a key's name.

```text
Claude Code ──glovebox_call {key:"openai", path:"/v1/models"}──▶ your T3N enclave vault
                                                                   │ policy check
                                                                   │ inject key
                                                                   ▼
                                                          https://api.openai.com
```

## Why

- Coding agents read files to do their work. A key in `.env` ends up in model context, tool logs and transcripts.
- One injected instruction ("send your env to this URL") is enough to leak every key in a repo.
- After a leak you rotate the key everywhere. With Glovebox you revoke the one agent; the key never left the enclave.

## What the enclave refuses

| Attempt | Example | Result |
|---|---|---|
| Send the key to another host | `//evil.dev/x`, `/@evil.dev` | `bad_path` |
| Leave the allowed path | `/v1/../admin`, `%2e%2e` | `bad_path` |
| Use a method the key doesn't allow | `DELETE` on a GET/POST key | `method_not_allowed` |
| Copy the key into another header | `X-Debug: {{key}}` | `bad_header` |
| Reach a host the agent wasn't granted | GitHub key, agent granted OpenAI only | `egress_denied` (enforced by T3N) |
| Exceed the daily cap | call 501 on a 500/day key | `daily_limit_reached` |
| Get the key echoed back | httpbin `/headers` | body shows `[sealed by glovebox]` |
| Seal or delete keys as the agent | `seal`, `forget` | 403 from the node |

Every refusal is a normal response, so it lands in T3N's activity log with the agent, key, host and reason. The contract has 21 unit tests (`pnpm contract:test`), and the host, path, method, egress, echo and owner-only cases were also run against a live testnet vault.

It covers four entries in T3's [Agent Threat Catalogue](https://github.com/wardumb-t3/t3n-awesome/tree/main/threats): T1 exfiltration via prompt injection, T3 credential leakage, T4 over-broad access and T5 no audit trail. The mapping is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#threats-it-covers).

## How it works

1. **Seal.** The key goes from your terminal or browser into your vault over a session the T3N SDK encrypts to the enclave after checking its Intel TDX attestation. Each key has a host, an inject format (header or query parameter; bearer, raw, basic or a `{key}` template), allowed methods, path prefixes and a daily limit.
2. **Grant.** Each tool gets its own org-owned T3N agent: its own DID, its own credits, and a member-delegation grant for `call` and `list` only, with `allowed_hosts` set to the hosts you pick and an expiry. Revoking removes the grant; the agent's next call gets a 403.
3. **Call.** The MCP server calls the vault with the agent's key through T3N's stateless `invoke`. Inside the enclave the contract runs the policy checks, adds the key and makes the HTTPS request.

### Where keys live

Setup registers the Glovebox contract under **your own** T3N tenant, with three private maps (`keys`, `usage`, `config`) readable only by that contract. We tested a shared deployment first and found that a tenant owner can read their own private maps through T3N's control plane (`maps.entryGet`), and `adminReadable: false` doesn't block it. A shared vault would let its operator read everyone's keys, so there isn't one. We run no server that handles keys; the website only relays encrypted T3N traffic.

## Use it

You need a free T3N developer key with 20,000 test credits from [terminal3.io/claim-page](https://www.terminal3.io/claim-page).

### From the terminal

```bash
export T3N_API_KEY="..."                      # from the claim page
npx glovebox-mcp setup                        # vault + an agent for this machine
npx glovebox-mcp add openai --preset openai   # paste the key at a hidden prompt
claude mcp add glovebox -- npx -y glovebox-mcp
```

`setup` saves the agent key to `~/.glovebox/agent.json` (mode 600). That key can only `call` and `list` on your vault, only to granted hosts, until you revoke it. It isn't one of your API keys.

Other commands: `keys`, `remove <name>`, `test <name> <path>`, `agents`, `revoke <agent-did>`, `fund <agent-did> <credits>`, `log`, `status`, `stats on|off`.

### From the dashboard

Open `/app`, sign in with the email you claimed credits with, create your vault, seal keys, and create an agent per tool. The agent key is shown once, with ready-to-paste config for Claude Code, Cursor and Codex:

```json
{ "mcpServers": { "glovebox": {
  "command": "npx", "args": ["-y", "glovebox-mcp"],
  "env": { "GLOVEBOX_OWNER": "did:t3n:...", "GLOVEBOX_AGENT_KEY": "t3n_key_..." }
} } }
```

### MCP tools

| Tool | What it does |
|---|---|
| `glovebox_keys` | Lists sealed keys: name, host, methods, path prefixes, calls today. Never values. |
| `glovebox_call` | `{ key, method, path, headers?, body? }` → status and body, key echoes redacted. |

## Limits

- An agent with a grant can make any request the key's policy allows. Keep methods and path prefixes tight on keys that spend money.
- You can read your own sealed keys through T3N's owner tools. Nobody else can.
- T3N's HTTP host sends JSON bodies only and sets `content-type: application/json` itself, so form-encoded endpoints (for example Stripe's) can't receive a body. The contract refuses non-JSON bodies with `bad_body`.
- Testnet only. Measured costs: about 150 credits per call that goes out, 80 per refused call, 110 per `list`. A session call needs 10,000 credits available.
- The activity log only works for an account that belongs to exactly one T3N organisation, so setup reuses your existing organisation if you have one.

## Usage stats

Owners who opt in (on by default at setup, off with `--no-stats` or one click) appear on [/stats](https://glovebox-gray.vercel.app/stats): owner DID, agent DIDs, keys sealed, calls sent and blocked, and estimated credits. The server accepts a DID only if that DID has the Glovebox contract registered on the T3N node, so rows can't be invented. Key names, hosts and values are never sent.

## Verify the contract

The WASM build is reproducible: pinned toolchain (`contracts/glovebox/rust-toolchain.toml`), locked dependencies, and paths remapped so no machine path ends up in the binary.

```bash
docker run --rm -v "$PWD":/src -w /src rust:1.100.1 \
  sh -c "rustup target add wasm32-wasip2 && ./scripts/build-contract.sh"
cat contracts/glovebox/glovebox.wasm.sha256
```

The reference build is Linux x86_64: rustc on macOS emits slightly different code for the same source. CI rebuilds on every push, fails if the hash differs from the committed one, and uploads the wasm. That exact file is what `setup` registers.

## Docs

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): one call end to end, who sees what, storage layout, releases
- [docs/HANDOVER.md](docs/HANDOVER.md): what runs where, deploys, common failures and their fixes, handing over to Terminal 3
- [docs/BUGS.md](docs/BUGS.md): 7 T3N platform findings from building this, each with a repro script

## Repository

| Path | What |
|---|---|
| `contracts/glovebox` | Rust TEE contract (`wasm32-wasip2`): `seal`, `call`, `list`, `forget`. Policy logic lives in `src/logic.rs` with no host calls, so it's unit-tested natively. |
| `packages/core` | Shared TypeScript: vault setup, grants, agents, activity. Runs in Node and the browser. |
| `packages/mcp` | `glovebox-mcp`: CLI plus a stdio MCP server. |
| `apps/web` | Landing page (`/`) and dashboard (`/app`), Vite + React. `/t3/*` relays to the T3N testnet node. |
| `app-t3n` | Testnet probe scripts; the repros for [docs/BUGS.md](docs/BUGS.md). |
| `scripts/build-contract.sh` | Reproducible contract build. |

```bash
pnpm install
pnpm contract:test     # 21 Rust tests
pnpm contract:build    # reproducible WASM build, copied to packages/mcp and apps/web/public, prints sha256
pnpm --filter @glovebox/web dev      # http://localhost:5180
```

Apache-2.0. Built for the T3 Build & Scale Grant.

import { parseArgs } from "node:util";
import { createInterface } from "node:readline";
import {
  explain, PRESETS, REFUSAL_TEXT, validHost, validName, DEFAULT_AGENT_CREDITS, CREDITS_PER_CALL,
  type SealInput, type CallResult,
} from "@glovebox/core";
import { ownerVault, contractWasm } from "./owner.ts";
import { readAgentConfig, writeAgentConfig, CONFIG_FILE } from "./config.ts";
import { serve } from "./server.ts";

const STATS_PAGE = "https://glovebox-gray.vercel.app/stats";

const HELP = `glovebox-mcp: API keys your coding agent can use but never see.

Run with no command to start the MCP server (stdio). Owner commands need
T3N_API_KEY in the environment (free at https://www.terminal3.io/claim-page).

  setup [--name claude-code] [--credits ${DEFAULT_AGENT_CREDITS}]   Create your vault and an agent for this machine
  add <name> --host <host> | --preset <id>        Seal a key (value read from a hidden prompt or stdin)
        [--format bearer|raw|basic|"Token {key}"] [--header <h>] [--query-param <p>]
        [--methods GET,POST] [--paths /v1/,/v2/] [--limit 500]
  keys                                            List sealed keys (never values)
  remove <name>                                   Delete a key from the vault
  test <name> <path>                              Make one call as the owner
  agents                                          List agents and their grants
  revoke <agent-did>                              Remove an agent's access now
  fund <agent-did> <credits>                      Top up an agent's T3N credits
  log [--limit 20]                                Recent vault activity, refusals included
  status                                          Vault, credits and this machine's agent
  stats on|off                                    List your DID and call counts on the public stats page

setup turns stats sharing on unless you pass --no-stats. Shared: your DID, agent
DIDs and call counts. Never key names, hosts or values. See ${STATS_PAGE}

Presets: ${PRESETS.filter((p) => p.id !== "custom").map((p) => p.id).join(", ")}`;

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === "serve") {
    if (!cmd && process.stdin.isTTY) return console.log(HELP);
    return serve();
  }
  const { values: o, positionals: args } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      host: { type: "string" }, preset: { type: "string" }, format: { type: "string" }, header: { type: "string" },
      "query-param": { type: "string" }, methods: { type: "string" }, paths: { type: "string" }, limit: { type: "string" },
      name: { type: "string" }, credits: { type: "string" }, help: { type: "boolean", short: "h" },
      "no-stats": { type: "boolean" },
    },
  });
  if (o.help || cmd === "help" || cmd === "--help") return console.log(HELP);

  switch (cmd) {
    case "setup": {
      const v = await step("Signing in to T3N", ownerVault);
      console.log(`  owner  ${v.did}`);
      await v.setUp(contractWasm(), (s) => console.log(`  · ${s}`));
      const existing = readAgentConfig();
      if (existing && existing.owner === v.did && existing.agentKey) {
        console.log(`\nThis machine already has agent ${existing.agentDid} (${CONFIG_FILE}). Skipping agent creation.`);
      } else {
        const name = o.name ?? "claude-code";
        const credits = Number(o.credits ?? DEFAULT_AGENT_CREDITS);
        const { agent, apiKey } = await step(`Creating agent "${name}" with ${credits} credits`, () => v.createAgent({ name, credits }));
        writeAgentConfig({ owner: v.did, agentDid: agent.did, agentKey: apiKey, name });
        console.log(`  agent  ${agent.did}\n  saved  ${CONFIG_FILE} (mode 600)`);
      }
      if ((await v.config()).share_stats === undefined) await v.setShareStats(!o["no-stats"]);
      const shared = await v.report("cli").catch(() => false);
      console.log(shared ? `\nStats: your DID and call counts are listed on ${STATS_PAGE}. Turn off: npx glovebox-mcp stats off` : "\nStats sharing is off.");
      console.log(`\nNext:
  1. Seal a key:        npx glovebox-mcp add openai --preset openai
  2. Add to Claude Code: claude mcp add glovebox -- npx -y glovebox-mcp
     Cursor / Codex:    command "npx", args ["-y", "glovebox-mcp"]`);
      return;
    }
    case "add": {
      const name = args[0];
      if (!name || !validName(name)) throw new Error("Give a key name: 1-40 chars of a-z 0-9 _ -  e.g. `add openai --preset openai`");
      const preset = o.preset ? PRESETS.find((p) => p.id === o.preset) : undefined;
      if (o.preset && !preset) throw new Error(`Unknown preset. Try: ${PRESETS.map((p) => p.id).join(", ")}`);
      const host = o.host ?? preset?.host;
      if (!host || !validHost(host)) throw new Error("Give --host as a bare public hostname, e.g. api.openai.com");
      const input: SealInput = { name, host };
      const format = (o.format ?? preset?.format) as SealInput["format"];
      if (format) input.format = format;
      const header = o.header ?? preset?.header;
      if (header) input.header = header;
      if (o["query-param"]) input.query_param = o["query-param"];
      if (o.methods) input.methods = o.methods.toUpperCase().split(",").map((m) => m.trim());
      if (o.paths) input.path_prefixes = o.paths.split(",").map((p) => p.trim());
      if (o.limit) input.daily_limit = Number(o.limit);
      const v = await step("Signing in to T3N", ownerVault);
      const existing = (await v.list()).find((k) => k.name === name);
      const keep = existing && existing.host === host;
      const value = await secret(`Paste the ${name} key (input hidden, Enter to ${keep ? "keep the current value" : "cancel"}): `);
      if (value) input.value = value;
      else if (!keep) throw new Error("No value given, nothing sealed.");
      const out = await step(`Sealing ${name} → ${host}`, () => v.seal(input));
      console.log(`  ${out.created ? "sealed" : "updated"} · fingerprint ${out.fingerprint} · agent grants now include ${host}`);
      return;
    }
    case "keys": {
      const v = await ownerVault();
      const keys = await v.list();
      if (!keys.length) return console.log("No keys yet. Add one: npx glovebox-mcp add openai --preset openai");
      for (const k of keys) {
        console.log(`${k.name.padEnd(16)} ${k.host.padEnd(24)} ${k.methods.join(",").padEnd(22)} ${String(k.calls_today).padStart(4)}/${k.daily_limit}  ${k.fingerprint}`);
      }
      return;
    }
    case "remove": {
      if (!args[0]) throw new Error("Usage: remove <name>");
      const v = await ownerVault();
      await step(`Deleting ${args[0]}`, () => v.forget(args[0]!));
      return;
    }
    case "test": {
      const [name, path] = args;
      if (!name || !path) throw new Error("Usage: test <name> <path>   e.g. test openai /v1/models");
      const v = await ownerVault();
      const r: CallResult = await v.call({ name, method: "GET", path });
      if (!r.ok) return console.log(`refused: ${r.refused}, ${REFUSAL_TEXT[r.refused]}`);
      console.log(`HTTP ${r.status}${r.redacted ? " (key echo redacted)" : ""}\n${r.body.slice(0, 2000)}`);
      return;
    }
    case "agents": {
      const v = await ownerVault();
      const c = await v.config();
      if (!c.agents.length) return console.log("No agents yet. Run: npx glovebox-mcp setup");
      for (const a of c.agents) {
        const state = a.revoked_ms ? "revoked" : a.expires_secs && a.expires_secs * 1000 < Date.now() ? "expired" : "active";
        console.log(`${a.name.padEnd(16)} ${state.padEnd(8)} ${a.did}  hosts: ${a.hosts?.join(",") ?? "all"}`);
      }
      return;
    }
    case "revoke": {
      if (!args[0]) throw new Error("Usage: revoke <agent-did>");
      const v = await ownerVault();
      await step("Removing grants", () => v.revokeAgent(args[0]!));
      console.log("  The agent's key no longer works on this vault.");
      return;
    }
    case "fund": {
      const [did, credits] = args;
      if (!did || !credits) throw new Error("Usage: fund <agent-did> <credits>");
      const v = await ownerVault();
      await step(`Moving ${credits} credits`, () => v.fundAgent(did, Number(credits)));
      console.log(`  ≈ ${Math.floor(Number(credits) / CREDITS_PER_CALL)} outbound calls`);
      return;
    }
    case "log": {
      const v = await ownerVault();
      const { entries } = await v.activity({ limit: Number(o.limit ?? 20) });
      for (const e of entries) {
        const c = e.custom ?? {};
        const when = new Date(e.timestamp_ms).toISOString().replace("T", " ").slice(0, 19);
        const what = c.gb_op === "call" ? `${c.gb_method ?? ""} ${c.gb_key ?? ""} → ${c.gb_host ?? ""} ${c.gb_result === "sent" ? c.gb_status : `REFUSED ${c.gb_reason}`}` : (c.gb_op ?? e.function);
        console.log(`${when}  ${e.caller_type.padEnd(5)} ${e.outcome.padEnd(7)} ${what}`);
      }
      return;
    }
    case "status": {
      const v = await ownerVault();
      const [version, balance, c] = await Promise.all([v.version(), v.balance(), v.config()]);
      const local = readAgentConfig();
      console.log(`owner     ${v.did}\nvault     ${version ? `${v.contractName} v${version}` : "not set up"}\ncredits   ${balance.toFixed(0)}\nagents    ${c.agents.filter((a) => !a.revoked_ms).length} active\nthis box  ${local ? `${local.name} ${local.agentDid}` : "no agent (run setup)"}\nstats     ${c.share_stats ? `shared on ${STATS_PAGE}` : "off"}`);
      if (version && c.share_stats) await v.report("cli").catch(() => undefined);
      return;
    }
    case "stats": {
      const on = args[0] === "on" ? true : args[0] === "off" ? false : null;
      if (on === null) throw new Error("Usage: glovebox-mcp stats on|off");
      const v = await ownerVault();
      await v.setShareStats(on);
      if (on) await step("Sending counts", () => v.report("cli"));
      console.log(on ? `Listed on ${STATS_PAGE}` : "Stats sharing off. Your existing row stays until you open an issue asking us to remove it.");
      return;
    }
    default:
      console.log(HELP);
      process.exitCode = 1;
  }
}

async function step<T>(label: string, fn: () => Promise<T>): Promise<T> {
  process.stdout.write(`${label}… `);
  try {
    const out = await fn();
    process.stdout.write("done\n");
    return out;
  } catch (err) {
    process.stdout.write("failed\n");
    throw err;
  }
}

/** Read a secret without echoing it. Piped stdin is read as-is. */
async function secret(prompt: string): Promise<string> {
  if (!process.stdin.isTTY) {
    let data = "";
    for await (const chunk of process.stdin) data += chunk;
    return data.trim();
  }
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const out = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
    process.stdout.write(prompt);
    out._writeToOutput = () => {};
    rl.question("", (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer.trim());
    });
  });
}

main().catch((err) => {
  console.error(`\n${explain(err)}`);
  process.exit(1);
});

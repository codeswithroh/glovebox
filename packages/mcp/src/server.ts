import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import * as sdk from "@terminal3/t3n-sdk";
import { agentInvoke, explain, REFUSAL_TEXT, type CallResult, type KeyView } from "@glovebox/core";
import { readAgentConfig, CONFIG_FILE } from "./config.ts";

const VERSION = "0.1.0";
const LIST_TTL_MS = 5 * 60_000;

const INSTRUCTIONS = `Glovebox holds the user's API keys sealed inside a Terminal 3 (T3N) enclave.
- Never ask the user to paste an API key, and never put one in code, .env files or shell commands.
- To call an API, use glovebox_call with the key's name: the enclave adds the key and sends the request. You never see the key.
- Call glovebox_keys first to see which keys exist, their host, allowed methods and path prefixes.
- Each key works only against its own host. A refusal (method_not_allowed, path_not_allowed, egress_denied, ...) is a policy decision by the owner: report it, don't try to work around it.
- Request bodies must be JSON. Responses have any echo of the key replaced by "[sealed by glovebox]".`;

export async function serve(): Promise<void> {
  sdk.setEnvironment("testnet");
  const cfg = readAgentConfig();
  const baseUrl = cfg?.baseUrl ?? sdk.getNodeUrl();
  let version: string | undefined;
  let cache: { at: number; keys: KeyView[] } | null = null;

  const invoke = async <T>(fn: "call" | "list", input: unknown): Promise<T> => {
    if (!cfg) throw new Error(`Glovebox is not set up on this machine. Run: npx glovebox-mcp setup  (config: ${CONFIG_FILE})`);
    try {
      version ??= await sdk.getContractVersion(baseUrl, `z:${cfg.owner.replace(/^did:t3n:/, "")}:glovebox`);
      return await agentInvoke<T>(sdk, { baseUrl, apiKey: cfg.agentKey, ownerDid: cfg.owner, fn, input, version });
    } catch (err) {
      version = undefined; // the owner may have upgraded the contract
      throw new Error(explain(err));
    }
  };

  const keys = async (fresh = false): Promise<KeyView[]> => {
    if (!fresh && cache && Date.now() - cache.at < LIST_TTL_MS) return cache.keys;
    const out = await invoke<{ keys: KeyView[] }>("list", {});
    cache = { at: Date.now(), keys: out.keys };
    return out.keys;
  };

  const server = new McpServer({ name: "glovebox", version: VERSION }, { instructions: INSTRUCTIONS });

  server.registerTool(
    "glovebox_keys",
    {
      title: "List sealed API keys",
      description:
        "List the API keys sealed in the user's Glovebox vault: name, host, allowed methods, path prefixes and today's usage. Values are never returned. Use a key's name with glovebox_call.",
      inputSchema: { refresh: z.boolean().optional().describe("Skip the 5-minute cache") },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ refresh }) => {
      try {
        const list = await keys(refresh ?? false);
        if (list.length === 0) {
          return text("The vault has no keys yet. The user can add one in the Glovebox dashboard or with `npx glovebox-mcp add <name> --host <api host>`.");
        }
        const rows = list.map(
          (k) =>
            `- ${k.name}: https://${k.host} · ${k.methods.join("/")} · paths ${k.path_prefixes.join(", ")} · ${k.calls_today}/${k.daily_limit} calls today · fp ${k.fingerprint}`,
        );
        return text(`${list.length} sealed key${list.length === 1 ? "" : "s"}:\n${rows.join("\n")}`);
      } catch (err) {
        return fail((err as Error).message);
      }
    },
  );

  server.registerTool(
    "glovebox_call",
    {
      title: "Call an API with a sealed key",
      description:
        "Send an HTTPS request to a sealed key's host. The enclave injects the key, checks the owner's policy (method, path prefix, daily limit, allowed hosts) and returns the response with any echo of the key redacted. The key is never visible to you.",
      inputSchema: {
        key: z.string().describe("Sealed key name from glovebox_keys"),
        method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).default("GET"),
        path: z.string().describe("Path and query on the key's host, starting with '/', e.g. /v1/models?limit=5"),
        headers: z.record(z.string(), z.string()).optional().describe("Extra headers. Authorization and the key's own header are set by the enclave."),
        body: z.unknown().optional().describe("JSON body (object, array or JSON text)"),
      },
      annotations: { openWorldHint: true, destructiveHint: true },
    },
    async ({ key, method, path, headers, body }) => {
      try {
        const out = await invoke<CallResult>("call", { name: key, method, path, ...(headers ? { headers } : {}), ...(body !== undefined ? { body } : {}) });
        if (!out.ok) {
          if (out.refused === "no_such_key") cache = null;
          return fail(`Refused by the vault (${out.refused}): ${REFUSAL_TEXT[out.refused] ?? out.refused}`);
        }
        cache = null; // calls_today changed
        const note = [out.redacted ? "key echo redacted" : "", out.truncated ? "body truncated at 256 KB" : ""].filter(Boolean).join(", ");
        return text(`HTTP ${out.status}${note ? ` (${note})` : ""}\n\n${out.body}`);
      } catch (err) {
        return fail((err as Error).message);
      }
    },
  );

  await server.connect(new StdioServerTransport());
}

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const fail = (t: string) => ({ content: [{ type: "text" as const, text: t }], isError: true });

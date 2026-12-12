import { mkdirSync, readFileSync, writeFileSync, existsSync, chmodSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** What the MCP server needs. The agent key is limited by design: it can only
 * `call` and `list`, only to granted hosts, until revoked. It is not an API key. */
export interface AgentConfig {
  owner: string;
  agentDid: string;
  agentKey: string;
  name: string;
  baseUrl?: string;
}

export const CONFIG_DIR = process.env.GLOVEBOX_HOME ?? join(homedir(), ".glovebox");
export const CONFIG_FILE = join(CONFIG_DIR, "agent.json");

export function readAgentConfig(): AgentConfig | null {
  const fromEnv = process.env.GLOVEBOX_AGENT_KEY && process.env.GLOVEBOX_OWNER;
  if (fromEnv) {
    return { owner: process.env.GLOVEBOX_OWNER!, agentKey: process.env.GLOVEBOX_AGENT_KEY!, agentDid: process.env.GLOVEBOX_AGENT_DID ?? "", name: "env" };
  }
  if (!existsSync(CONFIG_FILE)) return null;
  return JSON.parse(readFileSync(CONFIG_FILE, "utf8")) as AgentConfig;
}

export function writeAgentConfig(c: AgentConfig): void {
  mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  writeFileSync(CONFIG_FILE, JSON.stringify(c, null, 2) + "\n", { mode: 0o600 });
  chmodSync(CONFIG_FILE, 0o600);
}

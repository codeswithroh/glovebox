import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import {
  T3nClient, setEnvironment, loadWasmComponent, resolveTrustAnchor,
  eth_get_address, metamask_sign, createEthAuthInput, getNodeUrl,
} from "@terminal3/t3n-sdk";

// Keys live only in the git-ignored ../.env. Never log them.
config({ path: fileURLToPath(new URL("../.env", import.meta.url)), quiet: true });
setEnvironment("testnet");

export async function connect(keyVar = "T3N_API_KEY") {
  const key = process.env[keyVar];
  if (!key) throw new Error(`${keyVar} is not set in .env`);
  const address = eth_get_address(key);
  const t3n = new T3nClient({
    trustAnchor: await resolveTrustAnchor("testnet"),
    wasmComponent: await loadWasmComponent(),
    handlers: { EthSign: metamask_sign(address, undefined, key) },
  });
  await t3n.handshake();
  const did = await t3n.authenticate(createEthAuthInput(address));
  return { t3n, did: did.value as string, baseUrl: getNodeUrl() };
}

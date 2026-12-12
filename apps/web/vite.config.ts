import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

const NODE = "https://cn-api.sg.testnet.t3n.terminal3.io";

// `/app` and `/app/<anything>` serve the dashboard (Vercel does the same via rewrites).
const appRoute: Plugin = {
  name: "glovebox-app-route",
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      if (req.url && /^\/app(\/[^.]*)?(\?.*)?$/.test(req.url)) req.url = "/app/index.html";
      else if (req.url && /^\/stats\/?(\?.*)?$/.test(req.url)) req.url = "/stats/index.html";
      next();
    });
  },
};

export default defineConfig({
  plugins: [react(), appRoute],
  appType: "mpa",
  server: {
    port: 5180,
    // Same-origin relay: T3 nodes only answer browser calls from allow-listed
    // origins. The session is still encrypted end to end to the enclave.
    proxy: { "/t3": { target: NODE, changeOrigin: true, rewrite: (p) => p.replace(/^\/t3/, "") } },
  },
  optimizeDeps: { exclude: ["@terminal3/t3n-sdk"] },
  build: {
    target: "es2022",
    rollupOptions: {
      input: {
        landing: fileURLToPath(new URL("./index.html", import.meta.url)),
        app: fileURLToPath(new URL("./app/index.html", import.meta.url)),
        stats: fileURLToPath(new URL("./stats/index.html", import.meta.url)),
      },
    },
  },
});

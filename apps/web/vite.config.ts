/**
 * Vite config of the web app: React plugin and the dev proxy that forwards /api to the server
 * (apps/server, PORT 8787), so the browser only ever talks to its own origin.
 */
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { "/api": "http://localhost:8787" },
  },
});

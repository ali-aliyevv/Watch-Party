import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

declare const process: { env: Record<string, string | undefined> };

/* In development the page and the backend share one origin: Vite forwards the API and the socket. */
const backend = process.env.BACKEND_URL ?? "http://localhost:4000";
const proxy = {
  "/api": { target: backend, changeOrigin: true },
  "/socket.io": { target: backend, changeOrigin: true, ws: true },
  // the extension is packed by the backend, for the address it is downloaded from
  "/watchparty-extension": { target: backend, changeOrigin: true },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { proxy },
  preview: { proxy },
  build: { target: "es2022", chunkSizeWarningLimit: 900 },
});

import { defineConfig } from "vite";

export default defineConfig({
  server: {
    port: 5173,
    host: true,
    strictPort: true,
  },
  optimizeDeps: {
    exclude: ["@spd/shared"],
  },
  build: {
    target: "ES2022",
  },
});

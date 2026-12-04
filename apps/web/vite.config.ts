import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Read env (VITE_API_URL, …) from the repo-root .env so one file drives the whole stack.
  envDir: fileURLToPath(new URL("../../", import.meta.url)),
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    host: true,
    port: 5173,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ["react", "react/jsx-runtime", "react-dom", "react-router-dom"],
          motion: ["motion"],
          // No hand-made markdown chunk: it claimed react/jsx-runtime as one of its dependencies, so every
          // component's JSX imported it and ~160 KB of markdown code loaded at startup. The renderer is only
          // reached through a dynamic import (components/markdown.tsx), so it splits off on its own.
        },
      },
    },
  },
});

import { defineConfig } from "tsup";

// `@kosh/shared` ships TypeScript source (its package.json points at src/index.ts), so it must be
// bundled into dist/ — left external, `node dist/server.js` tries to load .ts files at runtime and
// crashes with ERR_MODULE_NOT_FOUND. Every other dependency stays external (installed by npm).
export default defineConfig({
  entry: ["src/server.ts"],
  format: ["esm"],
  noExternal: ["@kosh/shared"],
  clean: true, // drop stale chunks from earlier builds
});

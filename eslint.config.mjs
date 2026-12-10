import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // `const { drop: _drop, ...rest } = obj` is the codebase's way to omit a field.
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
      // React Compiler advisory rules (eslint-plugin-react-hooks 7). The existing
      // components predate them: setState-in-effect needs a per-component refactor,
      // and `refs` misreads @hello-pangea/dnd's `innerRef` callback as a ref read.
      // Kept visible as warnings until they are cleaned up (see qa/BASELINE.md).
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/refs": "warn",
    },
  },
  globalIgnores([
    ".next/**",
    "next-env.d.ts",
    // Copied from node_modules at build time (essentia.js, onnxruntime-web, signalsmith-stretch).
    "public/essentia/**",
    "public/ort/**",
    "public/studio/**",
    "qa/screenshots/**",
    "qa/console/**",
    // Coding agents' git worktrees (Claude Code puts them inside the repo).
    ".claude/**",
  ]),
]);

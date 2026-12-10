// Lets plain `node` run the repo's TypeScript (`node --import ./scripts/cache-builder/register.mjs …`):
// maps the `@/` alias to the repo root, resolves extensionless imports, and
// transpiles .ts with the repo's TypeScript so type-only imports are dropped.
import { register } from "node:module";

register("./resolve.mjs", import.meta.url);

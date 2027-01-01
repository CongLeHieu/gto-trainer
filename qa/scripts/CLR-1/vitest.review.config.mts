import { defineConfig } from "vitest/config";
export default defineConfig({ test: { include: ["qa/scripts/CLR-1/*.review.ts"], testTimeout: 600000 } });

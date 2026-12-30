import { defineConfig } from "drizzle-kit";

// Only for writing migrations. `bun run migrate` runs them, and so does the server on this computer when it starts.
export default defineConfig({ dialect: "postgresql", schema: "./src/schema.ts", out: "./drizzle" });

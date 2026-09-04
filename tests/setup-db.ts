import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export default async function setup() {
  const directory = await mkdtemp(join(tmpdir(), "recoverx-tests-"));
  const database = join(directory, "workflow.db").replaceAll("\\", "/");
  process.env.DATABASE_URL = `file:${database}`;
  delete process.env.TURSO_DATABASE_URL;
  delete process.env.TURSO_AUTH_TOKEN;
  const options = { stdio: "pipe" as const, env: process.env };
  try {
    execFileSync(process.execPath, [resolve("node_modules/prisma/build/index.js"), "db", "push", "--skip-generate"], options);
    execFileSync(process.execPath, [resolve("node_modules/tsx/dist/cli.mjs"), "prisma/seed.ts"], options);
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
  return () => rm(directory, { recursive: true, force: true });
}

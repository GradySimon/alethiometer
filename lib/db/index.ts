import fs from "node:fs";
import path from "node:path";

import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";

import { bootstrapSchema } from "@/lib/db/bootstrap";
import * as schema from "@/lib/db/schema";

const dbPath = path.join(process.cwd(), "data", "alethiometer.sqlite");

fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const sqlite = new Database(dbPath);
sqlite.exec("PRAGMA busy_timeout = 5000");

export const db = drizzle(sqlite, { schema });

let schemaReady = false;
let schemaInitPromise: Promise<void> | null = null;

export async function ensureSchema() {
  if (schemaReady) {
    return;
  }

  if (!schemaInitPromise) {
    schemaInitPromise = initSchema();
  }

  await schemaInitPromise;
}

async function initSchema() {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      bootstrapSchema(sqlite);

      schemaReady = true;
      return;
    } catch (error) {
      if (!isBusyError(error) || attempt === 7) {
        throw error;
      }

      await new Promise((resolve) => setTimeout(resolve, 120 * (attempt + 1)));
    }
  }
}

function isBusyError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const code = "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
  return code.startsWith("SQLITE_BUSY");
}

import fs from "node:fs";
import path from "node:path";

import { Database } from "bun:sqlite";

import { bootstrapSchema } from "../lib/db/bootstrap";

const dbPath = path.join(process.cwd(), "data", "alethiometer.sqlite");

export function resetDatabase(databasePath = dbPath) {
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });

  for (const suffix of ["", "-wal", "-shm"]) {
    const candidate = `${databasePath}${suffix}`;
    if (fs.existsSync(candidate)) {
      fs.unlinkSync(candidate);
    }
  }

  const sqlite = new Database(databasePath);
  sqlite.exec("PRAGMA busy_timeout = 5000");
  bootstrapSchema(sqlite);
  sqlite.close();
}

if (import.meta.main) {
  resetDatabase();
  console.log(`Database reset at ${dbPath}`);
}

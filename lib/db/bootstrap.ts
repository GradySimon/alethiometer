import type { Database } from "bun:sqlite";

export const SCHEMA_BOOTSTRAP_SQL = `
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS questions (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS assessments (
    id TEXT PRIMARY KEY,
    question_id TEXT NOT NULL,
    author TEXT NOT NULL,
    probability INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY(question_id) REFERENCES questions(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS evidence (
    id TEXT PRIMARY KEY,
    question_id TEXT NOT NULL,
    type TEXT NOT NULL,
    content TEXT NOT NULL,
    source_question_id TEXT,
    created_at INTEGER NOT NULL,
    FOREIGN KEY(question_id) REFERENCES questions(id) ON DELETE CASCADE,
    FOREIGN KEY(source_question_id) REFERENCES questions(id) ON DELETE SET NULL
  );

  CREATE INDEX IF NOT EXISTS idx_assessments_question_created
    ON assessments(question_id, created_at DESC);

  CREATE INDEX IF NOT EXISTS idx_evidence_question_created
    ON evidence(question_id, created_at DESC);

  CREATE INDEX IF NOT EXISTS idx_evidence_source_question
    ON evidence(source_question_id);
`;

export function bootstrapSchema(sqlite: Database) {
  sqlite.exec(SCHEMA_BOOTSTRAP_SQL);
}

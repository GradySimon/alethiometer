import { relations } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { base64UuidV4 } from "@/lib/ids";

export const questions = sqliteTable("questions", {
  id: text("id").primaryKey().$defaultFn(() => base64UuidV4()),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  createdAt: integer("created_at", { mode: "number" })
    .notNull()
    .$defaultFn(() => Date.now())
});

export const assessments = sqliteTable("assessments", {
  id: text("id").primaryKey().$defaultFn(() => base64UuidV4()),
  questionId: text("question_id")
    .notNull()
    .references(() => questions.id, { onDelete: "cascade" }),
  author: text("author").notNull(),
  probability: integer("probability").notNull(),
  createdAt: integer("created_at", { mode: "number" })
    .notNull()
    .$defaultFn(() => Date.now())
});

export const evidence = sqliteTable("evidence", {
  id: text("id").primaryKey().$defaultFn(() => base64UuidV4()),
  questionId: text("question_id")
    .notNull()
    .references(() => questions.id, { onDelete: "cascade" }),
  type: text("type", {
    enum: ["note", "url", "question", "question_link"]
  }).notNull(),
  content: text("content").notNull(),
  sourceQuestionId: text("source_question_id").references(() => questions.id, {
    onDelete: "set null"
  }),
  createdAt: integer("created_at", { mode: "number" })
    .notNull()
    .$defaultFn(() => Date.now())
});

export const questionRelations = relations(questions, ({ many }) => ({
  assessments: many(assessments),
  evidence: many(evidence)
}));

export const assessmentRelations = relations(assessments, ({ one }) => ({
  question: one(questions, {
    fields: [assessments.questionId],
    references: [questions.id]
  })
}));

export const evidenceRelations = relations(evidence, ({ one }) => ({
  question: one(questions, {
    fields: [evidence.questionId],
    references: [questions.id]
  }),
  sourceQuestion: one(questions, {
    fields: [evidence.sourceQuestionId],
    references: [questions.id]
  })
}));

export type QuestionRow = typeof questions.$inferSelect;
export type AssessmentRow = typeof assessments.$inferSelect;
export type EvidenceRow = typeof evidence.$inferSelect;

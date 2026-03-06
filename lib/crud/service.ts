import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { db as defaultDb } from "@/lib/db";
import { assessments, evidence, questions } from "@/lib/db/schema";
import type {
  Assessment,
  EvidenceItem,
  EvidenceType,
  QuestionDetail,
  QuestionLink,
  QuestionsResponse,
  QuestionSummary
} from "@/lib/types";

export type CrudErrorCode = "NOT_FOUND" | "VALIDATION";

export class CrudError extends Error {
  readonly code: CrudErrorCode;
  readonly status: number;

  constructor(code: CrudErrorCode, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function isCrudError(error: unknown): error is CrudError {
  return error instanceof CrudError;
}

type DbClient = typeof defaultDb;
type EvidenceKind = "note" | "url" | "question";

export interface QuestionCreateInput {
  title?: string;
  description?: string;
}

export interface QuestionUpdateInput {
  title?: string;
  description?: string;
}

export interface AssessmentCreateInput {
  author?: string;
  probability?: number;
}

export interface AssessmentUpdateInput {
  author?: string;
  probability?: number;
}

export interface EvidenceCreateInput {
  type?: EvidenceType;
  content?: string;
  sourceQuestionId?: string | null;
}

export interface EvidenceUpdateInput {
  type?: EvidenceType;
  content?: string;
  sourceQuestionId?: string | null;
}

function notFound(entity: string): CrudError {
  return new CrudError("NOT_FOUND", `${entity} not found.`, 404);
}

function validation(message: string): CrudError {
  return new CrudError("VALIDATION", message, 400);
}

function normalizeEvidenceType(type: EvidenceType | undefined): EvidenceKind {
  const raw = (type ?? "note").trim();
  if (raw === "question_link") {
    return "question";
  }

  if (raw === "note" || raw === "url" || raw === "question") {
    return raw;
  }

  throw validation("Unsupported evidence type.");
}

function toAssessment(item: typeof assessments.$inferSelect): Assessment {
  return {
    id: item.id,
    questionId: item.questionId,
    author: item.author,
    probability: item.probability,
    createdAt: item.createdAt
  };
}

function toEvidence(item: typeof evidence.$inferSelect): EvidenceItem {
  return {
    id: item.id,
    questionId: item.questionId,
    type: item.type,
    content: item.content,
    sourceQuestionId: item.sourceQuestionId,
    createdAt: item.createdAt
  };
}

async function getQuestionRow(dbClient: DbClient, id: string) {
  const [row] = await dbClient
    .select()
    .from(questions)
    .where(eq(questions.id, id))
    .limit(1);

  return row ?? null;
}

async function requireQuestionRow(dbClient: DbClient, id: string) {
  const row = await getQuestionRow(dbClient, id);
  if (!row) {
    throw notFound("Question");
  }
  return row;
}

async function getAssessmentRow(dbClient: DbClient, id: string) {
  const [row] = await dbClient
    .select()
    .from(assessments)
    .where(eq(assessments.id, id))
    .limit(1);

  return row ?? null;
}

async function requireAssessmentRow(dbClient: DbClient, id: string) {
  const row = await getAssessmentRow(dbClient, id);
  if (!row) {
    throw notFound("Assessment");
  }
  return row;
}

async function getEvidenceRow(dbClient: DbClient, id: string) {
  const [row] = await dbClient
    .select()
    .from(evidence)
    .where(eq(evidence.id, id))
    .limit(1);

  return row ?? null;
}

async function requireEvidenceRow(dbClient: DbClient, id: string) {
  const row = await getEvidenceRow(dbClient, id);
  if (!row) {
    throw notFound("Evidence");
  }
  return row;
}

function normalizeTitle(title: string | undefined): string {
  const normalized = title?.trim() ?? "";
  if (!normalized) {
    throw validation("Question title is required.");
  }
  return normalized;
}

function normalizeDescription(description: string | undefined): string {
  return description?.trim() ?? "";
}

function normalizeAuthor(author: string | undefined): string {
  const normalized = author?.trim();
  return normalized || "Anonymous";
}

function normalizeProbability(probability: number | undefined): number {
  const parsed = Number(probability);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
    throw validation("Probability must be between 0 and 100.");
  }

  return Math.round(parsed);
}

function normalizeEvidenceContent(content: string | undefined): string {
  const normalized = content?.trim() ?? "";
  if (!normalized) {
    throw validation("Evidence content is required.");
  }

  return normalized;
}

function assertHttpUrlIfNeeded(type: EvidenceKind, content: string) {
  if (type !== "url") {
    return;
  }

  if (!/^https?:\/\//i.test(content)) {
    throw validation("URL evidence must start with http:// or https://.");
  }
}

async function normalizeSourceQuestionId(
  dbClient: DbClient,
  questionId: string,
  type: EvidenceKind,
  sourceQuestionId: string | null | undefined
) {
  if (type !== "question") {
    return null;
  }

  const normalized = sourceQuestionId?.trim() ?? "";
  if (!normalized) {
    throw validation("Linked question is required for question evidence.");
  }

  if (normalized === questionId) {
    throw validation("Linked question must be different from the target question.");
  }

  await requireQuestionRow(dbClient, normalized);
  return normalized;
}

export async function getQuestionGraph(dbClient: DbClient = defaultDb): Promise<QuestionsResponse> {
  const questionRows = await dbClient
    .select()
    .from(questions)
    .orderBy(desc(questions.createdAt));

  const latestAssessmentTimes = dbClient
    .select({
      questionId: assessments.questionId,
      maxCreatedAt: sql<number>`max(${assessments.createdAt})`.as("max_created_at")
    })
    .from(assessments)
    .groupBy(assessments.questionId)
    .as("latest_assessment_times");

  const assessmentRows = await dbClient
    .select({
      id: assessments.id,
      questionId: assessments.questionId,
      author: assessments.author,
      probability: assessments.probability,
      createdAt: assessments.createdAt
    })
    .from(assessments)
    .innerJoin(
      latestAssessmentTimes,
      and(
        eq(assessments.questionId, latestAssessmentTimes.questionId),
        eq(assessments.createdAt, latestAssessmentTimes.maxCreatedAt)
      )
    );

  const linkRows = await dbClient
    .select({
      id: evidence.id,
      sourceQuestionId: evidence.sourceQuestionId,
      targetQuestionId: evidence.questionId,
      createdAt: evidence.createdAt
    })
    .from(evidence)
    .where(inArray(evidence.type, ["question", "question_link"]));

  const latestByQuestion = new Map<string, Assessment>();

  for (const row of assessmentRows) {
    if (!latestByQuestion.has(row.questionId)) {
      latestByQuestion.set(row.questionId, {
        id: row.id,
        questionId: row.questionId,
        author: row.author,
        probability: row.probability,
        createdAt: row.createdAt
      });
    }
  }

  const mappedQuestions: QuestionSummary[] = questionRows.map((row) => ({
    id: row.id,
    title: row.title,
    description: row.description,
    createdAt: row.createdAt,
    latestAssessment: latestByQuestion.get(row.id) ?? null
  }));

  const links: QuestionLink[] = linkRows
    .filter((row) => row.sourceQuestionId)
    .map((row) => ({
      id: row.id,
      sourceQuestionId: row.sourceQuestionId!,
      targetQuestionId: row.targetQuestionId,
      createdAt: row.createdAt
    }));

  return {
    questions: mappedQuestions,
    links
  };
}

export async function listQuestions(dbClient: DbClient = defaultDb): Promise<QuestionSummary[]> {
  const graph = await getQuestionGraph(dbClient);
  return graph.questions;
}

export async function getQuestionDetail(
  questionId: string,
  dbClient: DbClient = defaultDb
): Promise<QuestionDetail> {
  const question = await requireQuestionRow(dbClient, questionId);

  const assessmentsForQuestion = await dbClient
    .select()
    .from(assessments)
    .where(eq(assessments.questionId, questionId))
    .orderBy(desc(assessments.createdAt));

  const evidenceRows = await dbClient
    .select()
    .from(evidence)
    .where(eq(evidence.questionId, questionId))
    .orderBy(desc(evidence.createdAt));

  const sourceQuestionIds = [
    ...new Set(
      evidenceRows.flatMap((item) => (item.sourceQuestionId ? [item.sourceQuestionId] : []))
    )
  ];

  const sourceQuestions = sourceQuestionIds.length
    ? await dbClient.select().from(questions).where(inArray(questions.id, sourceQuestionIds))
    : [];

  const latestSourceAssessmentTimes = sourceQuestionIds.length
    ? dbClient
        .select({
          questionId: assessments.questionId,
          maxCreatedAt: sql<number>`max(${assessments.createdAt})`.as("max_created_at")
        })
        .from(assessments)
        .where(inArray(assessments.questionId, sourceQuestionIds))
        .groupBy(assessments.questionId)
        .as("latest_source_assessment_times")
    : null;

  const sourceAssessments = latestSourceAssessmentTimes
    ? await dbClient
        .select({
          id: assessments.id,
          questionId: assessments.questionId,
          author: assessments.author,
          probability: assessments.probability,
          createdAt: assessments.createdAt
        })
        .from(assessments)
        .innerJoin(
          latestSourceAssessmentTimes,
          and(
            eq(assessments.questionId, latestSourceAssessmentTimes.questionId),
            eq(assessments.createdAt, latestSourceAssessmentTimes.maxCreatedAt)
          )
        )
    : [];

  const sourceQuestionById = new Map(sourceQuestions.map((item) => [item.id, item]));
  const latestSourceAssessmentByQuestion = new Map<string, Assessment>();

  for (const item of sourceAssessments) {
    if (!latestSourceAssessmentByQuestion.has(item.questionId)) {
      latestSourceAssessmentByQuestion.set(item.questionId, {
        id: item.id,
        questionId: item.questionId,
        author: item.author,
        probability: item.probability,
        createdAt: item.createdAt
      });
    }
  }

  const mappedAssessments = assessmentsForQuestion.map((item) => toAssessment(item));

  const mappedEvidence: EvidenceItem[] = evidenceRows.map((item) => ({
    ...toEvidence(item),
    sourceQuestionTitle: item.sourceQuestionId
      ? sourceQuestionById.get(item.sourceQuestionId)?.title
      : undefined,
    sourceQuestionLatestAssessment: item.sourceQuestionId
      ? latestSourceAssessmentByQuestion.get(item.sourceQuestionId) ?? null
      : undefined
  }));

  return {
    id: question.id,
    title: question.title,
    description: question.description,
    createdAt: question.createdAt,
    latestAssessment: mappedAssessments[0] ?? null,
    assessments: mappedAssessments,
    evidence: mappedEvidence
  };
}

export async function createQuestion(
  input: QuestionCreateInput,
  dbClient: DbClient = defaultDb
) {
  const title = normalizeTitle(input.title);
  const description = normalizeDescription(input.description);

  const inserted = await dbClient
    .insert(questions)
    .values({
      title,
      description
    })
    .returning();

  return inserted[0];
}

export async function updateQuestion(
  questionId: string,
  input: QuestionUpdateInput,
  dbClient: DbClient = defaultDb
) {
  await requireQuestionRow(dbClient, questionId);

  const patch: { title?: string; description?: string } = {};
  if (input.title != null) {
    patch.title = normalizeTitle(input.title);
  }
  if (input.description != null) {
    patch.description = normalizeDescription(input.description);
  }

  if (!Object.keys(patch).length) {
    throw validation("Provide at least one field to update.");
  }

  const updated = await dbClient
    .update(questions)
    .set(patch)
    .where(eq(questions.id, questionId))
    .returning();

  return updated[0];
}

export async function deleteQuestion(questionId: string, dbClient: DbClient = defaultDb) {
  await requireQuestionRow(dbClient, questionId);

  const deleted = await dbClient
    .delete(questions)
    .where(eq(questions.id, questionId))
    .returning({ id: questions.id });

  return deleted[0] ?? { id: questionId };
}

export async function listAssessments(
  questionId?: string,
  dbClient: DbClient = defaultDb
): Promise<Assessment[]> {
  if (questionId) {
    await requireQuestionRow(dbClient, questionId);
    const rows = await dbClient
      .select()
      .from(assessments)
      .where(eq(assessments.questionId, questionId))
      .orderBy(desc(assessments.createdAt));

    return rows.map((item) => toAssessment(item));
  }

  const rows = await dbClient
    .select()
    .from(assessments)
    .orderBy(desc(assessments.createdAt));

  return rows.map((item) => toAssessment(item));
}

export async function getAssessment(assessmentId: string, dbClient: DbClient = defaultDb) {
  const row = await requireAssessmentRow(dbClient, assessmentId);
  return toAssessment(row);
}

export async function createAssessment(
  questionId: string,
  input: AssessmentCreateInput,
  dbClient: DbClient = defaultDb
) {
  await requireQuestionRow(dbClient, questionId);

  const author = normalizeAuthor(input.author);
  const probability = normalizeProbability(input.probability);

  const inserted = await dbClient
    .insert(assessments)
    .values({
      questionId,
      author,
      probability
    })
    .returning();

  return inserted[0];
}

export async function updateAssessment(
  assessmentId: string,
  input: AssessmentUpdateInput,
  dbClient: DbClient = defaultDb
) {
  await requireAssessmentRow(dbClient, assessmentId);

  const patch: { author?: string; probability?: number } = {};
  if (input.author != null) {
    patch.author = normalizeAuthor(input.author);
  }
  if (input.probability != null) {
    patch.probability = normalizeProbability(input.probability);
  }

  if (!Object.keys(patch).length) {
    throw validation("Provide at least one field to update.");
  }

  const updated = await dbClient
    .update(assessments)
    .set(patch)
    .where(eq(assessments.id, assessmentId))
    .returning();

  return updated[0];
}

export async function deleteAssessment(
  assessmentId: string,
  dbClient: DbClient = defaultDb
) {
  await requireAssessmentRow(dbClient, assessmentId);

  const deleted = await dbClient
    .delete(assessments)
    .where(eq(assessments.id, assessmentId))
    .returning({ id: assessments.id });

  return deleted[0] ?? { id: assessmentId };
}

export async function listEvidence(
  questionId?: string,
  dbClient: DbClient = defaultDb
): Promise<EvidenceItem[]> {
  if (questionId) {
    await requireQuestionRow(dbClient, questionId);
    const rows = await dbClient
      .select()
      .from(evidence)
      .where(eq(evidence.questionId, questionId))
      .orderBy(desc(evidence.createdAt));

    return rows.map((item) => toEvidence(item));
  }

  const rows = await dbClient.select().from(evidence).orderBy(desc(evidence.createdAt));
  return rows.map((item) => toEvidence(item));
}

export async function getEvidence(evidenceId: string, dbClient: DbClient = defaultDb) {
  const row = await requireEvidenceRow(dbClient, evidenceId);
  return toEvidence(row);
}

export async function createEvidence(
  questionId: string,
  input: EvidenceCreateInput,
  dbClient: DbClient = defaultDb
) {
  await requireQuestionRow(dbClient, questionId);

  const type = normalizeEvidenceType(input.type);
  const content = normalizeEvidenceContent(input.content);
  assertHttpUrlIfNeeded(type, content);
  const sourceQuestionId = await normalizeSourceQuestionId(
    dbClient,
    questionId,
    type,
    input.sourceQuestionId
  );

  const inserted = await dbClient
    .insert(evidence)
    .values({
      questionId,
      type,
      content,
      sourceQuestionId
    })
    .returning();

  return inserted[0];
}

export async function updateEvidence(
  evidenceId: string,
  input: EvidenceUpdateInput,
  dbClient: DbClient = defaultDb
) {
  const existing = await requireEvidenceRow(dbClient, evidenceId);

  const hasType = input.type != null;
  const hasContent = input.content != null;
  const hasSource = input.sourceQuestionId !== undefined;

  if (!hasType && !hasContent && !hasSource) {
    throw validation("Provide at least one field to update.");
  }

  const type = normalizeEvidenceType((input.type as EvidenceType | undefined) ?? existing.type);
  const content = hasContent ? normalizeEvidenceContent(input.content) : existing.content;
  assertHttpUrlIfNeeded(type, content);

  const sourceSeed =
    hasSource || type === "question"
      ? input.sourceQuestionId ?? existing.sourceQuestionId
      : null;
  const sourceQuestionId = await normalizeSourceQuestionId(
    dbClient,
    existing.questionId,
    type,
    sourceSeed
  );

  const updated = await dbClient
    .update(evidence)
    .set({
      type,
      content,
      sourceQuestionId
    })
    .where(eq(evidence.id, evidenceId))
    .returning();

  return updated[0];
}

export async function deleteEvidence(evidenceId: string, dbClient: DbClient = defaultDb) {
  await requireEvidenceRow(dbClient, evidenceId);

  const deleted = await dbClient
    .delete(evidence)
    .where(eq(evidence.id, evidenceId))
    .returning({ id: evidence.id });

  return deleted[0] ?? { id: evidenceId };
}

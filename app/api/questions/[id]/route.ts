import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { NextResponse } from "next/server";

import { db, ensureSchema } from "@/lib/db";
import { assessments, evidence, questions } from "@/lib/db/schema";
import type { Assessment, EvidenceItem, QuestionDetail } from "@/lib/types";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  await ensureSchema();

  const [question] = await db.select().from(questions).where(eq(questions.id, id)).limit(1);

  if (!question) {
    return NextResponse.json({ error: "Question not found." }, { status: 404 });
  }

  const assessmentsForQuestion = await db
    .select()
    .from(assessments)
    .where(eq(assessments.questionId, id))
    .orderBy(desc(assessments.createdAt));

  const evidenceRows = await db
    .select()
    .from(evidence)
    .where(eq(evidence.questionId, id))
    .orderBy(desc(evidence.createdAt));

  const sourceQuestionIds = [...new Set(evidenceRows.flatMap((item) => (item.sourceQuestionId ? [item.sourceQuestionId] : [])))];

  const sourceQuestions = sourceQuestionIds.length
    ? await db.select().from(questions).where(inArray(questions.id, sourceQuestionIds))
    : [];

  const latestSourceAssessmentTimes = sourceQuestionIds.length
    ? db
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
    ? await db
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

  const mappedAssessments: Assessment[] = assessmentsForQuestion.map((item) => ({
    id: item.id,
    questionId: item.questionId,
    author: item.author,
    probability: item.probability,
    createdAt: item.createdAt
  }));

  const mappedEvidence: EvidenceItem[] = evidenceRows.map((item) => ({
    id: item.id,
    questionId: item.questionId,
    type: item.type,
    content: item.content,
    sourceQuestionId: item.sourceQuestionId,
    createdAt: item.createdAt,
    sourceQuestionTitle: item.sourceQuestionId ? sourceQuestionById.get(item.sourceQuestionId)?.title : undefined,
    sourceQuestionLatestAssessment: item.sourceQuestionId
      ? latestSourceAssessmentByQuestion.get(item.sourceQuestionId) ?? null
      : undefined
  }));

  const payload: QuestionDetail = {
    id: question.id,
    title: question.title,
    description: question.description,
    createdAt: question.createdAt,
    latestAssessment: mappedAssessments[0] ?? null,
    assessments: mappedAssessments,
    evidence: mappedEvidence
  };

  return NextResponse.json(payload);
}

import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { NextResponse } from "next/server";

import { db, ensureSchema } from "@/lib/db";
import { assessments, evidence, questions } from "@/lib/db/schema";
import type { Assessment, QuestionLink, QuestionSummary } from "@/lib/types";

export const runtime = "nodejs";

export async function GET() {
  await ensureSchema();

  const questionRows = await db.select().from(questions).orderBy(desc(questions.createdAt));
  const latestAssessmentTimes = db
    .select({
      questionId: assessments.questionId,
      maxCreatedAt: sql<number>`max(${assessments.createdAt})`.as("max_created_at")
    })
    .from(assessments)
    .groupBy(assessments.questionId)
    .as("latest_assessment_times");

  const assessmentRows = await db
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
  const linkRows = await db
    .select({
      id: evidence.id,
      sourceQuestionId: evidence.sourceQuestionId,
      targetQuestionId: evidence.questionId,
      createdAt: evidence.createdAt
    })
    .from(evidence)
    .where(inArray(evidence.type, ["question", "question_link"]));

  const latestByQuestion = new Map<string, Assessment>();

  for (const item of assessmentRows) {
    if (!latestByQuestion.has(item.questionId)) {
      latestByQuestion.set(item.questionId, {
        id: item.id,
        questionId: item.questionId,
        author: item.author,
        probability: item.probability,
        createdAt: item.createdAt
      });
    }
  }

  const mappedQuestions: QuestionSummary[] = questionRows.map((question) => ({
    id: question.id,
    title: question.title,
    description: question.description,
    createdAt: question.createdAt,
    latestAssessment: latestByQuestion.get(question.id) ?? null
  }));

  const links: QuestionLink[] = linkRows
    .filter((item) => item.sourceQuestionId)
    .map((item) => ({
      id: item.id,
      sourceQuestionId: item.sourceQuestionId!,
      targetQuestionId: item.targetQuestionId,
      createdAt: item.createdAt
    }));

  return NextResponse.json({
    questions: mappedQuestions,
    links
  });
}

export async function POST(request: Request) {
  try {
    await ensureSchema();

    const body = (await request.json()) as { title?: string; description?: string };
    const title = body.title?.trim();

    if (!title) {
      return NextResponse.json({ error: "Question title is required." }, { status: 400 });
    }

    const inserted = await db
      .insert(questions)
      .values({
        title,
        description: body.description?.trim() ?? ""
      })
      .returning();

    return NextResponse.json(
      {
        question: inserted[0]
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json(
      {
        error: "Failed to create question."
      },
      { status: 500 }
    );
  }
}

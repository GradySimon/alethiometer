import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";

import { db, ensureSchema } from "@/lib/db";
import { evidence, questions } from "@/lib/db/schema";
import type { EvidenceType } from "@/lib/types";

export const runtime = "nodejs";

const supportedTypes: EvidenceType[] = ["note", "url", "question", "question_link"];

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const { id } = await context.params;

  try {
    await ensureSchema();

    const [question] = await db.select({ id: questions.id }).from(questions).where(eq(questions.id, id)).limit(1);

    if (!question) {
      return NextResponse.json({ error: "Question not found." }, { status: 404 });
    }

    const body = (await request.json()) as {
      type?: EvidenceType;
      content?: string;
      sourceQuestionId?: string | null;
    };

    const requestedType = body.type ?? "note";
    const type: EvidenceType = requestedType === "question_link" ? "question" : requestedType;

    if (!supportedTypes.includes(type)) {
      return NextResponse.json({ error: "Unsupported evidence type." }, { status: 400 });
    }

    const content = body.content?.trim() ?? "";

    if (!content) {
      return NextResponse.json({ error: "Evidence content is required." }, { status: 400 });
    }

    const sourceQuestionId = body.sourceQuestionId?.trim() || null;

    if (type === "question") {
      if (!sourceQuestionId) {
        return NextResponse.json(
          {
            error: "Linked question is required for question evidence."
          },
          { status: 400 }
        );
      }

      const [sourceQuestion] = await db
        .select({ id: questions.id })
        .from(questions)
        .where(eq(questions.id, sourceQuestionId))
        .limit(1);

      if (!sourceQuestion) {
        return NextResponse.json({ error: "Linked question does not exist." }, { status: 404 });
      }
    }

    const inserted = await db
      .insert(evidence)
      .values({
        questionId: id,
        type,
        content,
        sourceQuestionId: type === "question" ? sourceQuestionId : null
      })
      .returning();

    return NextResponse.json({ evidence: inserted[0] }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Failed to add evidence." }, { status: 500 });
  }
}

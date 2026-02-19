import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";

import { db, ensureSchema } from "@/lib/db";
import { assessments, questions } from "@/lib/db/schema";

export const runtime = "nodejs";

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

    const body = (await request.json()) as { author?: string; probability?: number };
    const author = body.author?.trim() || "Anonymous";
    const probability = Number(body.probability);

    if (!Number.isFinite(probability) || probability < 0 || probability > 100) {
      return NextResponse.json({ error: "Probability must be between 0 and 100." }, { status: 400 });
    }

    const inserted = await db
      .insert(assessments)
      .values({
        questionId: id,
        author,
        probability: Math.round(probability)
      })
      .returning();

    return NextResponse.json({ assessment: inserted[0] }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Failed to create assessment." }, { status: 500 });
  }
}

import { NextResponse } from "next/server";

import { createEvidence, isCrudError } from "@/lib/crud/service";
import { ensureSchema } from "@/lib/db";
import type { EvidenceType } from "@/lib/types";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const { id } = await context.params;

  try {
    await ensureSchema();

    const body = (await request.json()) as {
      type?: EvidenceType;
      content?: string;
      sourceQuestionId?: string | null;
    };

    const inserted = await createEvidence(id, {
      type: body.type,
      content: body.content,
      sourceQuestionId: body.sourceQuestionId
    });

    return NextResponse.json({ evidence: inserted }, { status: 201 });
  } catch (error) {
    if (isCrudError(error)) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    return NextResponse.json({ error: "Failed to add evidence." }, { status: 500 });
  }
}

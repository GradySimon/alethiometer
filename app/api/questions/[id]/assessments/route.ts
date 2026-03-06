import { NextResponse } from "next/server";

import { createAssessment, isCrudError } from "@/lib/crud/service";
import { ensureSchema } from "@/lib/db";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const { id } = await context.params;

  try {
    await ensureSchema();

    const body = (await request.json()) as { author?: string; probability?: number };
    const inserted = await createAssessment(id, {
      author: body.author,
      probability: body.probability
    });

    return NextResponse.json({ assessment: inserted }, { status: 201 });
  } catch (error) {
    if (isCrudError(error)) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    return NextResponse.json({ error: "Failed to create assessment." }, { status: 500 });
  }
}

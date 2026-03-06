import { NextResponse } from "next/server";

import { createQuestion, getQuestionGraph, isCrudError } from "@/lib/crud/service";
import { ensureSchema } from "@/lib/db";

export const runtime = "nodejs";

export async function GET() {
  try {
    await ensureSchema();
    const graph = await getQuestionGraph();
    return NextResponse.json(graph);
  } catch (error) {
    if (isCrudError(error)) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    return NextResponse.json({ error: "Failed to load graph." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await ensureSchema();

    const body = (await request.json()) as { title?: string; description?: string };
    const inserted = await createQuestion({
      title: body.title,
      description: body.description
    });

    return NextResponse.json(
      {
        question: inserted
      },
      { status: 201 }
    );
  } catch (error) {
    if (isCrudError(error)) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    return NextResponse.json({ error: "Failed to create question." }, { status: 500 });
  }
}

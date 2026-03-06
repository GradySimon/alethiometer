import { NextResponse } from "next/server";

import {
  deleteQuestion,
  getQuestionDetail,
  isCrudError
} from "@/lib/crud/service";
import { ensureSchema } from "@/lib/db";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    await ensureSchema();

    const detail = await getQuestionDetail(id);
    return NextResponse.json(detail);
  } catch (error) {
    if (isCrudError(error)) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    return NextResponse.json({ error: "Failed to load question." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    await ensureSchema();

    const deleted = await deleteQuestion(id);
    return NextResponse.json({ deletedQuestionId: deleted.id });
  } catch (error) {
    if (isCrudError(error)) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    return NextResponse.json({ error: "Failed to delete question." }, { status: 500 });
  }
}

import path from "node:path";

import cliProgress from "cli-progress";
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import OpenAI from "openai";
import pRetry from "p-retry";

import { assessments, evidence, questions } from "../lib/db/schema";
import { base64UuidV4 } from "../lib/ids";
import { resetDatabase } from "./reset-db";

type EvidenceKind = "note" | "url" | "question";

type PersistedQuestionState = {
  id: string;
  title: string;
  description: string;
  createdAt: number;
  latestProbability: number | null;
  assessmentCount: number;
  evidenceCount: number;
  incomingLinks: number;
  outgoingLinks: number;
};

type QuestionEntity = {
  entity_type: "question";
  temp_id: string;
  title: string;
  description: string;
};

type AssessmentEntity = {
  entity_type: "assessment";
  question_ref: string;
  author: string;
  binary_probability: number;
};

type EvidenceEntity = {
  entity_type: "evidence";
  question_ref: string;
  evidence_type: EvidenceKind;
  content: string;
  source_question_ref: string | null;
};

type BatchEntity = QuestionEntity | AssessmentEntity | EvidenceEntity;

type BatchPayload = {
  batch_summary: string;
  entities: BatchEntity[];
};

type ActivityEvent = {
  kind: "question" | "assessment" | "evidence";
  detail: string;
  questionRef: string;
  createdAt: number;
};

const dbPath = path.join(process.cwd(), "data", "alethiometer.sqlite");

const totalCalls = Number(process.env.SEED_CALLS ?? 24);
const model = process.env.SEED_MODEL ?? "gpt-5.2";
const maxSummaryQuestions = Number(process.env.SEED_SUMMARY_QUESTIONS ?? 24);
const maxRecentActivity = Number(process.env.SEED_RECENT_ACTIVITY ?? 16);
const targetQuestionCeiling = Number(process.env.SEED_TARGET_QUESTIONS ?? 55);

const SYSTEM_PROMPT = `You generate realistic forecasting and reasoning activity for Alethiometer, a belief-mapping app.
Produce data that looks like real user behavior over time: adding questions, revising assessments, and attaching evidence.
Return only JSON that matches the provided schema.`;

const OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["batch_summary", "entities"],
  properties: {
    batch_summary: { type: "string", minLength: 10, maxLength: 280 },
    entities: {
      type: "array",
      minItems: 2,
      maxItems: 14,
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "entity_type",
          "temp_id",
          "title",
          "description",
          "question_ref",
          "author",
          "binary_probability",
          "evidence_type",
          "content",
          "source_question_ref"
        ],
        properties: {
          entity_type: { type: "string", enum: ["question", "assessment", "evidence"] },
          temp_id: { type: ["string", "null"], minLength: 3, maxLength: 40 },
          title: { type: ["string", "null"], minLength: 16, maxLength: 180 },
          description: { type: ["string", "null"], minLength: 40, maxLength: 500 },
          question_ref: { type: ["string", "null"], minLength: 3, maxLength: 120 },
          author: { type: ["string", "null"], minLength: 3, maxLength: 80 },
          binary_probability: { type: ["integer", "null"], minimum: 1, maximum: 99 },
          evidence_type: {
            type: ["string", "null"],
            enum: ["note", "url", "question", null]
          },
          content: { type: ["string", "null"], minLength: 10, maxLength: 900 },
          source_question_ref: { type: ["string", "null"], minLength: 3, maxLength: 120 }
        }
      }
    }
  }
} as const;

function assertSeedConfig() {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "OPENAI_API_KEY is required and must be non-empty to run scripts/seed-db.ts"
    );
  }

  if (!Number.isFinite(totalCalls) || totalCalls < 6) {
    throw new Error("SEED_CALLS must be at least 6.");
  }

  if (!Number.isFinite(maxSummaryQuestions) || maxSummaryQuestions < 12) {
    throw new Error("SEED_SUMMARY_QUESTIONS must be at least 12.");
  }

  if (!Number.isFinite(targetQuestionCeiling) || targetQuestionCeiling < 30) {
    throw new Error("SEED_TARGET_QUESTIONS must be at least 30.");
  }

  return apiKey;
}

function clampProbability(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function normalizeUrl(content: string, batchIndex: number, evidenceIndex: number): string {
  const trimmed = content.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  return `https://example.com/research/batch-${batchIndex + 1}-e${evidenceIndex + 1}\n${trimmed}`;
}

function pickSummaryQuestions(
  allQuestions: PersistedQuestionState[],
  limit: number
): PersistedQuestionState[] {
  if (allQuestions.length <= limit) {
    return allQuestions;
  }

  const recencyTake = Math.max(10, Math.floor(limit * 0.55));
  const recent = [...allQuestions]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, recencyTake);

  const recentSet = new Set(recent.map((item) => item.id));
  const byConnectivity = [...allQuestions]
    .filter((item) => !recentSet.has(item.id))
    .sort(
      (a, b) =>
        b.evidenceCount +
        b.assessmentCount +
        b.incomingLinks +
        b.outgoingLinks -
        (a.evidenceCount +
          a.assessmentCount +
          a.incomingLinks +
          a.outgoingLinks)
    )
    .slice(0, Math.max(0, limit - recent.length));

  return [...recent, ...byConnectivity];
}

function buildBatchTargets(batchIndex: number, totalQuestions: number) {
  if (totalQuestions === 0) {
    return { newQuestions: 2, assessments: 2, evidence: 3, questionLinks: 0 };
  }

  if (totalQuestions < 16) {
    return {
      newQuestions: batchIndex % 3 === 0 ? 2 : 1,
      assessments: 2 + (batchIndex % 2),
      evidence: 3 + (batchIndex % 2),
      questionLinks: 1
    };
  }

  if (totalQuestions >= targetQuestionCeiling) {
    return {
      newQuestions: batchIndex % 10 === 0 ? 1 : 0,
      assessments: 2 + (batchIndex % 2),
      evidence: 3 + (batchIndex % 2),
      questionLinks: 1
    };
  }

  return {
    newQuestions: batchIndex % 5 === 0 ? 2 : 1,
    assessments: 2 + (batchIndex % 2),
    evidence: 3 + (batchIndex % 2),
    questionLinks: 1 + (batchIndex % 3 === 0 ? 1 : 0)
  };
}

function buildPrompt(
  batchIndex: number,
  total: number,
  targets: {
    newQuestions: number;
    assessments: number;
    evidence: number;
    questionLinks: number;
  },
  contextJson: string
): string {
  return [
    `Create organic seed activity batch ${batchIndex + 1} of ${total}.`,
    "",
    "Simulate realistic user behavior over time:",
    "- users occasionally create new questions,",
    "- frequently update existing questions with fresh assessments,",
    "- and add evidence that cross-links related questions.",
    "",
    "Return one chronological `entities` array that intermixes entity types.",
    "Use at least two different entity types every batch.",
    "For fields that do not apply to an entity type, set them to null.",
    "",
    "Relationship constraints (must follow):",
    "1. Existing question references must use exact IDs from context as `existing:<id>`.",
    "2. New question temp IDs must be unique within the batch.",
    "3. `assessment.question_ref` must resolve to either `existing:<id>` or a batch temp_id.",
    "4. `evidence.question_ref` must resolve to either `existing:<id>` or a batch temp_id.",
    "5. For `evidence.evidence_type = \"question\"`, `source_question_ref` is required and must resolve to a different question than `question_ref`.",
    "6. For `evidence.evidence_type = \"url\"`, `content` must begin with `https://` and may include a concise note on a second line.",
    "7. Include cross-links across different parts of the map. Avoid only linking adjacent or newest questions.",
    "8. Spread updates across both older and newer questions. Do not concentrate all activity on one node.",
    "9. Keep prose concise, specific, and non-repetitive.",
    "",
    "Target shape for this batch (approximate, not exact):",
    `- new questions: ${targets.newQuestions}`,
    `- assessments: ${targets.assessments}`,
    `- evidence items: ${targets.evidence}`,
    `- question-link evidence items: ${targets.questionLinks}`,
    "",
    "Current entity summary JSON:",
    contextJson
  ].join("\n");
}

function extractStructuredJson(response: unknown): unknown {
  const typed = response as {
    output_text?: string;
    output?: Array<{ content?: Array<{ type?: string; text?: string }> }>;
  };

  if (typed.output_text?.trim()) {
    return JSON.parse(typed.output_text);
  }

  for (const outputItem of typed.output ?? []) {
    for (const contentItem of outputItem.content ?? []) {
      if (contentItem.type === "output_text" && contentItem.text) {
        return JSON.parse(contentItem.text);
      }
    }
  }

  throw new Error("Response did not include structured JSON output.");
}

function normalizeEntity(item: unknown): BatchEntity | null {
  if (!item || typeof item !== "object") {
    return null;
  }

  const typed = item as Record<string, unknown>;
  const entityType = String(typed.entity_type ?? "").trim();

  if (entityType === "question") {
    return {
      entity_type: "question",
      temp_id: String(typed.temp_id ?? "q_tmp").trim(),
      title: String(typed.title ?? "Untitled question").trim(),
      description: String(typed.description ?? "No description").trim()
    };
  }

  if (entityType === "assessment") {
    return {
      entity_type: "assessment",
      question_ref: String(typed.question_ref ?? "").trim(),
      author: String(typed.author ?? "Anonymous").trim(),
      binary_probability: clampProbability(Number(typed.binary_probability ?? 50))
    };
  }

  if (entityType === "evidence") {
    const evidenceTypeRaw = String(typed.evidence_type ?? "").trim();
    const evidenceType: EvidenceKind = ["note", "url", "question"].includes(evidenceTypeRaw)
      ? (evidenceTypeRaw as EvidenceKind)
      : "note";

    return {
      entity_type: "evidence",
      question_ref: String(typed.question_ref ?? "").trim(),
      evidence_type: evidenceType,
      content: String(typed.content ?? "").trim(),
      source_question_ref:
        typed.source_question_ref == null
          ? null
          : String(typed.source_question_ref).trim()
    };
  }

  return null;
}

function normalizeBatch(raw: unknown): BatchPayload {
  const candidate = raw as Partial<BatchPayload>;

  const entities = Array.isArray(candidate.entities)
    ? candidate.entities
        .map((item) => normalizeEntity(item))
        .filter((item): item is BatchEntity => item !== null)
    : [];

  return {
    batch_summary: (candidate.batch_summary ?? "Batch").trim(),
    entities
  };
}

function resolveQuestionRef(
  ref: string,
  tempToReal: Map<string, string>,
  questionState: Map<string, PersistedQuestionState>
): string | null {
  if (!ref) {
    return null;
  }

  if (tempToReal.has(ref)) {
    const mapped = tempToReal.get(ref)!;
    return questionState.has(mapped) ? mapped : null;
  }

  const existingPrefix = "existing:";
  if (ref.startsWith(existingPrefix)) {
    const id = ref.slice(existingPrefix.length);
    return questionState.has(id) ? id : null;
  }

  return questionState.has(ref) ? ref : null;
}

function pickDifferentQuestionId(
  questionState: Map<string, PersistedQuestionState>,
  exceptId: string
): string | null {
  const candidates = Array.from(questionState.values()).filter(
    (item) => item.id !== exceptId
  );

  if (!candidates.length) {
    return null;
  }

  candidates.sort(
    (a, b) =>
      a.outgoingLinks + a.evidenceCount - (b.outgoingLinks + b.evidenceCount) ||
      b.createdAt - a.createdAt
  );

  return candidates[0]?.id ?? null;
}

function pushRecentActivity(
  recentActivity: ActivityEvent[],
  maxEvents: number,
  event: ActivityEvent
) {
  recentActivity.push(event);

  if (recentActivity.length > maxEvents) {
    recentActivity.splice(0, recentActivity.length - maxEvents);
  }
}

async function generateBatch(
  client: OpenAI,
  batchIndex: number,
  total: number,
  questionState: Map<string, PersistedQuestionState>,
  recentActivity: ActivityEvent[],
  totalAssessments: number,
  totalEvidence: number
): Promise<BatchPayload> {
  const allQuestions = Array.from(questionState.values());
  const summaryQuestions = pickSummaryQuestions(allQuestions, maxSummaryQuestions);
  const targets = buildBatchTargets(batchIndex, questionState.size);

  const context = {
    totals: {
      questions: questionState.size,
      assessments: totalAssessments,
      evidence: totalEvidence
    },
    target_profile: {
      new_questions: targets.newQuestions,
      assessments: targets.assessments,
      evidence: targets.evidence,
      question_links: targets.questionLinks
    },
    question_refs: summaryQuestions.map((item) => ({
      ref: `existing:${item.id}`,
      title: item.title,
      latest_probability: item.latestProbability,
      assessment_count: item.assessmentCount,
      evidence_count: item.evidenceCount,
      incoming_links: item.incomingLinks,
      outgoing_links: item.outgoingLinks
    })),
    recent_activity: recentActivity.slice(-maxRecentActivity).map((item) => ({
      kind: item.kind,
      question_ref: item.questionRef,
      detail: item.detail,
      created_at: item.createdAt
    }))
  };

  const prompt = buildPrompt(
    batchIndex,
    total,
    targets,
    JSON.stringify(context, null, 2)
  );

  return pRetry(
    async () => {
      const response = await client.responses.create({
        model,
        reasoning: {
          effort: "low"
        },
        input: [
          {
            role: "system",
            content: [{ type: "input_text", text: SYSTEM_PROMPT }]
          },
          {
            role: "user",
            content: [{ type: "input_text", text: prompt }]
          }
        ],
        text: {
          format: {
            type: "json_schema",
            name: "alethiometer_seed_batch",
            strict: true,
            schema: OUTPUT_SCHEMA
          }
        }
      } as never);

      return normalizeBatch(extractStructuredJson(response));
    },
    {
      retries: 3,
      factor: 2,
      minTimeout: 400,
      maxTimeout: 6000,
      randomize: true
    }
  );
}

async function main() {
  const apiKey = assertSeedConfig();

  console.log(`Resetting database at ${dbPath}`);
  resetDatabase(dbPath);

  const sqlite = new Database(dbPath);
  sqlite.exec("PRAGMA busy_timeout = 5000");
  sqlite.exec("PRAGMA foreign_keys = ON");

  const db = drizzle(sqlite, {
    schema: { questions, assessments, evidence }
  });

  const client = new OpenAI({ apiKey });
  const questionState = new Map<string, PersistedQuestionState>();
  const recentActivity: ActivityEvent[] = [];

  let insertedQuestions = 0;
  let insertedAssessments = 0;
  let insertedEvidence = 0;
  let timestampCursor = Date.now() - totalCalls * 95_000;

  const progress = new cliProgress.SingleBar(
    {
      format: "seeding |{bar}| {percentage}% | {value}/{total} batches"
    },
    cliProgress.Presets.shades_classic
  );

  progress.start(totalCalls, 0);

  for (let batchIndex = 0; batchIndex < totalCalls; batchIndex += 1) {
    const batch = await generateBatch(
      client,
      batchIndex,
      totalCalls,
      questionState,
      recentActivity,
      insertedAssessments,
      insertedEvidence
    );

    const tempToReal = new Map<string, string>();

    for (const entity of batch.entities) {
      if (entity.entity_type !== "question") {
        continue;
      }

      if (!entity.temp_id || !entity.title.trim() || tempToReal.has(entity.temp_id)) {
        continue;
      }

      const id = base64UuidV4();
      tempToReal.set(entity.temp_id, id);
      timestampCursor += 40_000;

      await db.insert(questions).values({
        id,
        title: entity.title.trim(),
        description: entity.description.trim(),
        createdAt: timestampCursor
      });

      questionState.set(id, {
        id,
        title: entity.title.trim(),
        description: entity.description.trim(),
        createdAt: timestampCursor,
        latestProbability: null,
        assessmentCount: 0,
        evidenceCount: 0,
        incomingLinks: 0,
        outgoingLinks: 0
      });

      insertedQuestions += 1;
      pushRecentActivity(recentActivity, maxRecentActivity * 3, {
        kind: "question",
        questionRef: `existing:${id}`,
        detail: entity.title.trim(),
        createdAt: timestampCursor
      });
    }

    if (questionState.size === 0) {
      const bootstrapId = base64UuidV4();
      timestampCursor += 40_000;

      await db.insert(questions).values({
        id: bootstrapId,
        title: "Will global manufacturing PMI recover above 52 by year-end?",
        description:
          "Tracks monthly global PMI releases and revisions to estimate year-end manufacturing momentum.",
        createdAt: timestampCursor
      });

      questionState.set(bootstrapId, {
        id: bootstrapId,
        title: "Will global manufacturing PMI recover above 52 by year-end?",
        description:
          "Tracks monthly global PMI releases and revisions to estimate year-end manufacturing momentum.",
        createdAt: timestampCursor,
        latestProbability: null,
        assessmentCount: 0,
        evidenceCount: 0,
        incomingLinks: 0,
        outgoingLinks: 0
      });

      insertedQuestions += 1;
      pushRecentActivity(recentActivity, maxRecentActivity * 3, {
        kind: "question",
        questionRef: `existing:${bootstrapId}`,
        detail: "Bootstrap manufacturing PMI question",
        createdAt: timestampCursor
      });
    }

    let questionLinksInBatch = 0;
    let evidenceEntityOrdinal = 0;

    for (const entity of batch.entities) {
      if (entity.entity_type === "question") {
        continue;
      }

      if (entity.entity_type === "assessment") {
        const questionId = resolveQuestionRef(
          entity.question_ref,
          tempToReal,
          questionState
        );

        if (!questionId) {
          continue;
        }

        const probability = clampProbability(entity.binary_probability);
        timestampCursor += 28_000;

        await db.insert(assessments).values({
          id: base64UuidV4(),
          questionId,
          author: entity.author.trim() || "Anonymous",
          probability,
          createdAt: timestampCursor
        });

        const state = questionState.get(questionId)!;
        state.assessmentCount += 1;
        state.latestProbability = probability;
        insertedAssessments += 1;

        pushRecentActivity(recentActivity, maxRecentActivity * 3, {
          kind: "assessment",
          questionRef: `existing:${questionId}`,
          detail: `${entity.author.trim() || "Anonymous"} set ${probability}%`,
          createdAt: timestampCursor
        });

        continue;
      }

      evidenceEntityOrdinal += 1;
      const questionId = resolveQuestionRef(
        entity.question_ref,
        tempToReal,
        questionState
      );

      if (!questionId || !entity.content.trim()) {
        continue;
      }

      const type: EvidenceKind = ["note", "url", "question"].includes(entity.evidence_type)
        ? entity.evidence_type
        : "note";

      let sourceQuestionId: string | null = null;

      if (type === "question") {
        sourceQuestionId = resolveQuestionRef(
          entity.source_question_ref ?? "",
          tempToReal,
          questionState
        );

        if (!sourceQuestionId || sourceQuestionId === questionId) {
          sourceQuestionId = pickDifferentQuestionId(questionState, questionId);
        }

        if (!sourceQuestionId || sourceQuestionId === questionId) {
          continue;
        }
      }

      timestampCursor += 28_000;

      await db.insert(evidence).values({
        id: base64UuidV4(),
        questionId,
        type,
        content:
          type === "url"
            ? normalizeUrl(entity.content, batchIndex, evidenceEntityOrdinal)
            : entity.content.trim(),
        sourceQuestionId,
        createdAt: timestampCursor
      });

      const targetState = questionState.get(questionId)!;
      targetState.evidenceCount += 1;

      if (type === "question" && sourceQuestionId) {
        const sourceState = questionState.get(sourceQuestionId);
        if (sourceState) {
          sourceState.outgoingLinks += 1;
        }

        targetState.incomingLinks += 1;
        questionLinksInBatch += 1;
      }

      insertedEvidence += 1;
      pushRecentActivity(recentActivity, maxRecentActivity * 3, {
        kind: "evidence",
        questionRef: `existing:${questionId}`,
        detail:
          type === "question"
            ? `linked from existing:${sourceQuestionId}`
            : `${type} evidence`,
        createdAt: timestampCursor
      });
    }

    if (questionState.size >= 3 && questionLinksInBatch === 0) {
      const sorted = Array.from(questionState.values()).sort(
        (a, b) =>
          a.incomingLinks + a.outgoingLinks - (b.incomingLinks + b.outgoingLinks) ||
          b.createdAt - a.createdAt
      );

      const target = sorted[0];
      const source = sorted.find((item) => item.id !== target.id) ?? null;

      if (source) {
        timestampCursor += 28_000;

        await db.insert(evidence).values({
          id: base64UuidV4(),
          questionId: target.id,
          type: "question",
          content:
            "Cross-linked to keep nearby hypotheses connected and avoid isolated question clusters.",
          sourceQuestionId: source.id,
          createdAt: timestampCursor
        });

        const targetState = questionState.get(target.id);
        const sourceState = questionState.get(source.id);
        if (targetState) {
          targetState.evidenceCount += 1;
          targetState.incomingLinks += 1;
        }
        if (sourceState) {
          sourceState.outgoingLinks += 1;
        }

        insertedEvidence += 1;
        pushRecentActivity(recentActivity, maxRecentActivity * 3, {
          kind: "evidence",
          questionRef: `existing:${target.id}`,
          detail: `fallback link from existing:${source.id}`,
          createdAt: timestampCursor
        });
      }
    }

    progress.increment();
  }

  progress.stop();
  sqlite.close();

  console.log(
    `Seed complete. Inserted ${insertedQuestions} questions, ${insertedAssessments} assessments, ${insertedEvidence} evidence items.`
  );
  console.log("Evidence kinds covered: note, url, question.");
}

if (import.meta.main) {
  main().catch((error) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  });
}

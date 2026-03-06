#!/usr/bin/env bun

import { Command } from "commander";

import {
  createAssessment,
  createEvidence,
  createQuestion,
  deleteAssessment,
  deleteEvidence,
  deleteQuestion,
  getAssessment,
  getEvidence,
  getQuestionDetail,
  getQuestionGraph,
  isCrudError,
  listAssessments,
  listEvidence,
  listQuestions,
  updateAssessment,
  updateEvidence,
  updateQuestion
} from "@/lib/crud/service";
import { ensureSchema } from "@/lib/db";
import type { EvidenceType } from "@/lib/types";

type OutputCommand = Command & {
  optsWithGlobals: () => { json?: boolean };
};

function printResult(command: Command, value: unknown) {
  const useJson = (command as OutputCommand).optsWithGlobals().json;

  if (useJson) {
    console.log(JSON.stringify(value, null, 2));
    return;
  }

  if (Array.isArray(value)) {
    if (!value.length) {
      console.log("No records.");
      return;
    }

    console.table(value);
    return;
  }

  console.log(value);
}

function parseOptionalProbability(value: string | undefined): number | undefined {
  if (value == null) {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function parseRequiredProbability(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function handleCliError(error: unknown): never {
  if (isCrudError(error)) {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  }

  if (error instanceof Error) {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  }

  console.error("Error: Unknown failure.");
  process.exit(1);
}

async function main() {
  await ensureSchema();

  const program = new Command();
  program
    .name("alethiometer")
    .description("Alethiometer CLI")
    .option("--json", "Output JSON instead of tables/text");

  const question = program.command("question").description("CRUD for questions");

  question.command("list").description("List questions").action(async (_opts, command) => {
    const rows = await listQuestions();
    printResult(command, rows);
  });

  question
    .command("graph")
    .description("Show question graph payload")
    .action(async (_opts, command) => {
      const graph = await getQuestionGraph();
      printResult(command, graph);
    });

  question
    .command("get")
    .description("Get question detail")
    .requiredOption("--id <id>", "Question ID")
    .action(async (opts: { id: string }, command) => {
      const row = await getQuestionDetail(opts.id);
      printResult(command, row);
    });

  question
    .command("create")
    .description("Create a question")
    .requiredOption("--title <title>", "Question title")
    .option("--description <description>", "Question description", "")
    .action(async (opts: { title: string; description: string }, command) => {
      const row = await createQuestion({
        title: opts.title,
        description: opts.description
      });
      printResult(command, row);
    });

  question
    .command("update")
    .description("Update a question")
    .requiredOption("--id <id>", "Question ID")
    .option("--title <title>", "Question title")
    .option("--description <description>", "Question description")
    .action(
      async (
        opts: { id: string; title?: string; description?: string },
        command
      ) => {
        const row = await updateQuestion(opts.id, {
          title: opts.title,
          description: opts.description
        });
        printResult(command, row);
      }
    );

  question
    .command("delete")
    .description("Delete a question")
    .requiredOption("--id <id>", "Question ID")
    .action(async (opts: { id: string }, command) => {
      const deleted = await deleteQuestion(opts.id);
      printResult(command, deleted);
    });

  const assessment = program
    .command("assessment")
    .description("CRUD for assessments");

  assessment
    .command("list")
    .description("List assessments")
    .option("--question-id <questionId>", "Filter by question ID")
    .action(async (opts: { questionId?: string }, command) => {
      const rows = await listAssessments(opts.questionId);
      printResult(command, rows);
    });

  assessment
    .command("get")
    .description("Get an assessment")
    .requiredOption("--id <id>", "Assessment ID")
    .action(async (opts: { id: string }, command) => {
      const row = await getAssessment(opts.id);
      printResult(command, row);
    });

  assessment
    .command("create")
    .description("Create an assessment")
    .requiredOption("--question-id <questionId>", "Target question ID")
    .requiredOption("--probability <probability>", "Binary probability 0-100")
    .option("--author <author>", "Assessment author")
    .action(
      async (
        opts: { questionId: string; probability: string; author?: string },
        command
      ) => {
        const row = await createAssessment(opts.questionId, {
          author: opts.author,
          probability: parseRequiredProbability(opts.probability)
        });
        printResult(command, row);
      }
    );

  assessment
    .command("update")
    .description("Update an assessment")
    .requiredOption("--id <id>", "Assessment ID")
    .option("--probability <probability>", "Binary probability 0-100")
    .option("--author <author>", "Assessment author")
    .action(
      async (
        opts: { id: string; probability?: string; author?: string },
        command
      ) => {
        const row = await updateAssessment(opts.id, {
          author: opts.author,
          probability: parseOptionalProbability(opts.probability)
        });
        printResult(command, row);
      }
    );

  assessment
    .command("delete")
    .description("Delete an assessment")
    .requiredOption("--id <id>", "Assessment ID")
    .action(async (opts: { id: string }, command) => {
      const deleted = await deleteAssessment(opts.id);
      printResult(command, deleted);
    });

  const evidenceCommand = program.command("evidence").description("CRUD for evidence");

  evidenceCommand
    .command("list")
    .description("List evidence")
    .option("--question-id <questionId>", "Filter by question ID")
    .action(async (opts: { questionId?: string }, command) => {
      const rows = await listEvidence(opts.questionId);
      printResult(command, rows);
    });

  evidenceCommand
    .command("get")
    .description("Get an evidence record")
    .requiredOption("--id <id>", "Evidence ID")
    .action(async (opts: { id: string }, command) => {
      const row = await getEvidence(opts.id);
      printResult(command, row);
    });

  evidenceCommand
    .command("create")
    .description("Create evidence")
    .requiredOption("--question-id <questionId>", "Target question ID")
    .requiredOption("--type <type>", "Evidence type: note | url | question")
    .requiredOption("--content <content>", "Evidence content")
    .option("--source-question-id <sourceQuestionId>", "Source question ID for question evidence")
    .action(
      async (
        opts: {
          questionId: string;
          type: EvidenceType;
          content: string;
          sourceQuestionId?: string;
        },
        command
      ) => {
        const row = await createEvidence(opts.questionId, {
          type: opts.type,
          content: opts.content,
          sourceQuestionId: opts.sourceQuestionId ?? null
        });
        printResult(command, row);
      }
    );

  evidenceCommand
    .command("update")
    .description("Update evidence")
    .requiredOption("--id <id>", "Evidence ID")
    .option("--type <type>", "Evidence type: note | url | question")
    .option("--content <content>", "Evidence content")
    .option("--source-question-id <sourceQuestionId>", "Source question ID for question evidence")
    .action(
      async (
        opts: {
          id: string;
          type?: EvidenceType;
          content?: string;
          sourceQuestionId?: string;
        },
        command
      ) => {
        const row = await updateEvidence(opts.id, {
          type: opts.type,
          content: opts.content,
          sourceQuestionId: opts.sourceQuestionId
        });
        printResult(command, row);
      }
    );

  evidenceCommand
    .command("delete")
    .description("Delete evidence")
    .requiredOption("--id <id>", "Evidence ID")
    .action(async (opts: { id: string }, command) => {
      const deleted = await deleteEvidence(opts.id);
      printResult(command, deleted);
    });

  await program.parseAsync(process.argv);
}

main().catch((error) => handleCliError(error));

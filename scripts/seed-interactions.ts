import path from "node:path";

import cliProgress from "cli-progress";
import OpenAI from "openai";
import pRetry from "p-retry";

type LocalShellCall = {
  type: "local_shell_call";
  status?: string;
  action?: {
    type?: string;
    command?: string[];
  };
};

type CommandOutcome = {
  command: string;
  exitCode: number;
  stdout: string;
  stderr: string;
};

type SeedCliOptions = {
  targetCommands: number;
  maxRounds: number;
  preferredModels: string[];
};

type CommandMix = {
  questionsCreated: number;
  assessmentsCreated: number;
  evidenceCreated: number;
  questionLinkEvidenceCreated: number;
};

const dbPath = path.join(process.cwd(), "data", "alethiometer.sqlite");
const DEFAULT_TARGET_COMMANDS = 24;
const DEFAULT_PREFERRED_MODELS = ["gpt-5.2-codex", "gpt-5.1-codex"];

const SYSTEM_PROMPT = `You are generating realistic Alethiometer interactions by issuing local shell tool calls.
Operate ONLY via the Alethiometer CLI. Do not call any non-CLI commands.

Project context:
- Alethiometer models beliefs about questions.
- Users create questions, then add assessments and evidence.
- Evidence can link questions to each other.

CLI usage requirements:
- Allowed command family:
  - bun run cli --help
  - bun run cli -- question ...
  - bun run cli -- assessment ...
  - bun run cli -- evidence ...
- Use only these CLI commands. No git/curl/rm/cat/ls/grep/sed/python/node commands.
- Use shell form "/bin/sh -lc <command>" and keep each shell command focused on CLI usage.
- Do not invent flags. Use only documented options:
  - question create: --title, optional --description, optional --json
  - question list|get|graph|update|delete with documented flags only
  - assessment create: --question-id, --probability, optional --author, optional --json
  - evidence create: --question-id, --type, --content, optional --source-question-id, optional --json
- Prefer --json for commands that return IDs.
- For assessment probabilities, always use integer percentages (0 to 100), e.g. 62 not 0.62.

Data realism requirements:
- Create heterogeneous, interleaved activity (questions, assessments, evidence).
- Revisit existing questions to add follow-up assessments.
- Create question-link evidence to connect related questions.
- Include a mix of note/url/question evidence.
- Keep content concise, realistic, and professional.
- Begin by inspecting existing data ("bun run cli -- question graph --json") and then enrich existing questions before creating many new ones.
- Avoid long runs of question creation. If the dataset already has many questions, favor assessments/evidence.
- Maintain thematic diversity: span at least 2 distinct clusters (for example policy, macro, technology, geopolitics) within the first 12 successful commands.
- Avoid duplicate or near-duplicate question titles; if a similar question exists, update it with assessments/evidence instead of creating a duplicate.
- Pacing constraints:
  - In every first 6 successful commands, include at least 1 assessment and at least 1 evidence command.
  - Within each 12 successful commands, include at least 1 question-link evidence command.
- Respect entity constraints:
  - --question-id for assessment/evidence must reference an existing question ID.
  - --source-question-id must reference an existing question ID different from --question-id.
  - Use --json whenever you need IDs for follow-up commands.
- Use --help when needed to discover command syntax.
`;

function usageText() {
  return [
    "Usage: bun run scripts/seed-interactions.ts [options]",
    "",
    "Options:",
    "  -c, --commands <n>       Successful commands target (default: 24, min: 6)",
    "  -r, --max-rounds <n>     Max model rounds (default: max(commands*2, 60))",
    "  -m, --model <name>       Single preferred model (overrides --models)",
    "      --models <list>      Comma-separated model fallback list",
    "  -h, --help               Show help",
    "",
    "Examples:",
    "  bun run scripts/seed-interactions.ts --commands 80 --max-rounds 200",
    "  bun run scripts/seed-interactions.ts --models gpt-5.2-codex,gpt-5.1-codex"
  ].join("\n");
}

function parsePositiveInt(value: string, flag: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${flag} must be a positive integer.`);
  }

  return parsed;
}

function parseModelList(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function readFlagValue(args: string[], index: number, flag: string): string {
  const value = args[index + 1];
  if (!value || value.startsWith("-")) {
    throw new Error(`${flag} requires a value.`);
  }
  return value;
}

function parseCliOptions(argv = process.argv.slice(2)): SeedCliOptions {
  let targetCommands = DEFAULT_TARGET_COMMANDS;
  let maxRoundsOverride: number | null = null;
  let preferredModels = [...DEFAULT_PREFERRED_MODELS];

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === "--help" || arg === "-h") {
      console.log(usageText());
      process.exit(0);
    }

    if (arg === "--commands" || arg === "-c") {
      const value = readFlagValue(argv, index, arg);
      targetCommands = parsePositiveInt(value, arg);
      index += 1;
      continue;
    }
    if (arg.startsWith("--commands=")) {
      targetCommands = parsePositiveInt(arg.slice("--commands=".length), "--commands");
      continue;
    }

    if (arg === "--max-rounds" || arg === "-r") {
      const value = readFlagValue(argv, index, arg);
      maxRoundsOverride = parsePositiveInt(value, arg);
      index += 1;
      continue;
    }
    if (arg.startsWith("--max-rounds=")) {
      maxRoundsOverride = parsePositiveInt(arg.slice("--max-rounds=".length), "--max-rounds");
      continue;
    }

    if (arg === "--model" || arg === "-m") {
      const value = readFlagValue(argv, index, arg);
      preferredModels = [value.trim()].filter(Boolean);
      index += 1;
      continue;
    }
    if (arg.startsWith("--model=")) {
      preferredModels = [arg.slice("--model=".length).trim()].filter(Boolean);
      continue;
    }

    if (arg === "--models") {
      const value = readFlagValue(argv, index, arg);
      preferredModels = parseModelList(value);
      index += 1;
      continue;
    }
    if (arg.startsWith("--models=")) {
      preferredModels = parseModelList(arg.slice("--models=".length));
      continue;
    }

    throw new Error(`Unknown option: ${arg}\n\n${usageText()}`);
  }

  const maxRounds = maxRoundsOverride ?? Math.max(targetCommands * 2, 60);

  return {
    targetCommands,
    maxRounds,
    preferredModels
  };
}

function assertSeedConfig(options: SeedCliOptions) {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "OPENAI_API_KEY is required and must be non-empty to run scripts/seed-interactions.ts"
    );
  }

  if (!Number.isFinite(options.targetCommands) || options.targetCommands < 6) {
    throw new Error("--commands must be at least 6.");
  }

  if (!Number.isFinite(options.maxRounds) || options.maxRounds < 1) {
    throw new Error("--max-rounds must be at least 1.");
  }

  if (!options.preferredModels.length) {
    throw new Error("At least one model must be provided via --model or --models.");
  }

  return apiKey;
}

function shouldFallbackModel(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const code = "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
  const message =
    "message" in error ? String((error as { message?: unknown }).message ?? "") : "";

  if (code === "model_not_found") {
    return true;
  }

  return (
    message.includes("does not exist") ||
    message.includes("not supported") ||
    message.includes("model")
  );
}

async function createResponseWithFallback(
  client: OpenAI,
  inputText: string,
  preferredModels: string[]
) {
  let lastError: unknown = null;

  for (const model of preferredModels) {
    try {
      const response = await pRetry(
        async () =>
          client.responses.create({
            model,
            reasoning: {
              effort: "low"
            },
            tools: [{ type: "local_shell" }],
            tool_choice: "required",
            input: [
              {
                role: "system",
                content: [{ type: "input_text", text: SYSTEM_PROMPT }]
              },
              {
                role: "user",
                content: [{ type: "input_text", text: inputText }]
              }
            ]
          } as never),
        {
          retries: 3,
          factor: 2,
          minTimeout: 300,
          maxTimeout: 5000,
          randomize: true
        }
      );

      return { response, model };
    } catch (error) {
      lastError = error;
      if (!shouldFallbackModel(error) || model === preferredModels[preferredModels.length - 1]) {
        throw error;
      }
    }
  }

  throw lastError;
}

function extractLocalShellCalls(response: unknown): LocalShellCall[] {
  const output = (response as { output?: unknown[] }).output ?? [];

  return output
    .filter((item): item is LocalShellCall => {
      if (!item || typeof item !== "object") {
        return false;
      }
      return (item as { type?: unknown }).type === "local_shell_call";
    })
    .filter((item) => Array.isArray(item.action?.command) && item.action?.command.length);
}

function commandToShellString(command: string[]): string {
  if (command[0] === "/bin/sh" && command[1] === "-lc" && command[2]) {
    return command[2];
  }

  return command.map((token) => (/\s/.test(token) ? JSON.stringify(token) : token)).join(" ");
}

function validateCliOnlyCommand(command: string[]) {
  const shellText = commandToShellString(command);
  const segments = shellText
    .split(/&&|\|\||;|\n/)
    .map((segment) => segment.trim())
    .filter(Boolean);

  const allowedPrefixes = [
    "bun run cli",
    "bun run cli --",
    "bun run cli/alethiometer.ts",
    "bun run cli/alethiometer.ts --"
  ];

  const isAllowedSegment = (segment: string) =>
    allowedPrefixes.some((prefix) => segment.startsWith(prefix));

  const forbiddenToken = /\b(git|curl|rm|ls|cat|grep|sed|python|node|bash|zsh|npm|npx)\b/;
  const usesPipeline = /\|/.test(shellText) && !/\|\|/.test(shellText);

  if (!segments.length || !segments.every(isAllowedSegment)) {
    throw new Error(
      `Model produced a non-CLI command. Refusing to execute: ${shellText}`
    );
  }

  if (usesPipeline) {
    throw new Error(
      `Model produced a piped command. Refusing to execute: ${shellText}`
    );
  }

  if (forbiddenToken.test(shellText)) {
    throw new Error(
      `Model produced a command containing forbidden non-CLI tokens: ${shellText}`
    );
  }
}

function runLocalCommand(command: string[]): CommandOutcome {
  const shellText = commandToShellString(command);

  console.log(`\n\x1b[36m$ ${shellText}\x1b[0m`);

  const subprocess = Bun.spawnSync(command, {
    cwd: process.cwd(),
    env: process.env,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe"
  });

  const stdout = new TextDecoder().decode(subprocess.stdout).trimEnd();
  const stderr = new TextDecoder().decode(subprocess.stderr).trimEnd();

  if (stdout) {
    console.log(stdout);
  }
  if (stderr) {
    console.error(stderr);
  }

  if (subprocess.exitCode !== 0) {
    console.error(`Command exited with code ${subprocess.exitCode}.`);
  }

  return {
    command: shellText,
    exitCode: subprocess.exitCode,
    stdout,
    stderr
  };
}

function commandKind(command: string): "question" | "assessment" | "evidence" | "unknown" {
  if (/\bquestion\s+create\b/.test(command)) {
    return "question";
  }
  if (/\bassessment\s+create\b/.test(command)) {
    return "assessment";
  }
  if (/\bevidence\s+create\b/.test(command)) {
    return "evidence";
  }
  return "unknown";
}

function commandIntent(command: string): "write" | "read" | "unknown" {
  if (/\b(question|assessment|evidence)\s+(create|update|delete)\b/.test(command)) {
    return "write";
  }
  if (/\b(question|assessment|evidence)\s+(list|get|graph)\b/.test(command)) {
    return "read";
  }
  if (/\b--help\b/.test(command)) {
    return "read";
  }

  return "unknown";
}

function isQuestionLinkEvidenceCommand(command: string): boolean {
  if (!/\bevidence\s+create\b/.test(command)) {
    return false;
  }

  return /--type\s+(\"?question\"?|\"?question_link\"?)/.test(command);
}

function summarizeMixFromOutcomes(outcomes: CommandOutcome[]): CommandMix {
  const summary: CommandMix = {
    questionsCreated: 0,
    assessmentsCreated: 0,
    evidenceCreated: 0,
    questionLinkEvidenceCreated: 0
  };

  for (const outcome of outcomes) {
    if (outcome.exitCode !== 0) {
      continue;
    }
    const kind = commandKind(outcome.command);
    if (kind === "question") {
      summary.questionsCreated += 1;
    } else if (kind === "assessment") {
      summary.assessmentsCreated += 1;
    } else if (kind === "evidence") {
      summary.evidenceCreated += 1;
      if (isQuestionLinkEvidenceCommand(outcome.command)) {
        summary.questionLinkEvidenceCreated += 1;
      }
    }
  }

  return summary;
}

function mixTargets(totalSuccessfulCommands: number) {
  return {
    minAssessments: Math.max(2, Math.ceil(totalSuccessfulCommands * 0.3)),
    minEvidence: Math.max(2, Math.ceil(totalSuccessfulCommands * 0.3)),
    minQuestionLinks: Math.max(1, Math.ceil(totalSuccessfulCommands * 0.15)),
    maxQuestions: Math.max(2, Math.floor(totalSuccessfulCommands * 0.4))
  };
}

function shouldRejectForMix(
  command: string,
  mix: CommandMix,
  targetSuccessfulCommands: number
): string | null {
  const targets = mixTargets(targetSuccessfulCommands);
  const kind = commandKind(command);

  if (
    kind === "question" &&
    mix.questionsCreated >= targets.maxQuestions &&
    (mix.assessmentsCreated < targets.minAssessments || mix.evidenceCreated < targets.minEvidence)
  ) {
    return `Question-create quota reached (${mix.questionsCreated}/${targets.maxQuestions}) before meeting assessment/evidence minimums.`;
  }

  return null;
}

function buildRoundPromptWithHistory(
  round: number,
  commandsRemaining: number,
  recentOutcomes: CommandOutcome[],
  successfulOutcomes: CommandOutcome[],
  targetSuccessfulCommands: number
): string {
  const historyText = recentOutcomes.length
    ? recentOutcomes
        .map((item, index) => {
          const stdout = item.stdout ? item.stdout.slice(0, 520) : "";
          const stderr = item.stderr ? item.stderr.slice(0, 280) : "";
          return [
            `${index + 1}. ${item.command}`,
            `   exit: ${item.exitCode}`,
            stdout ? `   stdout: ${stdout}` : "",
            stderr ? `   stderr: ${stderr}` : ""
          ]
            .filter(Boolean)
            .join("\n");
        })
        .join("\n")
    : "No commands have been executed yet.";

  const summary = summarizeMixFromOutcomes(successfulOutcomes);
  const targets = mixTargets(targetSuccessfulCommands);

  return [
    `Generate realistic CLI interactions for Alethiometer seed activity.`,
    `Round: ${round + 1}. Commands remaining to execute locally: ${commandsRemaining}.`,
    "",
    "Use only CLI commands via local shell tool calls.",
    "Prefer 3-6 local_shell calls in this round to reduce API round trips.",
    "Prioritize organic behavior:",
    "1. Create questions across related themes.",
    "2. Add assessments to existing questions (not only new ones).",
    "3. Add evidence including question links to build graph edges.",
    "4. Mix note/url/question evidence types.",
    "5. Keep text concise and realistic.",
    "6. Avoid over-creating new questions before enriching existing ones.",
    "",
    "Current successful mix for this run:",
    `- questions_created=${summary.questionsCreated} (max target ${targets.maxQuestions})`,
    `- assessments_created=${summary.assessmentsCreated} (min target ${targets.minAssessments})`,
    `- evidence_created=${summary.evidenceCreated} (min target ${targets.minEvidence})`,
    `- question_link_evidence_created=${summary.questionLinkEvidenceCreated} (min target ${targets.minQuestionLinks})`,
    "Use this to choose what to do next.",
    "",
    "Recently executed commands (avoid repeating these exactly):",
    historyText
  ].join("\n");
}

async function main() {
  const options = parseCliOptions();
  const apiKey = assertSeedConfig(options);
  const client = new OpenAI({ apiKey });

  console.log(`Using existing database at ${dbPath}`);

  let successfulCommands = 0;
  let attemptedCommands = 0;
  let rejectedCommands = 0;
  let round = 0;
  let readOnlyCommandsExecuted = 0;
  let lastCommand = "";
  let lastCommandStreak = 0;
  const recentOutcomes: CommandOutcome[] = [];
  const successfulOutcomes: CommandOutcome[] = [];

  const progress = new cliProgress.SingleBar(
    {
      format: "seed interactions |{bar}| {percentage}% | {value}/{total} successful commands"
    },
    cliProgress.Presets.shades_classic
  );
  progress.start(options.targetCommands, 0);

  try {
    while (successfulCommands < options.targetCommands && round < options.maxRounds) {
      const commandsRemaining = options.targetCommands - successfulCommands;
      const { response, model } = await createResponseWithFallback(
        client,
        buildRoundPromptWithHistory(
          round,
          commandsRemaining,
          recentOutcomes.slice(-8),
          successfulOutcomes,
          options.targetCommands
        ),
        options.preferredModels
      );

      const calls = extractLocalShellCalls(response);
      if (!calls.length) {
        round += 1;
        continue;
      }

      console.log(`\nUsing model: ${model}`);

      for (const call of calls) {
        const command = call.action?.command ?? [];
        const shellText = commandToShellString(command);

        try {
          validateCliOnlyCommand(command);

          if (shellText === lastCommand) {
            lastCommandStreak += 1;
          } else {
            lastCommand = shellText;
            lastCommandStreak = 1;
          }

          if (lastCommandStreak >= 4) {
            rejectedCommands += 1;
            const rejection: CommandOutcome = {
              command: shellText,
              exitCode: 1,
              stdout: "",
              stderr: "Rejected command: repeated identical command 4+ times in a row."
            };
            recentOutcomes.push(rejection);
            if (recentOutcomes.length > 20) {
              recentOutcomes.splice(0, recentOutcomes.length - 20);
            }
            console.error("Skipped command: repeated identical command too many times.");
            continue;
          }

          const intent = commandIntent(shellText);
          if (intent === "read") {
            if (readOnlyCommandsExecuted >= 2) {
              rejectedCommands += 1;
              const rejection: CommandOutcome = {
                command: shellText,
                exitCode: 1,
                stdout: "",
                stderr:
                  "Rejected read-only command: already used read-only allowance. Use create/update/delete."
              };
              recentOutcomes.push(rejection);
              if (recentOutcomes.length > 20) {
                recentOutcomes.splice(0, recentOutcomes.length - 20);
              }
              console.error("Skipped read-only command: write activity required.");
              continue;
            }

            const readOutcome = runLocalCommand(command);
            attemptedCommands += 1;
            readOnlyCommandsExecuted += 1;
            recentOutcomes.push(readOutcome);
            if (recentOutcomes.length > 20) {
              recentOutcomes.splice(0, recentOutcomes.length - 20);
            }
            continue;
          }
          if (intent === "unknown") {
            rejectedCommands += 1;
            const rejection: CommandOutcome = {
              command: shellText,
              exitCode: 1,
              stdout: "",
              stderr:
                "Rejected command: unrecognized CLI intent. Use question/assessment/evidence create|update|delete."
            };
            recentOutcomes.push(rejection);
            if (recentOutcomes.length > 20) {
              recentOutcomes.splice(0, recentOutcomes.length - 20);
            }
            console.error("Skipped command: unrecognized intent.");
            continue;
          }

          const quotaReason = shouldRejectForMix(
            shellText,
            summarizeMixFromOutcomes(successfulOutcomes),
            options.targetCommands
          );
          if (quotaReason) {
            rejectedCommands += 1;
            const rejection: CommandOutcome = {
              command: shellText,
              exitCode: 1,
              stdout: "",
              stderr: `Rejected for mix balance: ${quotaReason}`
            };
            recentOutcomes.push(rejection);
            if (recentOutcomes.length > 20) {
              recentOutcomes.splice(0, recentOutcomes.length - 20);
            }
            console.error(`Skipped command: ${quotaReason}`);
            continue;
          }

          const outcome = runLocalCommand(command);
          attemptedCommands += 1;
          recentOutcomes.push(outcome);
          if (recentOutcomes.length > 20) {
            recentOutcomes.splice(0, recentOutcomes.length - 20);
          }

          if (outcome.exitCode === 0) {
            successfulCommands += 1;
            successfulOutcomes.push(outcome);
            progress.update(Math.min(successfulCommands, options.targetCommands));
          }
        } catch (error) {
          rejectedCommands += 1;
          const message = error instanceof Error ? error.message : String(error);
          const rejection: CommandOutcome = {
            command: shellText,
            exitCode: 1,
            stdout: "",
            stderr: `Rejected command: ${message}`
          };
          recentOutcomes.push(rejection);
          if (recentOutcomes.length > 20) {
            recentOutcomes.splice(0, recentOutcomes.length - 20);
          }
          console.error(`Skipped invalid command: ${message}`);
          continue;
        }

        if (successfulCommands >= options.targetCommands) {
          break;
        }
      }

      round += 1;
    }
  } finally {
    progress.stop();
  }

  if (successfulCommands < options.targetCommands) {
    throw new Error(
      `Stopped after ${successfulCommands} successful commands (${attemptedCommands} attempted, ${rejectedCommands} rejected, target ${options.targetCommands}). Increase --max-rounds or adjust prompts.`
    );
  }

  console.log(
    `Seed interactions complete. Successful commands: ${successfulCommands}. Attempted: ${attemptedCommands}. Rejected: ${rejectedCommands}.`
  );
}

if (import.meta.main) {
  main().catch((error) => {
    console.error("Seed interactions failed:", error);
    process.exitCode = 1;
  });
}

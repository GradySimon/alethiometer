# Alethiometer

A graph-first belief modeling tool based on the product spec in the Obsidian note.

## Stack

- Bun + TypeScript
- Next.js (App Router)
- Tailwind CSS
- Radix UI primitives
- SQLite (`bun:sqlite`) + Drizzle ORM (`drizzle-orm/bun-sqlite`)
- Zustand (persisted UI state)
- React Flow + Dagre layout
- Base64 UUID v4 IDs
- Commander-based CLI (`cli/alethiometer.ts`)

## Run

```bash
bun install
bun run dev
```

Open http://localhost:3000.

## Playwright Interactive Mode

The reliable interactive setup is to run Playwright CLI with `npx` (Node runtime), not `bunx`.

### One-time setup

```bash
brew install node
```

### Start app

```bash
bun run dev
```

### Interactive loop

Use short session names (`-s=h2`, `-s=local`) to avoid macOS Unix socket path length issues.

```bash
./scripts/pwcli -s=local open http://localhost:3000 --headed
./scripts/pwcli -s=local snapshot
./scripts/pwcli -s=local click e12
./scripts/pwcli -s=local snapshot --filename output/playwright/local-after-click.md
./scripts/pwcli -s=local screenshot --filename output/playwright/local.png
./scripts/pwcli -s=local close
```

If you use a long session name on macOS, you may see:

```text
listen EINVAL: invalid argument .../<session>.sock
```

## Data

Database file: `data/alethiometer.sqlite`

Tables are auto-created on startup for local development.

## Scripts

- `bun run db:reset` deletes and recreates the SQLite DB.
- `bun run cli -- --help` shows CLI usage.
- `bun run db:seed` runs `scripts/seed-interactions.ts`.
- `seed-interactions` uses Responses API local shell calls to generate realistic CLI interactions, prints each command, and executes it locally.
- `seed-interactions` does not reset the DB automatically; run `bun run db:reset` first when you want a clean slate.
- Seed sizing is controlled by flags: `--commands` and `--max-rounds` (for example: `bun run db:seed -- --commands 80 --max-rounds 200`).
- Model preference defaults to `gpt-5.2-codex`, then `gpt-5.1-codex` (override via `--model` or `--models`).

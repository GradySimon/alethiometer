"use client";

import { ThemeToggle } from "@/components/theme-toggle";

interface TopBarProps {
  onCreateQuestion: () => void;
}

export function TopBar({ onCreateQuestion }: TopBarProps) {
  return (
    <header className="relative z-10 flex items-center justify-between border-b border-border/80 bg-panel/80 px-4 py-3 backdrop-blur md:px-6">
      <div>
        <h1 className="font-serif text-xl text-ink md:text-2xl">Alethiometer</h1>
        <p className="text-xs uppercase tracking-[0.12em] text-muted">Belief cartography</p>
      </div>
      <div className="flex items-center gap-3">
        <ThemeToggle />
        <button
          type="button"
          onClick={onCreateQuestion}
          className="inline-flex items-center gap-2 rounded-full border border-border bg-canvas px-3 py-2 text-sm text-ink transition hover:border-accent hover:text-accent"
        >
          <span className="text-lg leading-none">+</span>
          <span>New question</span>
        </button>
      </div>
    </header>
  );
}

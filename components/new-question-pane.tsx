"use client";

import { useState } from "react";

interface NewQuestionPaneProps {
  onClose: () => void;
  onCreated: (created: { id: string; title: string }) => void;
}

export function NewQuestionPane({ onClose, onCreated }: NewQuestionPaneProps) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!title.trim()) {
      setError("A question title is required.");
      return;
    }

    setIsSaving(true);

    try {
      const response = await fetch("/api/questions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          title,
          description
        })
      });

      const payload = (await response.json()) as { question?: { id: string; title: string }; error?: string };

      if (!response.ok || !payload.question) {
        throw new Error(payload.error || "Failed to create question.");
      }

      onCreated({ id: payload.question.id, title: payload.question.title });
      setTitle("");
      setDescription("");
    } catch (submitError) {
      const message = submitError instanceof Error ? submitError.message : "Failed to create question.";
      setError(message);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <aside className="h-full overflow-y-auto border-l border-border bg-panel/96 px-4 py-5 animate-fade-up md:px-6">
      <div className="mx-auto max-w-2xl">
        <div className="mb-5 flex items-start justify-between">
          <div>
            <h2 className="font-serif text-2xl text-ink">New question</h2>
            <p className="mt-1 text-sm text-muted">Define the proposition you want to reason about.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-border bg-canvas px-3 py-1 text-sm text-ink transition hover:border-accent hover:text-accent"
          >
            Close
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-[0.12em] text-muted">Title</span>
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Will inflation cool below 3% this year?"
              className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm text-ink outline-none ring-accent transition focus:ring-2"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-[0.12em] text-muted">Description</span>
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={8}
              placeholder="Frame the random variable, relevant timeframe, and context."
              className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm text-ink outline-none ring-accent transition focus:ring-2"
            />
          </label>

          {error ? <p className="text-sm text-red-600 dark:text-red-400">{error}</p> : null}

          <button
            type="submit"
            disabled={isSaving}
            className="rounded-full border border-accent bg-accent px-4 py-2 text-sm font-medium text-canvas transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSaving ? "Creating..." : "Create question"}
          </button>
        </form>
      </div>
    </aside>
  );
}

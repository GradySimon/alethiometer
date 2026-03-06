"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";

import { AssessmentLogModal } from "@/components/assessment-log-modal";
import { formatProbability, formatTimestamp } from "@/lib/format";
import { useUiStore } from "@/lib/store/ui-store";
import type { Assessment, EvidenceType, QuestionDetail, QuestionSummary } from "@/lib/types";

interface QuestionDetailPaneProps {
  questionId: string;
  allQuestions: QuestionSummary[];
  onClose: () => void;
  onDataChanged: () => Promise<void>;
}

function formatEvidenceType(type: EvidenceType): string {
  if (type === "question" || type === "question_link") {
    return "question";
  }

  return type;
}

export function QuestionDetailPane({ questionId, allQuestions, onClose, onDataChanged }: QuestionDetailPaneProps) {
  const preferredAuthor = useUiStore((state) => state.preferredAuthor);
  const setPreferredAuthor = useUiStore((state) => state.setPreferredAuthor);

  const [detail, setDetail] = useState<QuestionDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [isAssessmentFormOpen, setIsAssessmentFormOpen] = useState(false);
  const [author, setAuthor] = useState(preferredAuthor || "Anonymous");
  const [probability, setProbability] = useState(50);

  const [evidenceType, setEvidenceType] = useState<EvidenceType>("note");
  const [evidenceContent, setEvidenceContent] = useState("");
  const [linkedQuestionId, setLinkedQuestionId] = useState<string>("");

  const [activeAssessment, setActiveAssessment] = useState<Assessment | null>(null);
  const [isAssessmentModalOpen, setIsAssessmentModalOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const candidateLinkedQuestions = useMemo(
    () => allQuestions.filter((question) => question.id !== questionId),
    [allQuestions, questionId]
  );

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    try {
      const response = await fetch(`/api/questions/${questionId}`);
      const payload = (await response.json()) as QuestionDetail | { error: string };

      if (!response.ok) {
        throw new Error("error" in payload ? payload.error : "Failed to load question.");
      }

      const parsed = payload as QuestionDetail;
      setDetail(parsed);

      if (parsed.latestAssessment) {
        setProbability(parsed.latestAssessment.probability);
      }
    } catch (loadError) {
      const message = loadError instanceof Error ? loadError.message : "Failed to load question.";
      setError(message);
    } finally {
      setIsLoading(false);
    }
  }, [questionId]);

  useEffect(() => {
    setAuthor(preferredAuthor || "Anonymous");
  }, [preferredAuthor]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submitAssessment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedAuthor = author.trim() || "Anonymous";
    setPreferredAuthor(trimmedAuthor);

    const response = await fetch(`/api/questions/${questionId}/assessments`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        author: trimmedAuthor,
        probability
      })
    });

    if (!response.ok) {
      const payload = (await response.json()) as { error?: string };
      setError(payload.error ?? "Failed to create assessment.");
      return;
    }

    setIsAssessmentFormOpen(false);
    await Promise.all([load(), onDataChanged()]);
  }

  async function submitEvidence(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!evidenceContent.trim()) {
      setError("Evidence text is required.");
      return;
    }

    const response = await fetch(`/api/questions/${questionId}/evidence`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        type: evidenceType,
        content: evidenceContent,
        sourceQuestionId: evidenceType === "question" ? linkedQuestionId : null
      })
    });

    if (!response.ok) {
      const payload = (await response.json()) as { error?: string };
      setError(payload.error ?? "Failed to add evidence.");
      return;
    }

    setEvidenceContent("");
    setLinkedQuestionId("");

    await Promise.all([load(), onDataChanged()]);
  }

  async function deleteCurrentQuestion() {
    setIsDeleting(true);
    setError(null);

    try {
      const response = await fetch(`/api/questions/${questionId}`, {
        method: "DELETE"
      });

      if (!response.ok) {
        const payload = (await response.json()) as { error?: string };
        throw new Error(payload.error ?? "Failed to delete question.");
      }

      setIsDeleteDialogOpen(false);
      await onDataChanged();
      onClose();
    } catch (deleteError) {
      const message = deleteError instanceof Error ? deleteError.message : "Failed to delete question.";
      setError(message);
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <aside className="h-full overflow-y-auto border-l border-border bg-panel/96 px-4 py-5 animate-fade-up md:px-6">
      {isLoading ? (
        <div className="mx-auto max-w-5xl animate-pulse text-sm text-muted">Loading question...</div>
      ) : error ? (
        <div className="mx-auto max-w-5xl space-y-3">
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-full border border-border bg-canvas px-3 py-1 text-sm"
          >
            Retry
          </button>
        </div>
      ) : detail ? (
        <div className="mx-auto max-w-5xl space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-serif text-3xl text-ink">{detail.title}</h2>
              <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">
                {detail.description || "No description yet."}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsDeleteDialogOpen(true)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border bg-canvas text-muted transition hover:border-red-400 hover:text-red-500"
                aria-label="Delete question"
                title="Delete question"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden>
                  <path d="M9 3.5h6l1 1.5h4v2h-1v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7H4V5h4l1-1.5Zm8 3.5H7v12h10V7Zm-7 2h2v8h-2V9Zm4 0h2v8h-2V9Z" />
                </svg>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-full border border-border bg-canvas px-3 py-1 text-sm text-ink transition hover:border-accent hover:text-accent"
              >
                Close
              </button>
            </div>
          </div>

          <section className="rounded-2xl border border-border bg-canvas p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-[0.13em] text-muted">Latest assessment</p>
                <p className="font-serif text-4xl text-ink">
                  {detail.latestAssessment ? formatProbability(detail.latestAssessment.probability) : "Unassessed"}
                </p>
                {detail.latestAssessment ? (
                  <p className="text-sm text-muted">
                    by {detail.latestAssessment.author} at {formatTimestamp(detail.latestAssessment.createdAt)}
                  </p>
                ) : (
                  <p className="text-sm text-muted">Add your first assessment for this question.</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setIsAssessmentFormOpen((open) => !open)}
                className="rounded-full border border-accent bg-accent px-4 py-2 text-sm font-medium text-canvas transition hover:opacity-90"
              >
                {isAssessmentFormOpen ? "Cancel" : "New assessment"}
              </button>
            </div>

            {isAssessmentFormOpen ? (
              <form onSubmit={submitAssessment} className="mt-4 space-y-3 border-t border-border pt-4">
                <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
                  <label className="block">
                    <span className="mb-1 block text-xs uppercase tracking-[0.12em] text-muted">Author</span>
                    <input
                      value={author}
                      onChange={(event) => setAuthor(event.target.value)}
                      className="w-full rounded-xl border border-border bg-panel px-3 py-2 text-sm outline-none ring-accent transition focus:ring-2"
                    />
                  </label>
                  <div className="rounded-xl border border-border bg-panel px-3 py-2 text-right text-sm text-muted">
                    Belief: <span className="font-medium text-ink">{formatProbability(probability)}</span>
                  </div>
                </div>

                <label className="block">
                  <span className="mb-1 block text-xs uppercase tracking-[0.12em] text-muted">Binary probability</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={probability}
                    onChange={(event) => setProbability(Number(event.target.value))}
                    className="w-full accent-[hsl(var(--accent))]"
                  />
                </label>

                <button
                  type="submit"
                  className="rounded-full border border-border bg-panel px-4 py-2 text-sm text-ink transition hover:border-accent hover:text-accent"
                >
                  Save assessment
                </button>
              </form>
            ) : null}
          </section>

          <section className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_280px]">
            <div className="space-y-4 rounded-2xl border border-border bg-canvas p-4">
              <div>
                <h3 className="font-serif text-xl text-ink">Evidence</h3>
                <p className="text-sm text-muted">
                  Add notes, URLs, or links to other questions that should influence this belief.
                </p>
              </div>

              <form onSubmit={submitEvidence} className="space-y-3 rounded-xl border border-border bg-panel p-3">
                <label className="block">
                  <span className="mb-1 block text-xs uppercase tracking-[0.12em] text-muted">Type</span>
                  <select
                    value={evidenceType}
                    onChange={(event) => setEvidenceType(event.target.value as EvidenceType)}
                    className="w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                  >
                    <option value="note">Note</option>
                    <option value="url">URL</option>
                    <option value="question">Question</option>
                  </select>
                </label>

                {evidenceType === "question" ? (
                  <label className="block">
                    <span className="mb-1 block text-xs uppercase tracking-[0.12em] text-muted">Linked question</span>
                    <select
                      value={linkedQuestionId}
                      onChange={(event) => setLinkedQuestionId(event.target.value)}
                      className="w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                    >
                      <option value="">Select a question...</option>
                      {candidateLinkedQuestions.map((question) => (
                        <option value={question.id} key={question.id}>
                          {question.title}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}

                <label className="block">
                  <span className="mb-1 block text-xs uppercase tracking-[0.12em] text-muted">
                    {evidenceType === "url" ? "URL" : "Evidence note"}
                  </span>
                  <textarea
                    value={evidenceContent}
                    onChange={(event) => setEvidenceContent(event.target.value)}
                    rows={3}
                    placeholder={
                      evidenceType === "url"
                        ? "https://..."
                        : "Describe what this evidence says and why it matters."
                    }
                    className="w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                  />
                </label>

                <button
                  type="submit"
                  className="rounded-full border border-accent bg-accent px-4 py-2 text-sm font-medium text-canvas transition hover:opacity-90"
                >
                  Add evidence
                </button>
              </form>

              <div className="space-y-3">
                {detail.evidence.length ? (
                  detail.evidence.map((item, index) => (
                    <article
                      key={item.id}
                      className="rounded-xl border border-border bg-panel p-3 animate-fade-up"
                      style={{ animationDelay: `${Math.min(index * 40, 240)}ms` }}
                    >
                      <div className="flex flex-wrap items-center gap-2 text-xs uppercase tracking-[0.12em] text-muted">
                        <span>{formatEvidenceType(item.type)}</span>
                        <span>•</span>
                        <span>{formatTimestamp(item.createdAt)}</span>
                      </div>
                      <p className="mt-2 whitespace-pre-wrap text-sm text-ink">{item.content}</p>

                      {item.sourceQuestionTitle ? (
                        <div className="mt-2 rounded-lg border border-border bg-canvas p-2 text-xs text-muted">
                          Linked question: <span className="text-ink">{item.sourceQuestionTitle}</span>
                          {item.sourceQuestionLatestAssessment ? (
                            <span>
                              {" "}
                              ({formatProbability(item.sourceQuestionLatestAssessment.probability)} by{" "}
                              {item.sourceQuestionLatestAssessment.author})
                            </span>
                          ) : (
                            <span> (unassessed)</span>
                          )}
                        </div>
                      ) : null}
                    </article>
                  ))
                ) : (
                  <p className="text-sm text-muted">No evidence logged yet.</p>
                )}
              </div>
            </div>

            <aside className="space-y-2 rounded-2xl border border-border bg-canvas p-4">
              <h3 className="font-serif text-xl text-ink">Assessment log</h3>
              {detail.assessments.length ? (
                detail.assessments.map((assessment) => (
                  <button
                    type="button"
                    key={assessment.id}
                    onClick={() => {
                      setActiveAssessment(assessment);
                      setIsAssessmentModalOpen(true);
                    }}
                    className="w-full rounded-xl border border-border bg-panel p-3 text-left transition hover:border-accent"
                  >
                    <p className="font-medium text-ink">{formatProbability(assessment.probability)}</p>
                    <p className="text-xs text-muted">{assessment.author}</p>
                    <p className="text-xs text-muted">{formatTimestamp(assessment.createdAt)}</p>
                  </button>
                ))
              ) : (
                <p className="text-sm text-muted">No assessments yet.</p>
              )}
            </aside>
          </section>
        </div>
      ) : null}

      <AssessmentLogModal
        assessment={activeAssessment}
        open={isAssessmentModalOpen}
        onOpenChange={setIsAssessmentModalOpen}
      />

      <Dialog.Root open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/35 backdrop-blur-[2px]" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(92vw,420px)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border bg-panel p-6 shadow-lg">
            <Dialog.Title className="font-serif text-2xl text-ink">Delete question?</Dialog.Title>
            <Dialog.Description className="mt-3 text-sm text-muted">
              This will permanently remove the question, its assessments, and attached evidence.
            </Dialog.Description>

            <div className="mt-6 flex justify-end gap-2">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="rounded-full border border-border bg-canvas px-4 py-2 text-sm text-ink transition hover:border-accent hover:text-accent"
                >
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="button"
                onClick={() => void deleteCurrentQuestion()}
                disabled={isDeleting}
                className="rounded-full border border-red-500 bg-red-500 px-4 py-2 text-sm font-medium text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isDeleting ? "Deleting..." : "Delete"}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </aside>
  );
}

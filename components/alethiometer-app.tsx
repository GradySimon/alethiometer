"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { NewQuestionPane } from "@/components/new-question-pane";
import { QuestionDetailPane } from "@/components/question-detail-pane";
import { QuestionMap } from "@/components/question-map";
import { TopBar } from "@/components/top-bar";
import { useUiStore } from "@/lib/store/ui-store";
import type { QuestionsResponse } from "@/lib/types";

const emptyGraph: QuestionsResponse = {
  questions: [],
  links: []
};

export function AlethiometerApp() {
  const selectedQuestionId = useUiStore((state) => state.selectedQuestionId);
  const isNewQuestionPaneOpen = useUiStore((state) => state.isNewQuestionPaneOpen);
  const setSelectedQuestionId = useUiStore((state) => state.setSelectedQuestionId);
  const setNewQuestionPaneOpen = useUiStore((state) => state.setNewQuestionPaneOpen);

  const [graph, setGraph] = useState<QuestionsResponse>(emptyGraph);
  const [isLoadingGraph, setIsLoadingGraph] = useState(true);
  const [graphError, setGraphError] = useState<string | null>(null);

  const hasSidePane = Boolean(selectedQuestionId || isNewQuestionPaneOpen);

  const loadGraph = useCallback(async () => {
    setGraphError(null);

    try {
      const response = await fetch("/api/questions");
      const payload = (await response.json()) as QuestionsResponse | { error?: string };

      if (!response.ok) {
        throw new Error("error" in payload ? payload.error : "Failed to load graph.");
      }

      setGraph(payload as QuestionsResponse);
    } catch (loadError) {
      const message = loadError instanceof Error ? loadError.message : "Failed to load graph.";
      setGraphError(message);
    } finally {
      setIsLoadingGraph(false);
    }
  }, []);

  useEffect(() => {
    void loadGraph();
  }, [loadGraph]);

  const selectedExists = useMemo(
    () => graph.questions.some((question) => question.id === selectedQuestionId),
    [graph.questions, selectedQuestionId]
  );

  useEffect(() => {
    if (selectedQuestionId && !selectedExists) {
      setSelectedQuestionId(null);
    }
  }, [selectedExists, selectedQuestionId, setSelectedQuestionId]);

  function closePanes() {
    setSelectedQuestionId(null);
    setNewQuestionPaneOpen(false);
  }

  return (
    <div className="h-dvh overflow-hidden">
      <main className="relative flex h-full">
        <section
          className={`min-w-0 transition-all duration-300 ${
            hasSidePane ? "md:basis-[54%]" : "md:basis-full"
          }`}
        >
          <div className="flex h-full min-w-0 flex-col">
            <TopBar
              onCreateQuestion={() => {
                setSelectedQuestionId(null);
                setNewQuestionPaneOpen(true);
              }}
            />

            <div className="min-h-0 flex-1">
              {isLoadingGraph ? (
                <div className="rf-canvas grid h-full place-items-center text-sm text-muted">
                  Loading map...
                </div>
              ) : graphError ? (
                <div className="rf-canvas grid h-full place-items-center px-6">
                  <div className="rounded-2xl border border-border bg-panel p-5 text-center">
                    <p className="text-sm text-red-600 dark:text-red-400">{graphError}</p>
                    <button
                      type="button"
                      onClick={() => void loadGraph()}
                      className="mt-3 rounded-full border border-border bg-canvas px-3 py-1 text-sm"
                    >
                      Retry
                    </button>
                  </div>
                </div>
              ) : (
                <QuestionMap
                  questions={graph.questions}
                  links={graph.links}
                  selectedQuestionId={selectedQuestionId}
                  onSelectQuestion={(id) => {
                    setSelectedQuestionId(id);
                    setNewQuestionPaneOpen(false);
                  }}
                />
              )}
            </div>
          </div>
        </section>

        {hasSidePane ? (
          <section className="absolute inset-0 z-20 bg-panel/97 md:static md:z-0 md:w-[46%]">
            {isNewQuestionPaneOpen ? (
              <NewQuestionPane
                onClose={closePanes}
                onCreated={async (question) => {
                  await loadGraph();
                  setNewQuestionPaneOpen(false);
                  setSelectedQuestionId(question.id);
                }}
              />
            ) : selectedQuestionId ? (
              <QuestionDetailPane
                key={selectedQuestionId}
                questionId={selectedQuestionId}
                allQuestions={graph.questions}
                onClose={closePanes}
                onDataChanged={loadGraph}
              />
            ) : null}
          </section>
        ) : null}
      </main>
    </div>
  );
}

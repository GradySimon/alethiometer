"use client";

import * as Dialog from "@radix-ui/react-dialog";

import type { Assessment } from "@/lib/types";
import { formatProbability, formatTimestamp } from "@/lib/format";

interface AssessmentLogModalProps {
  assessment: Assessment | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AssessmentLogModal({ assessment, open, onOpenChange }: AssessmentLogModalProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/35 backdrop-blur-[2px]" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(92vw,450px)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border bg-panel p-6 shadow-lg">
          <Dialog.Title className="font-serif text-2xl text-ink">Assessment details</Dialog.Title>
          <Dialog.Description className="sr-only">
            Detailed information about the selected assessment entry.
          </Dialog.Description>
          {assessment ? (
            <div className="mt-4 space-y-3 text-sm text-ink">
              <p>
                <span className="text-muted">Belief:</span> {formatProbability(assessment.probability)}
              </p>
              <p>
                <span className="text-muted">Author:</span> {assessment.author}
              </p>
              <p>
                <span className="text-muted">Time:</span> {formatTimestamp(assessment.createdAt)}
              </p>
            </div>
          ) : (
            <p className="mt-3 text-sm text-muted">No assessment selected.</p>
          )}
          <div className="mt-6 flex justify-end">
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-full border border-border bg-canvas px-4 py-2 text-sm text-ink transition hover:border-accent hover:text-accent"
              >
                Close
              </button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

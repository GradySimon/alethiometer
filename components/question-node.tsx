"use client";

import { Handle, Position, type NodeProps } from "@xyflow/react";

type QuestionNodeData = {
  title: string;
  probabilityLabel: string;
  description: string;
};

export function QuestionNode({ data, selected }: NodeProps) {
  const payload = data as QuestionNodeData;
  const hiddenHandleStyle = {
    opacity: 0,
    border: "none",
    width: 8,
    height: 8,
    background: "transparent"
  } as const;

  return (
    <>
      <Handle type="target" position={Position.Left} style={hiddenHandleStyle} isConnectable={false} />
      <article
        className={`group flex h-[152px] w-[260px] flex-col rounded-2xl border bg-panel/95 p-4 shadow-sm transition ${
          selected ? "border-accent shadow-md" : "border-border hover:border-accent/60"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <h3 className="line-clamp-3 min-h-[3.9rem] font-serif text-base leading-tight text-ink">
            {payload.title}
          </h3>
          <span className="rounded-full border border-border bg-canvas px-2 py-1 text-xs font-medium text-ink">
            {payload.probabilityLabel}
          </span>
        </div>
        <p className="mt-2 flex-1 overflow-hidden text-xs leading-relaxed text-muted">
          {payload.description || "No description yet."}
        </p>
      </article>
      <Handle type="source" position={Position.Right} style={hiddenHandleStyle} isConnectable={false} />
    </>
  );
}

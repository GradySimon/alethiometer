"use client";

import { useMemo } from "react";
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  type Edge,
  type Node,
  type NodeTypes
} from "@xyflow/react";

import { getLayoutedElements } from "@/lib/layout";
import type { QuestionLink, QuestionSummary } from "@/lib/types";
import { formatProbability } from "@/lib/format";
import { QuestionNode } from "@/components/question-node";

import "@xyflow/react/dist/style.css";

interface QuestionMapProps {
  questions: QuestionSummary[];
  links: QuestionLink[];
  selectedQuestionId: string | null;
  onSelectQuestion: (id: string) => void;
}

const nodeTypes: NodeTypes = {
  question: QuestionNode
};

export function QuestionMap({ questions, links, selectedQuestionId, onSelectQuestion }: QuestionMapProps) {
  const { nodes, edges } = useMemo(() => {
    const rawNodes: Node[] = questions.map((question) => ({
      id: question.id,
      type: "question",
      width: 260,
      height: 152,
      position: { x: 0, y: 0 },
      data: {
        title: question.title,
        description: question.description,
        probabilityLabel: question.latestAssessment
          ? formatProbability(question.latestAssessment.probability)
          : "Unassessed"
      },
      selected: selectedQuestionId === question.id
    }));

    const rawEdges: Edge[] = links.map((link) => ({
      id: link.id,
      source: link.sourceQuestionId,
      target: link.targetQuestionId,
      animated: true,
      type: "smoothstep",
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: "hsl(var(--accent))"
      },
      style: {
        stroke: "hsl(var(--accent))",
        strokeWidth: 1.5
      }
    }));

    return getLayoutedElements(rawNodes, rawEdges, "LR");
  }, [links, questions, selectedQuestionId]);

  if (!questions.length) {
    return (
      <div className="rf-canvas grid h-full place-items-center rounded-none border-border px-6 text-center">
        <div className="max-w-md animate-fade-up rounded-2xl border border-dashed border-border bg-panel/80 p-6">
          <h2 className="font-serif text-xl text-ink">Start your belief map</h2>
          <p className="mt-2 text-sm text-muted">
            Create your first question from the top bar and begin attaching assessments and evidence.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="rf-canvas h-full animate-fade-up">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodeClick={(_, node) => onSelectQuestion(node.id)}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        minZoom={0.35}
        maxZoom={1.4}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={22} size={1.25} color="hsl(var(--border) / 0.35)" />
        <MiniMap
          pannable
          zoomable
          nodeStrokeWidth={1.8}
          nodeBorderRadius={10}
          nodeColor={(node) =>
            node.id === selectedQuestionId ? "#0f9ca8" : "#8d99aa"
          }
          nodeStrokeColor={(node) =>
            node.id === selectedQuestionId ? "#0b7180" : "#5f6f82"
          }
          maskColor="rgba(246, 246, 248, 0.72)"
          style={{ background: "hsl(var(--canvas))", border: "1px solid hsl(var(--border))" }}
        />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}

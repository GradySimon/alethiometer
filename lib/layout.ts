import dagre from "dagre";
import { Position, type Edge, type Node } from "@xyflow/react";

const nodeWidth = 260;
const nodeHeight = 152;

export function getLayoutedElements(
  nodes: Node[],
  edges: Edge[],
  direction: "TB" | "LR" = "LR"
): { nodes: Node[]; edges: Edge[] } {
  if (!edges.length) {
    const columns = Math.max(2, Math.ceil(Math.sqrt(nodes.length || 1)));
    const gridNodes = nodes.map((node, index) => ({
      ...node,
      sourcePosition: direction === "LR" ? Position.Right : Position.Bottom,
      targetPosition: direction === "LR" ? Position.Left : Position.Top,
      position: {
        x: (index % columns) * (nodeWidth + 44),
        y: Math.floor(index / columns) * (nodeHeight + 52)
      }
    }));

    return { nodes: gridNodes, edges };
  }

  const graph = new dagre.graphlib.Graph();
  const degreeByNode = new Map<string, number>();

  graph.setDefaultEdgeLabel(() => ({}));
  graph.setGraph({
    rankdir: direction,
    ranksep: 90,
    nodesep: 50,
    marginx: 22,
    marginy: 22
  });

  nodes.forEach((node) => {
    graph.setNode(node.id, { width: nodeWidth, height: nodeHeight });
    degreeByNode.set(node.id, 0);
  });
  edges.forEach((edge) => {
    graph.setEdge(edge.source, edge.target);
    degreeByNode.set(edge.source, (degreeByNode.get(edge.source) ?? 0) + 1);
    degreeByNode.set(edge.target, (degreeByNode.get(edge.target) ?? 0) + 1);
  });

  dagre.layout(graph);

  const layoutedNodes = nodes.map((node) => {
    const positioned = graph.node(node.id);

    return {
      ...node,
      sourcePosition: direction === "LR" ? Position.Right : Position.Bottom,
      targetPosition: direction === "LR" ? Position.Left : Position.Top,
      position: {
        x: positioned.x - nodeWidth / 2,
        y: positioned.y - nodeHeight / 2
      }
    };
  });

  const connectedNodes = layoutedNodes.filter(
    (node) => (degreeByNode.get(node.id) ?? 0) > 0
  );
  const isolatedNodes = layoutedNodes.filter(
    (node) => (degreeByNode.get(node.id) ?? 0) === 0
  );

  if (isolatedNodes.length) {
    const connectedMaxX = connectedNodes.length
      ? Math.max(...connectedNodes.map((node) => node.position.x))
      : 0;
    const connectedMinY = connectedNodes.length
      ? Math.min(...connectedNodes.map((node) => node.position.y))
      : 0;

    const columns = Math.max(2, Math.ceil(Math.sqrt(isolatedNodes.length)));

    isolatedNodes.forEach((node, index) => {
      node.position = {
        x: connectedMaxX + nodeWidth + 84 + (index % columns) * (nodeWidth + 44),
        y: connectedMinY + Math.floor(index / columns) * (nodeHeight + 52)
      };
    });
  }

  return { nodes: layoutedNodes, edges };
}

import { useEffect, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, Maximize2 } from 'lucide-react';
import type { FlowGraphEdge, FlowGraphNode } from '../types';

interface CodeFlowCanvasProps {
  nodes: FlowGraphNode[];
  edges: FlowGraphEdge[];
  activeNodeId?: string;
  visitedNodeIds: Set<string>;
  onSelectLine?: (line: number) => void;
}

const KIND_COLORS: Record<FlowGraphNode['kind'], { bg: string; border: string; text: string }> = {
  start: { bg: '#064e3b', border: '#34d399', text: '#a7f3d0' },
  end: { bg: '#3b0764', border: '#c084fc', text: '#e9d5ff' },
  branch: { bg: '#451a03', border: '#fbbf24', text: '#fde68a' },
  loop: { bg: '#1e1b4b', border: '#818cf8', text: '#c7d2fe' },
  call: { bg: '#0c4a6e', border: '#38bdf8', text: '#bae6fd' },
  return: { bg: '#4c0519', border: '#fb7185', text: '#fecdd3' },
  statement: { bg: '#111827', border: '#334155', text: '#cbd5e1' },
};

export function CodeFlowCanvas({
  nodes,
  edges,
  activeNodeId,
  visitedNodeIds,
  onSelectLine,
}: CodeFlowCanvasProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 30, y: 12 });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const nodeById = new Map(nodes.map((n) => [n.id, n]));

  // Gently pan vertically so the active node stays in view
  useEffect(() => {
    if (!activeNodeId) return;
    const active = nodes.find((n) => n.id === activeNodeId);
    if (!active) return;
    const targetY = Math.min(20, Math.max(-active.y * zoom + 180, -1600));
    setPan((prev) => ({ x: prev.x, y: targetY }));
  }, [activeNodeId, nodes, zoom]);

  const maxY = nodes.reduce((acc, n) => Math.max(acc, n.y + 80), 420);

  return (
    <div
      className="canvas-area"
      onMouseDown={(e) => {
        if ((e.target as HTMLElement).closest('button, g[data-node="true"]')) return;
        dragRef.current = { startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y };
      }}
      onMouseMove={(e) => {
        if (!dragRef.current) return;
        setPan({
          x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
          y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
        });
      }}
      onMouseUp={() => {
        dragRef.current = null;
      }}
      onMouseLeave={() => {
        dragRef.current = null;
      }}
      style={{ cursor: 'grab' }}
    >
      <div className="canvas-toolbar">
        <button type="button" className="btn btn-icon" onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.15).toFixed(2)))} title="Zoom in">
          <ZoomIn size={14} />
        </button>
        <button type="button" className="btn btn-icon" onClick={() => setZoom((z) => Math.max(0.55, +(z - 0.15).toFixed(2)))} title="Zoom out">
          <ZoomOut size={14} />
        </button>
        <button
          type="button"
          className="btn btn-icon"
          onClick={() => {
            setZoom(1);
            setPan({ x: 30, y: 12 });
          }}
          title="Reset view"
        >
          <Maximize2 size={14} />
        </button>
      </div>

      <svg width="100%" height="100%" viewBox={`0 0 700 ${Math.min(540, maxY)}`} preserveAspectRatio="xMidYMin meet">
        <defs>
          <marker id="cfg-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#475569" />
          </marker>
          <marker id="cfg-arrow-active" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" />
          </marker>
        </defs>

        <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
          {edges.map((edge) => {
            const from = nodeById.get(edge.from);
            const to = nodeById.get(edge.to);
            if (!from || !to) return null;
            const isActiveEdge = activeNodeId === to.id || (visitedNodeIds.has(from.id) && visitedNodeIds.has(to.id));
            const x1 = from.x + 120;
            const y1 = from.y + 40;
            const x2 = to.x + 120;
            const y2 = to.y;
            const midY = (y1 + y2) / 2;

            return (
              <g key={edge.id}>
                <path
                  d={`M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`}
                  fill="none"
                  stroke={isActiveEdge ? '#38bdf8' : '#334155'}
                  strokeWidth={isActiveEdge ? 2.2 : 1.5}
                  strokeDasharray={edge.label === 'iter' ? '5 4' : undefined}
                  markerEnd={isActiveEdge ? 'url(#cfg-arrow-active)' : 'url(#cfg-arrow)'}
                />
                {edge.label && (
                  <text
                    x={(x1 + x2) / 2 + 8}
                    y={midY}
                    fontSize="10"
                    fill="#94a3b8"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {edge.label}
                  </text>
                )}
              </g>
            );
          })}

          {nodes.map((node) => {
            const isActive = activeNodeId === node.id;
            const isVisited = visitedNodeIds.has(node.id);
            const palette = KIND_COLORS[node.kind];
            const width = node.kind === 'start' || node.kind === 'end' ? 140 : 250;
            const offsetX = node.kind === 'start' || node.kind === 'end' ? 50 : 0;

            return (
              <g
                key={node.id}
                data-node="true"
                transform={`translate(${node.x + offsetX}, ${node.y})`}
                onClick={() => onSelectLine?.(node.line)}
                style={{ cursor: 'pointer' }}
              >
                {isActive && (
                  <rect
                    x={-5}
                    y={-5}
                    width={width + 10}
                    height={50}
                    rx={13}
                    fill="none"
                    stroke="#fbbf24"
                    strokeWidth={2}
                    className="pulse-ring"
                  />
                )}
                <rect
                  width={width}
                  height={40}
                  rx={10}
                  fill={isActive ? '#1e293b' : palette.bg}
                  stroke={isActive ? '#fbbf24' : isVisited ? '#38bdf8' : palette.border}
                  strokeWidth={isActive ? 2.5 : 1.5}
                />
                <text
                  x={width / 2}
                  y={24}
                  textAnchor="middle"
                  fontSize="11.5"
                  fontWeight={isActive ? 700 : 500}
                  fill={isActive ? '#fef08a' : palette.text}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {node.label}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}

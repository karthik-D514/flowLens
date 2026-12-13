import { useEffect, useState } from 'react';
import type { NetDiagram, NetNode, NetNodeRole, NetStep } from '../types';

interface NetworkCanvasProps {
  diagram: NetDiagram;
  currentStep: NetStep | undefined;
  stepIndex: number;
}

const ROLE_STYLES: Record<NetNodeRole, { color: string; bg: string; badge: string }> = {
  client: { color: '#38bdf8', bg: '#0c2340', badge: 'CLIENT' },
  dns: { color: '#a78bfa', bg: '#1e1638', badge: 'DNS' },
  firewall: { color: '#fb7185', bg: '#33101d', badge: 'WAF/FW' },
  loadbalancer: { color: '#2dd4bf', bg: '#0b2b29', badge: 'LB' },
  gateway: { color: '#60a5fa', bg: '#112240', badge: 'GATEWAY' },
  auth: { color: '#fbbf24', bg: '#30220a', badge: 'AUTH' },
  cache: { color: '#f97316', bg: '#331a09', badge: 'CACHE' },
  database: { color: '#34d399', bg: '#092b20', badge: 'DB' },
  router: { color: '#818cf8', bg: '#181c3b', badge: 'ROUTER' },
  queue: { color: '#e879f9', bg: '#2e1036', badge: 'QUEUE' },
  cloud: { color: '#94a3b8', bg: '#182232', badge: 'CLOUD' },
  server: { color: '#38bdf8', bg: '#102236', badge: 'SERVER' },
};

export function NetworkCanvas({ diagram, currentStep, stepIndex }: NetworkCanvasProps) {
  const [nodes, setNodes] = useState<NetNode[]>(diagram.nodes);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [packetT, setPacketT] = useState(1);

  useEffect(() => {
    setNodes(diagram.nodes);
  }, [diagram]);

  // Animate packet travel from 0 -> 1 whenever stepIndex changes
  useEffect(() => {
    setPacketT(0);
    let raf = 0;
    const start = performance.now();
    const duration = 550;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setPacketT(eased);
      if (progress < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [stepIndex, diagram]);

  // Accumulate node states and latest table summary up to current step
  const nodeStates: Record<string, string> = {};
  const nodeMiniTable: Record<string, string> = {};
  for (const n of nodes) {
    if (n.initialState) nodeStates[n.id] = n.initialState;
  }
  for (let i = 0; i <= stepIndex && i < diagram.steps.length; i++) {
    const st = diagram.steps[i];
    if (st.nodeStates) {
      Object.assign(nodeStates, st.nodeStates);
    }
    if (st.nodeTables) {
      for (const [nid, tbl] of Object.entries(st.nodeTables)) {
        const firstRow = tbl.rows.find((r) => r.highlight) || tbl.rows[0];
        if (firstRow) {
          const txt = `${firstRow.key}: ${firstRow.value}`;
          nodeMiniTable[nid] = txt.length > 26 ? `${txt.slice(0, 24)}..` : txt;
        }
      }
    }
  }

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const fromNode = currentStep ? nodeMap.get(currentStep.fromId) : undefined;
  const toNode = currentStep ? nodeMap.get(currentStep.toId) : undefined;

  const packetX = fromNode && toNode ? fromNode.x + (toNode.x - fromNode.x) * packetT : 0;
  const packetY = fromNode && toNode ? fromNode.y + (toNode.y - fromNode.y) * packetT : 0;

  const statusColor =
    currentStep?.status === 'success'
      ? '#34d399'
      : currentStep?.status === 'warning'
        ? '#fbbf24'
        : currentStep?.status === 'error'
          ? '#fb7185'
          : '#38bdf8';

  return (
    <div className="canvas-area">
      <div
        style={{
          position: 'absolute',
          top: 12,
          left: 14,
          zIndex: 4,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          pointerEvents: 'none',
        }}
      >
        <span className="badge">{diagram.sourceKind === 'ai' ? 'AI Analyzed' : diagram.sourceKind === 'doc-parser' ? 'Doc Parsed' : 'Interactive Lab'}</span>
        <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Drag nodes to rearrange</span>
      </div>

      <svg
        width="100%"
        height="100%"
        viewBox="0 0 1000 540"
        preserveAspectRatio="xMidYMid meet"
        onMouseMove={(e) => {
          if (!draggingId) return;
          const svg = e.currentTarget;
          const rect = svg.getBoundingClientRect();
          const x = Math.max(70, Math.min(930, ((e.clientX - rect.left) / rect.width) * 1000));
          const y = Math.max(60, Math.min(480, ((e.clientY - rect.top) / rect.height) * 540));
          setNodes((prev) => prev.map((n) => (n.id === draggingId ? { ...n, x, y } : n)));
        }}
        onMouseUp={() => setDraggingId(null)}
        onMouseLeave={() => setDraggingId(null)}
      >
        <defs>
          <filter id="glow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Edges */}
        {diagram.edges.map((edge) => {
          const a = nodeMap.get(edge.from);
          const b = nodeMap.get(edge.to);
          if (!a || !b) return null;
          const isActive =
            currentStep &&
            ((currentStep.fromId === a.id && currentStep.toId === b.id) ||
              (currentStep.fromId === b.id && currentStep.toId === a.id));

          const mx = (a.x + b.x) / 2;
          const my = (a.y + b.y) / 2;

          return (
            <g key={edge.id}>
              <line
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke={isActive ? statusColor : '#273449'}
                strokeWidth={isActive ? 3.2 : 1.8}
                strokeDasharray={isActive ? undefined : '6 5'}
              />
              {edge.protocol && (
                <g transform={`translate(${mx}, ${my - 10})`}>
                  <rect x={-34} y={-9} width={68} height={18} rx={9} fill="#0b1120" stroke="#1e293b" />
                  <text
                    x={0}
                    y={3.5}
                    textAnchor="middle"
                    fontSize="9.5"
                    fill={isActive ? statusColor : '#64748b'}
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight={600}
                  >
                    {edge.protocol}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* Direct active line even if not in static edges */}
        {fromNode && toNode && (
          <line
            x1={fromNode.x}
            y1={fromNode.y}
            x2={toNode.x}
            y2={toNode.y}
            stroke={statusColor}
            strokeOpacity={0.35}
            strokeWidth={5}
          />
        )}

        {/* Nodes */}
        {nodes.map((node) => {
          const st = ROLE_STYLES[node.role] || ROLE_STYLES.server;
          const isSender = currentStep?.fromId === node.id;
          const isReceiver = currentStep?.toId === node.id;
          const isActive = isSender || isReceiver;
          const stateText = nodeStates[node.id];

          return (
            <g
              key={node.id}
              transform={`translate(${node.x}, ${node.y})`}
              onMouseDown={() => setDraggingId(node.id)}
              style={{ cursor: 'grab' }}
            >
              {isActive && (
                <circle
                  r={46}
                  fill="none"
                  stroke={isSender ? '#38bdf8' : statusColor}
                  strokeWidth={2}
                  className="pulse-ring"
                />
              )}
              <rect
                x={-68}
                y={-36}
                width={136}
                height={72}
                rx={14}
                fill={st.bg}
                stroke={isActive ? statusColor : st.color}
                strokeWidth={isActive ? 2.6 : 1.5}
              />
              <rect x={-32} y={-46} width={64} height={18} rx={9} fill="#090d16" stroke={st.color} strokeWidth={1} />
              <text
                x={0}
                y={-33.5}
                textAnchor="middle"
                fontSize="9.5"
                fontWeight={700}
                fill={st.color}
                fontFamily="JetBrains Mono, monospace"
              >
                {st.badge}
              </text>
              <text
                x={0}
                y={-3}
                textAnchor="middle"
                fontSize="12.5"
                fontWeight={700}
                fill="#f8fafc"
                fontFamily="Inter, sans-serif"
              >
                {node.label}
              </text>
              {node.subtitle && (
                <text
                  x={0}
                  y={15}
                  textAnchor="middle"
                  fontSize="9.8"
                  fill="#94a3b8"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {node.subtitle.slice(0, 22)}
                </text>
              )}
              {stateText && (
                <g transform="translate(0, 48)">
                  <rect x={-56} y={-10} width={112} height={20} rx={6} fill="#0f172a" stroke="#334155" />
                  <text
                    x={0}
                    y={3.5}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight={600}
                    fill="#34d399"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {stateText}
                  </text>
                </g>
              )}
              {nodeMiniTable[node.id] && (
                <g transform="translate(0, 70)">
                  <rect x={-78} y={-9} width={156} height={18} rx={5} fill="#090d16" stroke="#1e293b" />
                  <text
                    x={0}
                    y={3}
                    textAnchor="middle"
                    fontSize="8.8"
                    fill="#7dd3fc"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {nodeMiniTable[node.id]}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* Animated Packet Orb */}
        {fromNode && toNode && currentStep && (
          <g transform={`translate(${packetX}, ${packetY})`} filter="url(#glow)">
            <circle r={11} fill={statusColor} stroke="#0f172a" strokeWidth={2.5} />
            <circle r={4} fill="#ffffff" />
            <g transform="translate(0, -24)">
              <rect
                x={-Math.min(115, Math.max(58, currentStep.packetLabel.length * 3.8 + 14))}
                y={-12}
                width={Math.min(230, Math.max(116, currentStep.packetLabel.length * 7.6 + 28))}
                height={22}
                rx={11}
                fill="#090d16"
                stroke={statusColor}
                strokeWidth={1.5}
              />
              <text
                x={0}
                y={3}
                textAnchor="middle"
                fontSize="10.5"
                fontWeight={700}
                fill="#f8fafc"
                fontFamily="JetBrains Mono, monospace"
              >
                {currentStep.packetLabel}
              </text>
            </g>
          </g>
        )}
      </svg>
    </div>
  );
}

import type { NetDiagram } from '../types';

interface NetworkSequenceCanvasProps {
  diagram: NetDiagram;
  stepIndex: number;
  onSelectStep: (idx: number) => void;
}

export function NetworkSequenceCanvas({
  diagram,
  stepIndex,
  onSelectStep,
}: NetworkSequenceCanvasProps) {
  const nodes = diagram.nodes;
  const steps = diagram.steps;
  const colWidth = Math.max(150, Math.min(220, Math.floor(880 / Math.max(1, nodes.length))));
  const svgWidth = Math.max(700, nodes.length * colWidth + 80);
  const rowHeight = 62;
  const headerY = 58;
  const svgHeight = Math.max(380, headerY + steps.length * rowHeight + 60);

  const nodeX = new Map<string, number>();
  nodes.forEach((n, idx) => {
    nodeX.set(n.id, 60 + idx * colWidth + colWidth / 2);
  });

  return (
    <div className="canvas-area" style={{ overflow: 'auto', padding: 12 }}>
      <svg width={svgWidth} height={svgHeight} style={{ display: 'block', margin: '0 auto' }}>
        <defs>
          <marker id="seq-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#475569" />
          </marker>
          <marker id="seq-arrow-active" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" />
          </marker>
        </defs>

        {/* Lifelines */}
        {nodes.map((n) => {
          const x = nodeX.get(n.id) ?? 100;
          return (
            <g key={n.id}>
              <line
                x1={x}
                y1={headerY}
                x2={x}
                y2={svgHeight - 25}
                stroke="#273449"
                strokeWidth={1.6}
                strokeDasharray="6 5"
              />
              <rect
                x={x - 62}
                y={14}
                width={124}
                height={38}
                rx={9}
                fill="#111827"
                stroke="#38bdf8"
                strokeOpacity={0.5}
              />
              <text
                x={x}
                y={37}
                textAnchor="middle"
                fontSize="12"
                fontWeight={600}
                fill="#f1f5f9"
                fontFamily="Inter, sans-serif"
              >
                {n.label}
              </text>
            </g>
          );
        })}

        {/* Sequence message arrows */}
        {steps.map((st, idx) => {
          const y = headerY + 38 + idx * rowHeight;
          const x1 = nodeX.get(st.fromId) ?? 100;
          const x2 = nodeX.get(st.toId) ?? 300;
          const isActive = idx === stepIndex;
          const isPast = idx < stepIndex;
          const color = isActive ? '#38bdf8' : isPast ? '#34d399' : '#475569';
          const midX = (x1 + x2) / 2;
          const dir = x2 >= x1 ? 1 : -1;

          return (
            <g
              key={st.index}
              onClick={() => onSelectStep(idx)}
              style={{ cursor: 'pointer' }}
            >
              {isActive && (
                <rect
                  x={12}
                  y={y - 26}
                  width={svgWidth - 24}
                  height={44}
                  rx={8}
                  fill="rgba(56, 189, 248, 0.09)"
                  stroke="rgba(56, 189, 248, 0.35)"
                />
              )}
              <line
                x1={x1}
                y1={y}
                x2={x2 - dir * 4}
                y2={y}
                stroke={color}
                strokeWidth={isActive ? 2.6 : 1.6}
                markerEnd={isActive ? 'url(#seq-arrow-active)' : 'url(#seq-arrow)'}
              />
              <rect
                x={midX - Math.min(130, Math.max(60, st.packetLabel.length * 3.8 + 16))}
                y={y - 21}
                width={Math.min(260, Math.max(120, st.packetLabel.length * 7.6 + 32))}
                height={18}
                rx={6}
                fill="#090d16"
                stroke={isActive ? '#38bdf8' : '#1e293b'}
              />
              <text
                x={midX}
                y={y - 8.5}
                textAnchor="middle"
                fontSize="10.5"
                fontWeight={isActive ? 700 : 500}
                fill={isActive ? '#f8fafc' : '#cbd5e1'}
                fontFamily="JetBrains Mono, monospace"
              >
                {idx + 1}. [{st.protocol}] {st.packetLabel}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

import type { HeapObject, TraceValue } from '../types';

export function isTreeNodeObj(obj: HeapObject | undefined): boolean {
  if (!obj || obj.kind !== 'instance' || !obj.entries) return false;
  const keys = new Set(obj.entries.map((e) => e.key));
  return keys.has('left') && keys.has('right') && (keys.has('val') || keys.has('value') || keys.has('data'));
}

export function isAdjacencyGraphObj(obj: HeapObject | undefined): boolean {
  if (!obj || obj.kind !== 'dict' || !obj.entries || obj.entries.length < 2) return false;
  // Every entry value should be a list ref or empty list
  return false; // Evaluated with heap lookup in extractAdjacencyGraph
}

interface TreeLayoutNode {
  id: string;
  label: string;
  x: number;
  y: number;
  leftId?: string;
  rightId?: string;
}

export function BinaryTreeSvg({
  rootRef,
  heap,
  pointerLabelsById,
}: {
  rootRef: TraceValue;
  heap: Record<string, HeapObject>;
  pointerLabelsById: Map<string, string[]>;
}) {
  if (rootRef.kind !== 'ref') return null;
  const placed = new Map<string, TreeLayoutNode>();
  const edges: Array<{ from: string; to: string; side: 'L' | 'R' }> = [];

  const traverse = (ref: TraceValue | undefined, depth: number, x: number, spread: number): string | undefined => {
    if (!ref || ref.kind !== 'ref' || depth > 5) return undefined;
    if (placed.has(ref.id)) return ref.id;
    const obj = heap[ref.id];
    if (!isTreeNodeObj(obj) || !obj.entries) return undefined;

    const valEntry = obj.entries.find((e) => e.key === 'val' || e.key === 'value' || e.key === 'data');
    const leftEntry = obj.entries.find((e) => e.key === 'left');
    const rightEntry = obj.entries.find((e) => e.key === 'right');
    const label = valEntry?.value.kind === 'primitive' ? valEntry.value.display : '?';

    const node: TreeLayoutNode = {
      id: ref.id,
      label,
      x,
      y: 34 + depth * 64,
    };
    placed.set(ref.id, node);

    const nextSpread = Math.max(36, spread * 0.54);
    const lId = traverse(leftEntry?.value, depth + 1, x - spread, nextSpread);
    const rId = traverse(rightEntry?.value, depth + 1, x + spread, nextSpread);
    node.leftId = lId;
    node.rightId = rId;
    if (lId) edges.push({ from: ref.id, to: lId, side: 'L' });
    if (rId) edges.push({ from: ref.id, to: rId, side: 'R' });
    return ref.id;
  };

  traverse(rootRef, 0, 220, 96);
  const nodes = Array.from(placed.values());
  if (nodes.length === 0) return null;

  const minX = Math.min(...nodes.map((n) => n.x)) - 42;
  const maxX = Math.max(...nodes.map((n) => n.x)) + 42;
  const maxY = Math.max(...nodes.map((n) => n.y)) + 44;
  const shiftX = minX < 0 ? -minX : 0;
  const width = Math.max(320, maxX + shiftX + 20);

  return (
    <svg width={width} height={maxY} style={{ display: 'block', maxWidth: '100%' }}>
      {edges.map((e, idx) => {
        const a = placed.get(e.from);
        const b = placed.get(e.to);
        if (!a || !b) return null;
        return (
          <line
            key={idx}
            x1={a.x + shiftX}
            y1={a.y}
            x2={b.x + shiftX}
            y2={b.y}
            stroke="#38bdf8"
            strokeOpacity={0.55}
            strokeWidth={1.8}
          />
        );
      })}
      {nodes.map((n) => {
        const ptrs = pointerLabelsById.get(n.id);
        return (
          <g key={n.id} transform={`translate(${n.x + shiftX}, ${n.y})`}>
            <circle
              r={18}
              fill={ptrs ? '#1e293b' : '#0b1220'}
              stroke={ptrs ? '#fbbf24' : '#38bdf8'}
              strokeWidth={ptrs ? 2.4 : 1.6}
            />
            <text
              y={4}
              textAnchor="middle"
              fontSize="12"
              fontWeight={700}
              fill="#f1f5f9"
              fontFamily="JetBrains Mono, monospace"
            >
              {n.label}
            </text>
            {ptrs && (
              <text
                y={31}
                textAnchor="middle"
                fontSize="10"
                fontWeight={700}
                fill="#fbbf24"
                fontFamily="JetBrains Mono, monospace"
              >
                ▲ {ptrs.join(',')}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function extractAdjacencyGraph(
  obj: HeapObject | undefined,
  heap: Record<string, HeapObject>
): Array<{ node: string; neighbors: string[] }> | null {
  if (!obj || obj.kind !== 'dict' || !obj.entries || obj.entries.length < 2) return null;
  const nodeKeys = new Set(obj.entries.map((e) => e.key));
  const out: Array<{ node: string; neighbors: string[] }> = [];
  let hasAnyEdge = false;

  for (const entry of obj.entries) {
    if (entry.value.kind !== 'ref') return null;
    const listObj = heap[entry.value.id];
    if (!listObj || (listObj.kind !== 'list' && listObj.kind !== 'set') || !listObj.items) return null;
    const neighbors: string[] = [];
    for (const it of listObj.items) {
      if (it.kind !== 'primitive') return null;
      const str = String(it.raw ?? it.display);
      neighbors.push(str);
      if (nodeKeys.has(str)) hasAnyEdge = true;
    }
    out.push({ node: entry.key, neighbors });
  }

  return hasAnyEdge ? out : null;
}

export function AdjacencyGraphSvg({
  adj,
  activeKeys,
  visitedSet,
}: {
  adj: Array<{ node: string; neighbors: string[] }>;
  activeKeys: Set<string>;
  visitedSet: Set<string>;
}) {
  const count = adj.length;
  const cx = 175;
  const cy = 125;
  const r = Math.min(92, 48 + count * 8);
  const pos = new Map<string, { x: number; y: number }>();

  adj.forEach((item, i) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / count;
    pos.set(item.node, {
      x: cx + r * Math.cos(angle),
      y: cy + r * Math.sin(angle),
    });
  });

  return (
    <svg width={350} height={250} style={{ display: 'block', maxWidth: '100%' }}>
      <defs>
        <marker id="adj-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#475569" />
        </marker>
      </defs>
      {adj.flatMap((item) => {
        const a = pos.get(item.node);
        if (!a) return [];
        return item.neighbors.map((nb, idx) => {
          const b = pos.get(nb);
          if (!b) return null;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const len = Math.hypot(dx, dy) || 1;
          const ux = dx / len;
          const uy = dy / len;
          const isActive = activeKeys.has(item.node);
          return (
            <line
              key={`${item.node}-${nb}-${idx}`}
              x1={a.x + ux * 19}
              y1={a.y + uy * 19}
              x2={b.x - ux * 21}
              y2={b.y - uy * 21}
              stroke={isActive ? '#38bdf8' : '#334155'}
              strokeWidth={isActive ? 2.1 : 1.5}
              markerEnd="url(#adj-arrow)"
            />
          );
        });
      })}
      {adj.map((item) => {
        const p = pos.get(item.node)!;
        const isCurrent = activeKeys.has(item.node);
        const isVisited = visitedSet.has(item.node);
        return (
          <g key={item.node} transform={`translate(${p.x}, ${p.y})`}>
            <circle
              r={18}
              fill={isCurrent ? '#451a03' : isVisited ? '#064e3b' : '#0f172a'}
              stroke={isCurrent ? '#fbbf24' : isVisited ? '#34d399' : '#38bdf8'}
              strokeWidth={isCurrent ? 2.5 : 1.6}
            />
            <text
              y={4}
              textAnchor="middle"
              fontSize="11.5"
              fontWeight={700}
              fill="#f1f5f9"
              fontFamily="JetBrains Mono, monospace"
            >
              {item.node.slice(0, 5)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

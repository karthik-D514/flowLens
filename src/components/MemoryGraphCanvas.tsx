import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Box, Braces, GitCommitHorizontal, Grid3X3, Layers } from 'lucide-react';
import type { HeapObject, StackFrame, TraceStep, TraceValue } from '../types';

interface MemoryGraphCanvasProps {
  step: TraceStep | undefined;
}

interface ArrowSpec {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  highlighted: boolean;
  fromKey: string;
  toId: string;
}

const INDEX_VAR_NAMES = new Set([
  'i', 'j', 'k', 'l', 'r', 'p', 'q', 'idx', 'index', 'pos', 'mid', 'low', 'high', 'lo', 'hi',
  'left', 'right', 'start', 'end', 'slow', 'fast', 'top', 'ptr', 'cur',
]);

function orderHeapObjects(
  frames: StackFrame[],
  heap: Record<string, HeapObject>
): HeapObject[] {
  const ordered: HeapObject[] = [];
  const visited = new Set<string>();
  const queue: string[] = [];

  for (const f of frames) {
    for (const val of Object.values(f.locals)) {
      if (val.kind === 'ref' && !visited.has(val.id)) {
        visited.add(val.id);
        queue.push(val.id);
      }
    }
    if (f.returnValue?.kind === 'ref' && !visited.has(f.returnValue.id)) {
      visited.add(f.returnValue.id);
      queue.push(f.returnValue.id);
    }
  }

  while (queue.length > 0) {
    const id = queue.shift()!;
    const obj = heap[id];
    if (!obj) continue;
    ordered.push(obj);

    const children: TraceValue[] = [];
    if (obj.items) children.push(...obj.items);
    if (obj.entries) children.push(...obj.entries.map((e) => e.value));
    if (obj.matrix) {
      for (const row of obj.matrix) children.push(...row);
    }
    for (const c of children) {
      if (c.kind === 'ref' && !visited.has(c.id)) {
        visited.add(c.id);
        queue.push(c.id);
      }
    }
  }

  for (const obj of Object.values(heap)) {
    if (!visited.has(obj.id)) ordered.push(obj);
  }
  return ordered;
}

function getKindBadge(kind: HeapObject['kind']): { label: string; color: string } {
  switch (kind) {
    case 'list': return { label: 'list / array', color: '#38bdf8' };
    case 'tuple': return { label: 'tuple', color: '#818cf8' };
    case 'set': return { label: 'set', color: '#e879f9' };
    case 'dict': return { label: 'dict / map', color: '#fbbf24' };
    case 'matrix': return { label: '2D matrix', color: '#2dd4bf' };
    case 'instance': return { label: 'object', color: '#34d399' };
    default: return { label: kind, color: '#94a3b8' };
  }
}

export function MemoryGraphCanvas({ step }: MemoryGraphCanvasProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [arrows, setArrows] = useState<ArrowSpec[]>([]);
  const [hoveredTargetId, setHoveredTargetId] = useState<string | null>(null);

  const frames = step?.stack ?? [];
  const heap = step?.heap ?? {};
  const mutatedSet = useMemo(() => new Set(step?.mutatedHeapIds ?? []), [step]);
  const changedVarSet = useMemo(() => new Set(step?.changedVars ?? []), [step]);

  const orderedHeap = useMemo(() => orderHeapObjects(frames, heap), [frames, heap]);

  // Active frame integer variables for snapping index pointer badges under arrays
  const activeFrame = frames[frames.length - 1];
  const indexHints = useMemo(() => {
    const byIdx = new Map<number, string[]>();
    if (!activeFrame) return byIdx;
    for (const [varName, val] of Object.entries(activeFrame.locals)) {
      if (
        val.kind === 'primitive' &&
        val.type === 'int' &&
        typeof val.raw === 'number' &&
        val.raw >= 0 &&
        val.raw < 32 &&
        (INDEX_VAR_NAMES.has(varName.toLowerCase()) || varName.toLowerCase().endsWith('idx'))
      ) {
        const arr = byIdx.get(val.raw) ?? [];
        arr.push(varName);
        byIdx.set(val.raw, arr);
      }
    }
    return byIdx;
  }, [activeFrame]);

  const recomputeArrows = useCallback(() => {
    const container = stageRef.current;
    if (!container) return;
    const cRect = container.getBoundingClientRect();
    const scrollLeft = container.scrollLeft;
    const scrollTop = container.scrollTop;

    const anchorEls = container.querySelectorAll<HTMLElement>('[data-ptr-to]');
    const targetEls = new Map<string, HTMLElement>();
    container.querySelectorAll<HTMLElement>('[data-heap-id]').forEach((el) => {
      const hid = el.getAttribute('data-heap-id');
      if (hid) targetEls.set(hid, el);
    });

    const computed: ArrowSpec[] = [];
    anchorEls.forEach((anchor, i) => {
      const targetId = anchor.getAttribute('data-ptr-to');
      if (!targetId) return;
      const target = targetEls.get(targetId);
      if (!target) return;

      const aRect = anchor.getBoundingClientRect();
      const tRect = target.getBoundingClientRect();
      const x1 = aRect.left - cRect.left + scrollLeft + aRect.width / 2;
      const y1 = aRect.top - cRect.top + scrollTop + aRect.height / 2;

      // Connect to left edge of target card if target is to the right, otherwise top/left
      const targetIsRight = tRect.left >= aRect.right - 10;
      const x2 = targetIsRight
        ? tRect.left - cRect.left + scrollLeft - 2
        : tRect.left - cRect.left + scrollLeft + Math.min(28, tRect.width / 2);
      const y2 = targetIsRight
        ? tRect.top - cRect.top + scrollTop + Math.min(24, tRect.height / 2)
        : tRect.top - cRect.top + scrollTop - 2;

      const isHeapSource = anchor.getAttribute('data-ptr-kind') === 'heap';
      const isChanged = anchor.getAttribute('data-ptr-changed') === 'true';

      computed.push({
        id: `arr_${i}_${targetId}`,
        x1,
        y1,
        x2,
        y2,
        color: isChanged ? '#fbbf24' : isHeapSource ? '#a78bfa' : '#38bdf8',
        highlighted: hoveredTargetId === targetId || isChanged,
        fromKey: anchor.getAttribute('data-ptr-from') || String(i),
        toId: targetId,
      });
    });

    setArrows(computed);
  }, [hoveredTargetId]);

  useLayoutEffect(() => {
    recomputeArrows();
    const container = stageRef.current;
    if (!container) return;
    const ro = new ResizeObserver(() => recomputeArrows());
    ro.observe(container);
    window.addEventListener('resize', recomputeArrows);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', recomputeArrows);
    };
  }, [step, orderedHeap, recomputeArrows]);

  const renderValueCell = (
    val: TraceValue,
    ptrFromKey: string,
    ptrKind: 'frame' | 'heap',
    isChanged: boolean
  ) => {
    if (val.kind === 'ref') {
      const targetObj = heap[val.id];
      return (
        <span
          className="ptr-pill"
          onMouseEnter={() => setHoveredTargetId(val.id)}
          onMouseLeave={() => setHoveredTargetId(null)}
        >
          <span className="ptr-type">{targetObj?.typeName ?? 'ref'}</span>
          <span
            className={`ptr-dot ${hoveredTargetId === val.id ? 'active' : ''}`}
            data-ptr-from={ptrFromKey}
            data-ptr-to={val.id}
            data-ptr-kind={ptrKind}
            data-ptr-changed={isChanged ? 'true' : 'false'}
            title={`Points to ${targetObj?.typeName ?? val.id}`}
          />
        </span>
      );
    }

    const typeColor =
      val.type === 'str'
        ? '#34d399'
        : val.type === 'int' || val.type === 'float'
          ? '#60a5fa'
          : val.type === 'bool'
            ? '#fbbf24'
            : val.type === 'null' || val.type === 'undefined'
              ? '#64748b'
              : '#cbd5e1';

    return (
      <span className="prim-val" style={{ color: typeColor }}>
        {val.display}
      </span>
    );
  };

  if (!step) {
    return (
      <div className="canvas-area" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
        Run your code to inspect frames, heap objects, and live pointers.
      </div>
    );
  }

  return (
    <div className="memory-stage" ref={stageRef}>
      {/* SVG Pointer Overlay */}
      <svg className="memory-arrows-svg">
        <defs>
          <marker id="ptr-arrow-cyan" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" />
          </marker>
          <marker id="ptr-arrow-violet" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#a78bfa" />
          </marker>
          <marker id="ptr-arrow-amber" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#fbbf24" />
          </marker>
        </defs>

        {arrows.map((a) => {
          const dx = Math.max(40, Math.abs(a.x2 - a.x1) * 0.48);
          const cx1 = a.x1 + dx;
          const cy1 = a.y1;
          const cx2 = a.x2 - dx;
          const cy2 = a.y2;
          const markerId =
            a.color === '#fbbf24'
              ? 'url(#ptr-arrow-amber)'
              : a.color === '#a78bfa'
                ? 'url(#ptr-arrow-violet)'
                : 'url(#ptr-arrow-cyan)';

          return (
            <path
              key={a.id}
              d={`M ${a.x1} ${a.y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${a.x2} ${a.y2}`}
              fill="none"
              stroke={a.color}
              strokeOpacity={hoveredTargetId && hoveredTargetId !== a.toId ? 0.22 : a.highlighted ? 0.95 : 0.72}
              strokeWidth={a.highlighted ? 2.4 : 1.7}
              markerEnd={markerId}
            />
          );
        })}
      </svg>

      <div className="memory-columns">
        {/* LEFT COLUMN: STACK FRAMES */}
        <div className="frames-column">
          <div className="memory-col-header">
            <Layers size={13} color="var(--accent-cyan)" />
            <span>Frames (Stack)</span>
          </div>

          {frames.map((frame, fIdx) => {
            const isTop = fIdx === frames.length - 1;
            const entries = Object.entries(frame.locals);
            return (
              <div key={frame.id} className={`mem-frame-card ${isTop ? 'active' : ''}`}>
                <div className="mem-frame-header">
                  <span className="mem-frame-title">
                    {frame.isGlobal ? frame.name : `${frame.name}()`}
                  </span>
                  <span className="mem-frame-line">L{frame.line}</span>
                </div>

                <div className="mem-frame-vars">
                  {entries.length === 0 ? (
                    <div className="mem-empty">No local variables</div>
                  ) : (
                    entries.map(([varName, val]) => {
                      const isChanged = isTop && changedVarSet.has(varName);
                      return (
                        <div key={varName} className={`mem-var-row ${isChanged ? 'changed' : ''}`}>
                          <span className="mem-var-name">{varName}</span>
                          <div className="mem-var-val">
                            {renderValueCell(val, `${frame.id}:${varName}`, 'frame', isChanged)}
                          </div>
                        </div>
                      );
                    })
                  )}

                  {frame.returnValue && (
                    <div className="mem-return-row">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#fda4af', fontWeight: 600 }}>
                        <ArrowRight size={12} /> Return value
                      </span>
                      <div className="mem-var-val">
                        {renderValueCell(frame.returnValue, `${frame.id}:__return__`, 'frame', true)}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* RIGHT COLUMN: HEAP OBJECTS */}
        <div className="heap-column">
          <div className="memory-col-header">
            <Box size={13} color="var(--accent-emerald)" />
            <span>Objects (Heap &amp; Data Structures)</span>
          </div>

          {orderedHeap.length === 0 ? (
            <div className="mem-empty" style={{ padding: 20 }}>
              No heap objects allocated yet (lists, dicts, arrays, matrices, and class instances appear here with live pointer arrows).
            </div>
          ) : (
            <div className="heap-grid">
              {orderedHeap.map((obj) => {
                const badge = getKindBadge(obj.kind);
                const isMutated = mutatedSet.has(obj.id);
                const isHovered = hoveredTargetId === obj.id;
                const showIndexPins = obj.kind === 'list' && obj.items && obj.items.length > 0 && indexHints.size > 0;

                return (
                  <div
                    key={obj.id}
                    data-heap-id={obj.id}
                    className={`heap-card ${isMutated ? 'mutated' : ''} ${isHovered ? 'hovered' : ''}`}
                    onMouseEnter={() => setHoveredTargetId(obj.id)}
                    onMouseLeave={() => setHoveredTargetId(null)}
                  >
                    <div className="heap-card-header">
                      <span className="heap-type-tag" style={{ color: badge.color, borderColor: `${badge.color}44` }}>
                        {obj.kind === 'matrix' ? <Grid3X3 size={11} /> : obj.kind === 'dict' ? <Braces size={11} /> : <GitCommitHorizontal size={11} />}
                        {obj.typeName}
                      </span>
                      <span className="heap-id-label">{obj.id}</span>
                    </div>

                    {/* 1D List / Array / Tuple / Set */}
                    {(obj.kind === 'list' || obj.kind === 'tuple' || obj.kind === 'set') && obj.items && (
                      <div className="heap-array-wrap">
                        {obj.items.length === 0 ? (
                          <div className="mem-empty">[ empty ]</div>
                        ) : (
                          <div className="heap-array-cells">
                            {obj.items.map((item, idx) => {
                              const pins = showIndexPins ? indexHints.get(idx) : undefined;
                              return (
                                <div key={idx} className="heap-array-cell-col">
                                  <div className={`heap-array-cell ${pins ? 'pinned' : ''}`}>
                                    <span className="heap-cell-idx">{idx}</span>
                                    <div className="heap-cell-val">
                                      {renderValueCell(item, `${obj.id}:item_${idx}`, 'heap', isMutated)}
                                    </div>
                                  </div>
                                  {pins && (
                                    <div className="index-pins">
                                      {pins.map((pName) => (
                                        <span key={pName} className="index-pin-tag">
                                          ▲ {pName}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {/* 2D Matrix / DP Grid */}
                    {obj.kind === 'matrix' && obj.matrix && (
                      <div className="heap-matrix-wrap">
                        <table className="heap-matrix-table">
                          <thead>
                            <tr>
                              <th />
                              {obj.matrix[0]?.map((_, c) => (
                                <th key={c}>{c}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {obj.matrix.map((row, r) => (
                              <tr key={r}>
                                <th>{r}</th>
                                {row.map((cell, c) => (
                                  <td key={c}>
                                    {renderValueCell(cell, `${obj.id}:m_${r}_${c}`, 'heap', isMutated)}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {/* Dict / Map / Object Instance */}
                    {(obj.kind === 'dict' || obj.kind === 'instance') && obj.entries && (
                      <div className="heap-entries">
                        {obj.entries.length === 0 ? (
                          <div className="mem-empty">{'{ empty }'}</div>
                        ) : (
                          obj.entries.map((entry) => (
                            <div key={entry.key} className="heap-entry-row">
                              <span className="heap-entry-key">{entry.key}</span>
                              <span className="heap-entry-val">
                                {renderValueCell(entry.value, `${obj.id}:${entry.key}`, 'heap', isMutated)}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

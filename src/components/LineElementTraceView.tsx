import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, BrainCircuit, CheckCircle2, Gauge, Sparkles, Terminal, XCircle } from 'lucide-react';
import type { HeapObject, TraceStep, TraceValue } from '../types';
import {
  AdjacencyGraphSvg,
  BinaryTreeSvg,
  extractAdjacencyGraph,
  isTreeNodeObj,
} from './TreeGraphVisuals';

interface LineElementTraceViewProps {
  code?: string;
  steps: TraceStep[];
  currentIndex: number;
  aiExplanation?: string | null;
  isExplaining?: boolean;
  onExplainStep?: () => void;
  onAdvanceStep?: () => void;
}

const INDEX_VAR_NAMES = new Set([
  'i', 'j', 'k', 'l', 'r', 'p', 'q', 'idx', 'index', 'pos', 'mid', 'low', 'high', 'lo', 'hi',
  'left', 'right', 'start', 'end', 'slow', 'fast', 'top', 'ptr', 'cur',
]);

function isLinkedListNode(obj: HeapObject | undefined): boolean {
  if (!obj || obj.kind !== 'instance' || !obj.entries) return false;
  const keys = new Set(obj.entries.map((e) => e.key));
  return keys.has('next') && (keys.has('val') || keys.has('value') || keys.has('data'));
}

function unrollLinkedList(
  startRef: TraceValue,
  heap: Record<string, HeapObject>
): Array<{ label: string; isCycle?: boolean }> | null {
  if (startRef.kind !== 'ref') return null;
  const first: HeapObject | undefined = heap[startRef.id];
  if (!isLinkedListNode(first)) return null;

  const nodes: Array<{ label: string; isCycle?: boolean }> = [];
  const seen = new Set<string>();
  let cur: TraceValue | undefined = startRef;

  while (cur && cur.kind === 'ref' && nodes.length < 16) {
    if (seen.has(cur.id)) {
      nodes.push({ label: 'cycle', isCycle: true });
      break;
    }
    seen.add(cur.id);
    const obj: HeapObject | undefined = heap[cur.id];
    if (!obj || !obj.entries) break;
    const valEntry = obj.entries.find((e) => e.key === 'val' || e.key === 'value' || e.key === 'data');
    const nextEntry: { key: string; value: TraceValue } | undefined = obj.entries.find((e) => e.key === 'next');
    const valText = valEntry ? formatInlineValue(valEntry.value, heap, new Set(seen)) : obj.typeName;
    nodes.push({ label: valText });
    cur = nextEntry?.value;
  }
  return nodes;
}

export function formatInlineValue(
  val: TraceValue,
  heap: Record<string, HeapObject>,
  seen = new Set<string>()
): string {
  if (val.kind === 'primitive') return val.display;
  if (seen.has(val.id)) return '...';
  const obj: HeapObject | undefined = heap[val.id];
  if (!obj) return 'null';
  const nextSeen = new Set(seen);
  nextSeen.add(val.id);

  if (isLinkedListNode(obj)) {
    const chain = unrollLinkedList(val, heap);
    if (chain) {
      return chain.map((n) => (n.isCycle ? '↺' : `[${n.label}]`)).join(' → ') + ' → null';
    }
  }
  if (obj.items) {
    const inner = obj.items.slice(0, 12).map((it) => formatInlineValue(it, heap, nextSeen));
    if (obj.items.length > 12) inner.push(`+${obj.items.length - 12}`);
    return obj.kind === 'tuple' ? `(${inner.join(', ')})` : obj.kind === 'set' ? `{${inner.join(', ')}}` : `[${inner.join(', ')}]`;
  }
  if (obj.matrix) {
    return `[${obj.matrix.map((row) => `[${row.map((c) => formatInlineValue(c, heap, nextSeen)).join(', ')}]`).join(', ')}]`;
  }
  if (obj.entries) {
    const pairs = obj.entries.slice(0, 8).map((e) => `${e.key}: ${formatInlineValue(e.value, heap, nextSeen)}`);
    if (obj.entries.length > 8) pairs.push('...');
    return obj.kind === 'instance' ? `${obj.typeName}(${pairs.join(', ')})` : `{${pairs.join(', ')}}`;
  }
  return obj.typeName;
}

function buildQuizForNextStep(
  nextStep: TraceStep | undefined,
  currStep: TraceStep | undefined,
  codeLines: string[]
): { question: string; options: string[]; answer: string } | null {
  if (!nextStep || !currStep) return null;
  const topNext = nextStep.stack[nextStep.stack.length - 1];
  const lineText = codeLines[nextStep.line - 1]?.trim() || nextStep.description;

  const targetVar = nextStep.changedVars[0];
  if (targetVar && topNext?.locals[targetVar]) {
    const ans = formatInlineValue(topNext.locals[targetVar], nextStep.heap);
    const val = topNext.locals[targetVar];
    const distractors = new Set<string>();
    if (val.kind === 'primitive' && typeof val.raw === 'number') {
      distractors.add(String(val.raw + 1));
      distractors.add(String(val.raw - 1));
      distractors.add(String(val.raw + 2));
    } else if (val.kind === 'primitive' && typeof val.raw === 'boolean') {
      distractors.add(val.raw ? 'False' : 'True');
      distractors.add('None');
      distractors.add('0');
    } else {
      distractors.add('null');
      distractors.add('[]');
      distractors.add('unchanged');
    }
    distractors.delete(ans);
    const options = [ans, ...Array.from(distractors).slice(0, 3)].sort();
    return {
      question: `Next line L${nextStep.line} (\`${lineText}\`): what will \`${targetVar}\` become?`,
      options,
      answer: ans,
    };
  }

  if (nextStep.returnValue) {
    const ans = formatInlineValue(nextStep.returnValue, nextStep.heap);
    const options = Array.from(new Set([ans, '0', '-1', 'None'])).slice(0, 4).sort();
    return {
      question: `Next line L${nextStep.line} (\`${lineText}\`): what value will be returned?`,
      options,
      answer: ans,
    };
  }

  return null;
}

export function LineElementTraceView({
  code = '',
  steps,
  currentIndex,
  aiExplanation,
  isExplaining,
  onExplainStep,
  onAdvanceStep,
}: LineElementTraceViewProps) {
  const [quizMode, setQuizMode] = useState(false);
  const [selectedChoice, setSelectedChoice] = useState<string | null>(null);

  useEffect(() => {
    setSelectedChoice(null);
  }, [currentIndex, steps]);

  const codeLines = useMemo(() => code.split(/\r?\n/), [code]);
  const activeStep = steps[currentIndex];
  const prevStep = currentIndex > 0 ? steps[currentIndex - 1] : undefined;
  const nextStep = currentIndex < steps.length - 1 ? steps[currentIndex + 1] : undefined;

  const heap = activeStep?.heap ?? {};
  const prevHeap = prevStep?.heap ?? {};
  const frames = activeStep?.stack ?? [];
  const prevFrames = prevStep?.stack ?? [];
  const activeFrame = frames[frames.length - 1];
  const changedSet = new Set(activeStep?.changedVars ?? []);
  const mutatedHeapSet = new Set(activeStep?.mutatedHeapIds ?? []);

  // Telemetry metrics
  const telemetry = useMemo(() => {
    let maxDepth = 0;
    let mutations = 0;
    for (let i = 0; i <= currentIndex && i < steps.length; i++) {
      maxDepth = Math.max(maxDepth, steps[i].stack.length);
      mutations += steps[i].changedVars.length + steps[i].mutatedHeapIds.length;
    }
    return {
      depth: frames.length,
      maxDepth,
      mutations,
    };
  }, [steps, currentIndex, frames.length]);

  // Previous lookup by variable name for old -> new diffs
  const prevVarMap = useMemo(() => {
    const map = new Map<string, TraceValue>();
    for (let fi = prevFrames.length - 1; fi >= 0; fi--) {
      for (const [k, v] of Object.entries(prevFrames[fi].locals)) {
        if (!map.has(k)) map.set(k, v);
      }
    }
    return map;
  }, [prevFrames]);

  // Merge visible variables across frames without raw heap IDs
  const visibleVars = useMemo(() => {
    const list: Array<{ name: string; value: TraceValue; scopeName: string; isChanged: boolean }> = [];
    const seenNames = new Set<string>();
    for (let fi = frames.length - 1; fi >= 0; fi--) {
      const fr = frames[fi];
      for (const [name, val] of Object.entries(fr.locals)) {
        if (seenNames.has(name)) continue;
        seenNames.add(name);
        const objChanged = val.kind === 'ref' && mutatedHeapSet.has(val.id);
        list.push({
          name,
          value: val,
          scopeName: fr.isGlobal ? 'global' : `${fr.name}()`,
          isChanged: (fi === frames.length - 1 && changedSet.has(name)) || objChanged,
        });
      }
    }
    return list;
  }, [frames, changedSet, mutatedHeapSet]);

  // Pointer labels for Tree nodes
  const treePointerLabelsById = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const v of visibleVars) {
      if (v.value.kind === 'ref' && isTreeNodeObj(heap[v.value.id])) {
        const arr = map.get(v.value.id) ?? [];
        arr.push(v.name);
        map.set(v.value.id, arr);
      }
    }
    return map;
  }, [visibleVars, heap]);

  // Active node keys & visited set for Adjacency Graph rendering
  const graphContext = useMemo(() => {
    const activeKeys = new Set<string>();
    const visitedSet = new Set<string>();
    for (const v of visibleVars) {
      if (v.value.kind === 'primitive' && v.value.type === 'str') {
        activeKeys.add(String(v.value.raw ?? ''));
      }
      if (v.value.kind === 'ref') {
        const hObj = heap[v.value.id];
        if (hObj?.kind === 'set' || hObj?.kind === 'list') {
          if (v.name.toLowerCase().includes('visit')) {
            for (const it of hObj.items ?? []) {
              if (it.kind === 'primitive') visitedSet.add(String(it.raw ?? it.display));
            }
          }
        }
      }
    }
    return { activeKeys, visitedSet };
  }, [visibleVars, heap]);

  // Expression / Condition breakdown for current line
  const exprBreakdown = useMemo(() => {
    if (!activeStep || !activeFrame) return null;
    const rawLine = codeLines[activeStep.line - 1]?.trim() || '';
    if (!rawLine) return null;
    const usedVars = Object.entries(activeFrame.locals).filter(([name]) =>
      new RegExp(`\\b${name}\\b`).test(rawLine)
    );
    if (usedVars.length === 0) return null;
    return usedVars
      .slice(0, 5)
      .map(([name, val]) => `${name}=${formatInlineValue(val, heap)}`)
      .join('  •  ');
  }, [activeStep, activeFrame, codeLines, heap]);

  // Index pins from active frame integers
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

  const quiz = useMemo(
    () => (quizMode ? buildQuizForNextStep(nextStep, activeStep, codeLines) : null),
    [quizMode, nextStep, activeStep, codeLines]
  );

  return (
    <div className="elements-only-layout">
      <div className="elements-stage elements-stage-full">
        <div className="elements-stage-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-secondary)' }}>
              Elements Trace at Line {activeStep?.line ?? 1}
            </span>
            {activeFrame && !activeFrame.isGlobal && (
              <span className="badge">{activeFrame.name}()</span>
            )}
            {activeStep?.returnValue && (
              <span className="badge badge-rose">
                Return: {formatInlineValue(activeStep.returnValue, heap)}
              </span>
            )}
            <span className="telemetry-pill" title="Step, call stack depth, and cumulative mutations">
              <Gauge size={12} color="var(--accent-cyan)" />
              Depth {telemetry.depth} (Max {telemetry.maxDepth}) · {telemetry.mutations} updates
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className={`btn ${quizMode ? 'btn-primary' : ''}`}
              onClick={() => setQuizMode((q) => !q)}
              style={{ padding: '4px 10px', fontSize: 12 }}
              title="Predict the next step before stepping forward"
            >
              <BrainCircuit size={13} />
              {quizMode ? 'Quiz On' : 'Quiz Me'}
            </button>

            {onExplainStep && (
              <button
                type="button"
                className="btn btn-accent"
                onClick={onExplainStep}
                disabled={isExplaining || !activeStep}
                style={{ padding: '4px 10px', fontSize: 12 }}
              >
                <Sparkles size={13} />
                {isExplaining ? 'Explaining...' : 'Explain Line (Gemini)'}
              </button>
            )}
          </div>
        </div>

        {exprBreakdown && (
          <div className="expr-breakdown-bar">
            <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>Line Context:</span>
            <span>{exprBreakdown}</span>
          </div>
        )}

        {quizMode && quiz && (
          <div className="quiz-card">
            <div style={{ fontWeight: 600, fontSize: 12.5, marginBottom: 8 }}>{quiz.question}</div>
            <div className="quiz-options">
              {quiz.options.map((opt) => {
                const isSelected = selectedChoice === opt;
                const isCorrect = opt === quiz.answer;
                const cls = selectedChoice
                  ? isCorrect
                    ? 'correct'
                    : isSelected
                      ? 'wrong'
                      : ''
                  : '';
                return (
                  <button
                    key={opt}
                    type="button"
                    className={`quiz-opt-btn ${cls}`}
                    onClick={() => setSelectedChoice(opt)}
                  >
                    {selectedChoice && isCorrect && <CheckCircle2 size={13} />}
                    {selectedChoice && isSelected && !isCorrect && <XCircle size={13} />}
                    <code>{opt}</code>
                  </button>
                );
              })}
            </div>
            {selectedChoice && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, fontSize: 12 }}>
                <span style={{ color: selectedChoice === quiz.answer ? 'var(--accent-emerald)' : '#fda4af' }}>
                  {selectedChoice === quiz.answer
                    ? 'Correct!'
                    : `Not quite — expected ${quiz.answer}.`}
                </span>
                {onAdvanceStep && (
                  <button type="button" className="btn btn-primary" style={{ padding: '3px 9px', fontSize: 11.5 }} onClick={onAdvanceStep}>
                    Next Step →
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {aiExplanation && (
          <div className="ai-explain-box">
            <Sparkles size={14} color="var(--accent-violet)" style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{aiExplanation}</span>
          </div>
        )}

        {visibleVars.length === 0 ? (
          <div className="mem-empty" style={{ padding: '18px 4px', fontSize: 13 }}>
            Step forward to inspect variables and data elements as each code line executes.
          </div>
        ) : (
          <div className="elements-cards">
            {visibleVars.map(({ name, value, scopeName, isChanged }) => {
              const obj = value.kind === 'ref' ? heap[value.id] : undefined;
              const prevVal = prevVarMap.get(name);
              const prevObj = prevVal?.kind === 'ref' ? prevHeap[prevVal.id] : undefined;
              const linkedChain = value.kind === 'ref' ? unrollLinkedList(value, heap) : null;
              const isTree = obj && isTreeNodeObj(obj);
              const adjGraph = extractAdjacencyGraph(obj, heap);

              // Binary Tree view
              if (isTree) {
                return (
                  <div key={`${scopeName}:${name}`} className={`elem-card elem-card-wide ${isChanged ? 'changed' : ''}`}>
                    <div className="elem-card-title">
                      <span className="elem-var">{name}</span>
                      <span className="elem-scope">binary tree</span>
                    </div>
                    <BinaryTreeSvg rootRef={value} heap={heap} pointerLabelsById={treePointerLabelsById} />
                  </div>
                );
              }

              // Adjacency Graph view
              if (adjGraph) {
                return (
                  <div key={`${scopeName}:${name}`} className={`elem-card elem-card-wide ${isChanged ? 'changed' : ''}`}>
                    <div className="elem-card-title">
                      <span className="elem-var">{name}</span>
                      <span className="elem-scope">graph ({adjGraph.length} nodes)</span>
                    </div>
                    <AdjacencyGraphSvg
                      adj={adjGraph}
                      activeKeys={graphContext.activeKeys}
                      visitedSet={graphContext.visitedSet}
                    />
                  </div>
                );
              }

              // Linked List view
              if (linkedChain) {
                return (
                  <div key={`${scopeName}:${name}`} className={`elem-card elem-card-wide ${isChanged ? 'changed' : ''}`}>
                    <div className="elem-card-title">
                      <span className="elem-var">{name}</span>
                      <span className="elem-scope">linked list</span>
                    </div>
                    <div className="linked-chain-row">
                      {linkedChain.map((node, idx) => (
                        <div key={idx} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <span className={`linked-node-pill ${node.isCycle ? 'cycle' : ''}`}>
                            {node.label}
                          </span>
                          <ArrowRight size={13} color="var(--text-muted)" />
                        </div>
                      ))}
                      <span className="linked-null">null</span>
                    </div>
                  </div>
                );
              }

              // 1D Array / List / Tuple / Set with cell-level diffs & index pins
              if (obj && (obj.kind === 'list' || obj.kind === 'tuple' || obj.kind === 'set') && obj.items) {
                return (
                  <div key={`${scopeName}:${name}`} className={`elem-card elem-card-wide ${isChanged ? 'changed' : ''}`}>
                    <div className="elem-card-title">
                      <span className="elem-var">{name}</span>
                      <span className="elem-scope">{obj.typeName}[{obj.items.length}]</span>
                    </div>
                    <div className="heap-array-cells">
                      {obj.items.length === 0 ? (
                        <span className="mem-empty">[ empty ]</span>
                      ) : (
                        obj.items.map((item, idx) => {
                          const pins = indexHints.get(idx);
                          const currDisp = formatInlineValue(item, heap);
                          const prevItem = prevObj?.items?.[idx];
                          const prevDisp = prevItem ? formatInlineValue(prevItem, prevHeap) : undefined;
                          const cellChanged =
                            isChanged && prevObj?.items !== undefined && prevDisp !== currDisp;
                          return (
                            <div key={idx} className="heap-array-cell-col">
                              <div className={`heap-array-cell ${pins ? 'pinned' : ''} ${cellChanged ? 'cell-changed' : ''}`}>
                                <span className="heap-cell-idx">{idx}</span>
                                <span className="prim-val" style={{ color: cellChanged ? '#6ee7b7' : '#e2e8f0' }}>
                                  {currDisp}
                                </span>
                                {cellChanged && prevDisp !== undefined && (
                                  <span className="cell-prev-diff">{prevDisp}→</span>
                                )}
                              </div>
                              {pins && (
                                <div className="index-pins">
                                  {pins.map((p) => (
                                    <span key={p} className="index-pin-tag">▲ {p}</span>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              }

              // 2D Matrix with cell-level diffs
              if (obj && obj.kind === 'matrix' && obj.matrix) {
                return (
                  <div key={`${scopeName}:${name}`} className={`elem-card elem-card-wide ${isChanged ? 'changed' : ''}`}>
                    <div className="elem-card-title">
                      <span className="elem-var">{name}</span>
                      <span className="elem-scope">{obj.typeName}</span>
                    </div>
                    <table className="heap-matrix-table">
                      <thead>
                        <tr>
                          <th />
                          {obj.matrix[0]?.map((_, c) => <th key={c}>{c}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {obj.matrix.map((row, r) => (
                          <tr key={r}>
                            <th>{r}</th>
                            {row.map((cell, c) => {
                              const currDisp = formatInlineValue(cell, heap);
                              const prevCell = prevObj?.matrix?.[r]?.[c];
                              const prevDisp = prevCell ? formatInlineValue(prevCell, prevHeap) : undefined;
                              const cellChanged =
                                isChanged && prevObj?.matrix !== undefined && prevDisp !== currDisp;
                              return (
                                <td key={c} className={cellChanged ? 'matrix-cell-changed' : ''}>
                                  {currDisp}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              }

              // Scalar / Dict / Object card with old -> new diff
              const currDisp = formatInlineValue(value, heap);
              const prevDisp = prevVal ? formatInlineValue(prevVal, prevHeap) : undefined;
              const showScalarDiff = isChanged && prevDisp !== undefined && prevDisp !== currDisp;

              return (
                <div key={`${scopeName}:${name}`} className={`elem-card ${isChanged ? 'changed' : ''}`}>
                  <div className="elem-card-title">
                    <span className="elem-var">{name}</span>
                    <span className="elem-scope">{scopeName}</span>
                  </div>
                  <div className="elem-scalar-val">
                    {showScalarDiff ? (
                      <span className="scalar-diff-wrap">
                        <span className="scalar-old">{prevDisp}</span>
                        <span className="scalar-arrow">→</span>
                        <span className="scalar-new">{currDisp}</span>
                      </span>
                    ) : (
                      currDisp
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="inspector-col" style={{ borderRight: 'none', borderTop: '1px solid var(--border)', background: 'var(--bg-panel)' }}>
        <div className="inspector-title">
          <span>Console Output</span>
          <Terminal size={13} />
        </div>
        <div className="inspector-body">
          {activeStep?.stdout ? (
            <div className="console-box">{activeStep.stdout}</div>
          ) : (
            <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>
              No stdout printed up to line {activeStep?.line ?? 1}.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import type { FlowGraphEdge, FlowGraphNode, HeapObject, StackFrame, TraceValue } from '../types';

export function makePrimitive(val: unknown): TraceValue {
  if (val === null) {
    return { kind: 'primitive', type: 'null', display: 'null', raw: null };
  }
  if (val === undefined) {
    return { kind: 'primitive', type: 'undefined', display: 'undefined', raw: null };
  }
  if (typeof val === 'boolean') {
    return { kind: 'primitive', type: 'bool', display: val ? 'true' : 'false', raw: val };
  }
  if (typeof val === 'number') {
    return {
      kind: 'primitive',
      type: Number.isInteger(val) ? 'int' : 'float',
      display: String(val),
      raw: val,
    };
  }
  if (typeof val === 'string') {
    const clipped = val.length > 60 ? `${val.slice(0, 57)}...` : val;
    return { kind: 'primitive', type: 'str', display: `"${clipped}"`, raw: val };
  }
  return { kind: 'primitive', type: 'other', display: String(val), raw: String(val) };
}

export class JsHeapEncoder {
  private objIds = new WeakMap<object, string>();
  private nextId = 1;

  getId(obj: object): string {
    let id = this.objIds.get(obj);
    if (!id) {
      id = `obj_${this.nextId++}`;
      this.objIds.set(obj, id);
    }
    return id;
  }

  encodeValue(val: unknown, heap: Record<string, HeapObject>, seen = new Set<string>()): TraceValue {
    if (val === null || val === undefined || typeof val !== 'object') {
      if (typeof val === 'function') {
        return {
          kind: 'primitive',
          type: 'other',
          display: `fn ${(val as { name?: string }).name || 'anonymous'}()`,
          raw: (val as { name?: string }).name || 'anonymous',
        };
      }
      return makePrimitive(val);
    }

    const id = this.getId(val);
    if (seen.has(id) || heap[id]) {
      return { kind: 'ref', id };
    }
    seen.add(id);

    if (Array.isArray(val)) {
      // Check if 2D matrix of primitives (at least 2 rows, non-empty, uniform-ish)
      const isMatrix =
        val.length >= 2 &&
        val.length <= 16 &&
        val.every(
          (row) =>
            Array.isArray(row) &&
            row.length >= 2 &&
            row.length <= 16 &&
            row.every((cell) => cell === null || typeof cell !== 'object')
        );

      if (isMatrix) {
        heap[id] = {
          id,
          kind: 'matrix',
          typeName: `Matrix (${val.length}×${(val[0] as unknown[]).length})`,
          matrix: (val as unknown[][]).map((row) => row.map((cell) => this.encodeValue(cell, heap, seen))),
        };
      } else {
        heap[id] = {
          id,
          kind: 'list',
          typeName: 'Array',
          items: val.slice(0, 32).map((item) => this.encodeValue(item, heap, seen)),
        };
      }
      return { kind: 'ref', id };
    }

    if (val instanceof Set) {
      heap[id] = {
        id,
        kind: 'set',
        typeName: 'Set',
        items: Array.from(val)
          .slice(0, 32)
          .map((item) => this.encodeValue(item, heap, seen)),
      };
      return { kind: 'ref', id };
    }

    if (val instanceof Map) {
      const entries: Array<{ key: string; value: TraceValue }> = [];
      let count = 0;
      for (const [k, v] of val.entries()) {
        if (count++ >= 28) break;
        entries.push({ key: String(k), value: this.encodeValue(v, heap, seen) });
      }
      heap[id] = {
        id,
        kind: 'dict',
        typeName: 'Map',
        entries,
      };
      return { kind: 'ref', id };
    }

    const record = val as Record<string, unknown>;
    const ctorName =
      typeof record.__className__ === 'string'
        ? record.__className__
        : val.constructor && val.constructor.name && val.constructor.name !== 'Object'
          ? val.constructor.name
          : 'Object';

    const entries: Array<{ key: string; value: TraceValue }> = [];
    for (const [k, v] of Object.entries(record)) {
      if (k === '__className__' || typeof v === 'function') continue;
      entries.push({ key: k, value: this.encodeValue(v, heap, seen) });
    }

    heap[id] = {
      id,
      kind: ctorName === 'Object' ? 'dict' : 'instance',
      typeName: ctorName,
      entries,
    };
    return { kind: 'ref', id };
  }
}

export function diffFrameLocals(
  prev: Record<string, TraceValue>,
  curr: Record<string, TraceValue>
): string[] {
  const changed: string[] = [];
  for (const key of Object.keys(curr)) {
    if (JSON.stringify(prev[key]) !== JSON.stringify(curr[key])) {
      changed.push(key);
    }
  }
  return changed;
}

export function diffHeapObjects(
  prevHeap: Record<string, HeapObject>,
  currHeap: Record<string, HeapObject>
): string[] {
  const mutated: string[] = [];
  for (const id of Object.keys(currHeap)) {
    if (!prevHeap[id] || JSON.stringify(prevHeap[id]) !== JSON.stringify(currHeap[id])) {
      mutated.push(id);
    }
  }
  return mutated;
}

export function cloneStack(stack: StackFrame[]): StackFrame[] {
  return JSON.parse(JSON.stringify(stack)) as StackFrame[];
}

export function buildStaticFlowGraph(
  code: string,
  lang: 'python' | 'javascript' | 'java'
): {
  nodes: FlowGraphNode[];
  edges: FlowGraphEdge[];
  lineToNodeId: Map<number, string>;
} {
  const lines = code.split(/\r?\n/);
  const nodes: FlowGraphNode[] = [];
  const edges: FlowGraphEdge[] = [];
  const lineToNodeId = new Map<number, string>();

  const startNode: FlowGraphNode = {
    id: 'n_start',
    label: 'Start',
    kind: 'start',
    line: 1,
    x: 240,
    y: 42,
  };
  nodes.push(startNode);

  let prevId = startNode.id;
  let y = 112;
  const xBase = 240;

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNo = idx + 1;
    const raw = lines[idx];
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (
      (lang === 'python' && trimmed.startsWith('#')) ||
      ((lang === 'javascript' || lang === 'java') &&
        (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*') || trimmed === '{' || trimmed === '}'))
    ) {
      continue;
    }

    const indent = raw.search(/\S/);
    const indentOffset = Math.min(Math.floor(indent / 2) * 34, 140);

    let kind: FlowGraphNode['kind'] = 'statement';
    if (/^(if|elif|else if|switch)\b/.test(trimmed) || /^}\s*else/.test(trimmed)) {
      kind = 'branch';
    } else if (/^(for|while|do)\b/.test(trimmed)) {
      kind = 'loop';
    } else if (/^return\b/.test(trimmed)) {
      kind = 'return';
    } else if (/^(def|function|class|public|private|protected|static)\b/.test(trimmed) || /\w+\s*\(.*\)/.test(trimmed)) {
      if (/^(def|function|class)\b/.test(trimmed) || /^(public|private|protected|static).*\{/.test(trimmed)) {
        kind = 'call';
      } else if (/\w+\s*\(/.test(trimmed) && !/^(print|console\.log|System\.out)/.test(trimmed)) {
        kind = 'call';
      }
    }

    const cleanLabel = trimmed.replace(/\{$/, '').trim();
    const label = cleanLabel.length > 34 ? `${cleanLabel.slice(0, 31)}...` : cleanLabel;
    const nodeId = `n_${lineNo}`;

    const node: FlowGraphNode = {
      id: nodeId,
      label: `L${lineNo}: ${label}`,
      kind,
      line: lineNo,
      x: xBase + indentOffset - 40,
      y,
    };
    nodes.push(node);
    lineToNodeId.set(lineNo, nodeId);

    edges.push({
      id: `e_${prevId}_${nodeId}`,
      from: prevId,
      to: nodeId,
      label: kind === 'branch' ? 'branch' : kind === 'loop' ? 'iter' : undefined,
    });

    prevId = nodeId;
    y += 74;
    if (nodes.length >= 28) break;
  }

  const endNode: FlowGraphNode = {
    id: 'n_end',
    label: 'End',
    kind: 'end',
    line: lines.length,
    x: 240,
    y,
  };
  nodes.push(endNode);
  edges.push({
    id: `e_${prevId}_end`,
    from: prevId,
    to: endNode.id,
  });

  return { nodes, edges, lineToNodeId };
}

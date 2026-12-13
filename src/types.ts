export type AppMode = 'code' | 'network';

export type CodeLanguage = 'python' | 'javascript' | 'java';

export type TraceValue =
  | {
      kind: 'primitive';
      type: 'int' | 'float' | 'str' | 'bool' | 'null' | 'undefined' | 'char' | 'other';
      display: string;
      raw: string | number | boolean | null;
    }
  | {
      kind: 'ref';
      id: string;
    };

export interface HeapObject {
  id: string;
  kind: 'list' | 'tuple' | 'set' | 'dict' | 'instance' | 'function' | 'matrix';
  typeName: string;
  items?: TraceValue[];
  entries?: Array<{ key: string; value: TraceValue }>;
  matrix?: TraceValue[][];
  label?: string;
}

export interface StackFrame {
  id: string;
  name: string;
  line: number;
  isGlobal?: boolean;
  locals: Record<string, TraceValue>;
  returnValue?: TraceValue;
}

export interface FlowGraphNode {
  id: string;
  label: string;
  kind: 'start' | 'end' | 'statement' | 'branch' | 'loop' | 'call' | 'return';
  line: number;
  x: number;
  y: number;
}

export interface FlowGraphEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
}

export interface TraceStep {
  index: number;
  line: number;
  nextLine?: number;
  event: 'call' | 'line' | 'return' | 'exception' | 'branch' | 'loop';
  functionName: string;
  description: string;
  changedVars: string[];
  mutatedHeapIds: string[];
  stack: StackFrame[];
  heap: Record<string, HeapObject>;
  stdout: string;
  returnValue?: TraceValue;
  graphNodeId?: string;
}

export interface TraceResult {
  ok: boolean;
  engineLabel: string;
  error?: string;
  steps: TraceStep[];
  stdout: string;
  graph: {
    nodes: FlowGraphNode[];
    edges: FlowGraphEdge[];
  };
}

export type NetNodeRole =
  | 'client'
  | 'dns'
  | 'firewall'
  | 'loadbalancer'
  | 'gateway'
  | 'server'
  | 'auth'
  | 'cache'
  | 'database'
  | 'router'
  | 'queue'
  | 'cloud';

export interface NetNode {
  id: string;
  label: string;
  role: NetNodeRole;
  x: number;
  y: number;
  subtitle?: string;
  initialState?: string;
}

export interface NetEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  protocol?: string;
  bidirectional?: boolean;
}

export interface WireFrame {
  l2?: Record<string, string>;
  l3?: Record<string, string>;
  l4?: Record<string, string>;
  l7?: Record<string, string>;
  changedFields?: string[];
}

export interface NodeStateTable {
  title: string;
  rows: Array<{ key: string; value: string; highlight?: boolean }>;
}

export interface NetStep {
  index: number;
  title: string;
  description: string;
  technicalDetail?: string;
  fromId: string;
  toId: string;
  protocol: string;
  osiLayer: string;
  packetLabel: string;
  headers?: Record<string, string>;
  wireFrame?: WireFrame;
  nodeTables?: Record<string, NodeStateTable>;
  payload?: string;
  nodeStates?: Record<string, string>;
  latencyMs?: number;
  status?: 'info' | 'success' | 'warning' | 'error';
}

export interface NetDiagram {
  title: string;
  summary: string;
  sourceKind: 'doc-parser' | 'preset' | 'ai';
  nodes: NetNode[];
  edges: NetEdge[];
  steps: NetStep[];
}

export interface CodeDiagnostic {
  id: string;
  line: number;
  severity: 'error' | 'warning' | 'info';
  source: 'syntax' | 'static' | 'runtime' | 'ai';
  message: string;
  suggestion?: string;
}

export interface CodeAnalysisReport {
  summary: string;
  issues: CodeDiagnostic[];
  fixedCode?: string;
}

export interface AiProviderConfig {
  provider: 'gemini' | 'openai';
  apiKey: string;
  model: string;
  baseUrl?: string;
}

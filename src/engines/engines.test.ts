import { describe, expect, it } from 'vitest';
import { CODE_PRESETS } from '../data/presets';
import { analyzeCodeLocally } from './codeAnalyzer';
import { traceJava } from './javaTracer';
import { traceJavaScript } from './jsTracer';
import {
  applyChaosScenario,
  diagramToMermaid,
  getOsiEncapsulationStack,
  parseDocumentToNetworkDiagram,
} from './networkParser';
import { tracePythonLocal } from './pythonTracer';

describe('Heap-Aware Code Tracers', () => {
  it('traces JavaScript Linked List with heap ListNode instances and pointer refs', () => {
    const preset = CODE_PRESETS.find((p) => p.id === 'js-linked-list')!;
    const res = traceJavaScript(preset.code);
    expect(res.ok).toBe(true);
    expect(res.error).toBeUndefined();
    expect(res.stdout).toContain('New head: 3 -> 2');
    const lastStep = res.steps[res.steps.length - 1];
    const heapValues = Object.values(lastStep.heap);
    expect(heapValues.some((h) => h.typeName === 'ListNode')).toBe(true);
  });

  it('traces JavaScript Two Sum preset with Map heap object', () => {
    const preset = CODE_PRESETS.find((p) => p.id === 'js-two-sum')!;
    const res = traceJavaScript(preset.code);
    expect(res.ok).toBe(true);
    expect(res.stdout).toContain('Indices:');
    expect(res.stdout).toContain('[1,3]');
  });

  it('traces JavaScript QuickSort recursion with call stack frames', () => {
    const preset = CODE_PRESETS.find((p) => p.id === 'js-quicksort')!;
    const res = traceJavaScript(preset.code);
    expect(res.ok).toBe(true);
    const maxDepth = Math.max(...res.steps.map((s) => s.stack.length));
    expect(maxDepth).toBeGreaterThan(2);
    expect(res.stdout).toContain('[1,3,5,7,9]');
  });

  it('traces Python Binary Search offline with heap list and return value', () => {
    const preset = CODE_PRESETS.find((p) => p.id === 'py-binary-search')!;
    const res = tracePythonLocal(preset.code);
    expect(res.ok).toBe(true);
    expect(res.error).toBeUndefined();
    expect(res.stdout).toContain('Found 25 at index 4');
    expect(res.steps.some((s) => s.event === 'return' && s.returnValue?.kind === 'primitive' && s.returnValue.raw === 4)).toBe(true);
  });

  it('traces Python Memoized Fibonacci offline', () => {
    const preset = CODE_PRESETS.find((p) => p.id === 'py-recursion-fib')!;
    const res = tracePythonLocal(preset.code);
    expect(res.ok).toBe(true);
    expect(res.stdout).toContain('fib(5) = 5');
  });

  it('traces Python Linked List, Binary Tree, Graph BFS, 2D DP, and Aliasing offline (GitHub Pages mode)', () => {
    const ll = tracePythonLocal(CODE_PRESETS.find((p) => p.id === 'py-linked-list')!.code);
    expect(ll.error).toBeUndefined();
    expect(ll.stdout).toContain('Reversed head: 30 -> 20');

    const tree = tracePythonLocal(CODE_PRESETS.find((p) => p.id === 'py-binary-tree')!.code);
    expect(tree.error).toBeUndefined();
    expect(tree.stdout).toContain('Tree sum: 59');

    const bfs = tracePythonLocal(CODE_PRESETS.find((p) => p.id === 'py-graph-bfs')!.code);
    expect(bfs.error).toBeUndefined();
    expect(bfs.stdout).toContain("BFS order: ['A', 'B', 'C', 'D', 'E', 'F']");

    const dp = tracePythonLocal(CODE_PRESETS.find((p) => p.id === 'py-dp-matrix')!.code);
    expect(dp.error).toBeUndefined();
    expect(dp.stdout).toContain('Paths to bottom-right: 10');

    const alias = tracePythonLocal(CODE_PRESETS.find((p) => p.id === 'py-aliasing')!.code);
    expect(alias.error).toBeUndefined();
    expect(alias.stdout).toContain('a: [1, 2, 3, 99]');
    expect(alias.stdout).toContain('c: [777, 2, 3]');
  });

  it('traces Java Linked List Reversal with ListNode heap references', () => {
    const preset = CODE_PRESETS.find((p) => p.id === 'java-linked-list')!;
    const res = traceJava(preset.code);
    expect(res.ok).toBe(true);
    expect(res.error).toBeUndefined();
    expect(res.stdout).toContain('New head: 30 -> 20');
  });

  it('traces Java 2D DP Matrix as a heap matrix object', () => {
    const preset = CODE_PRESETS.find((p) => p.id === 'java-dp-grid')!;
    const res = traceJava(preset.code);
    expect(res.ok).toBe(true);
    expect(res.error).toBeUndefined();
    expect(res.stdout).toContain('Unique paths: 10');
    const lastStep = res.steps[res.steps.length - 1];
    expect(Object.values(lastStep.heap).some((h) => h.kind === 'matrix')).toBe(true);
  });

  it('traces Java Array Sort & Stats preset', () => {
    const preset = CODE_PRESETS.find((p) => p.id === 'java-bubble-sort')!;
    const res = traceJava(preset.code);
    expect(res.ok).toBe(true);
    expect(res.stdout).toContain('Sorted: [2,5,9,11,14]');
    expect(res.stdout).toContain('Total: 41');
  });

  it('traces Java OOP Class & ArrayList preset', () => {
    const preset = CODE_PRESETS.find((p) => p.id === 'java-oop-cart')!;
    const res = traceJava(preset.code);
    expect(res.ok).toBe(true);
    expect(res.stdout).toContain('Router -> $120');
    expect(res.stdout).toContain('Checkout total: $135');
  });
});

describe('Network Document Parser', () => {
  it('parses arrow syntax documents into nodes, edges, and packet steps', () => {
    const doc = `# API Auth Flow
Client -> API Gateway: HTTPS POST /login
API Gateway -> Auth Service: Verify credentials
Auth Service -> Postgres DB: SELECT user_hash
Postgres DB -> Auth Service: Return row
Auth Service -> Client: 200 OK JWT`;
    const diagram = parseDocumentToNetworkDiagram(doc);
    expect(diagram.title).toBe('API Auth Flow');
    expect(diagram.nodes.length).toBe(4);
    expect(diagram.steps.length).toBe(5);
    expect(diagram.nodes.find((n) => n.role === 'database')).toBeDefined();
    expect(diagram.steps[0].protocol).toBe('HTTPS');
  });

  it('parses natural language prose steps into animated flows', () => {
    const doc = `1. Browser sends DNS query to Resolver.
2. Resolver forwards request to Authoritative Server.
3. Authoritative Server returns IP address to Browser.`;
    const diagram = parseDocumentToNetworkDiagram(doc);
    expect(diagram.nodes.length).toBe(3);
    expect(diagram.steps.length).toBe(3);
    expect(diagram.steps[0].protocol).toBe('DNS');
  });

  it('parses Docker Compose YAML into service topology', () => {
    const compose = `services:
  api:
    depends_on:
      - redis
      - postgres
  redis:
    image: redis:7
  postgres:
    image: postgres:16`;
    const diagram = parseDocumentToNetworkDiagram(compose);
    expect(diagram.nodes.length).toBe(4);
    expect(diagram.steps.length).toBe(3);
  });

  it('applies chaos failure simulation, OSI stack, and Mermaid export', () => {
    const base = parseDocumentToNetworkDiagram('Client -> Server: HTTPS GET /api');
    const chaos = applyChaosScenario(base, 'packet-loss');
    expect(chaos.steps.some((s) => s.status === 'error')).toBe(true);
    expect(chaos.steps.some((s) => s.status === 'warning')).toBe(true);
    const osi = getOsiEncapsulationStack(base.steps[0]);
    expect(osi.length).toBe(5);
    expect(diagramToMermaid(base)).toContain('sequenceDiagram');
  });
});

describe('Live Code Diagnostics Analyzer', () => {
  it('detects Python missing colon and assignment inside condition', () => {
    const buggyPy = `def test(x)
    if x = 5:
        print(x)`;
    const diags = analyzeCodeLocally(buggyPy, 'python');
    expect(diags.some((d) => d.line === 1 && d.severity === 'error')).toBe(true);
    expect(diags.some((d) => d.line === 2 && d.severity === 'error')).toBe(true);
  });

  it('detects JavaScript syntax errors and assignment inside if condition', () => {
    const buggyJs = `let x = 1;
if (x = 2) {
  console.log(x);
}`;
    const warnDiags = analyzeCodeLocally(buggyJs, 'javascript');
    expect(warnDiags.some((d) => d.line === 2 && d.severity === 'warning')).toBe(true);

    const syntaxJs = `function bad( { return 1; }`;
    const errDiags = analyzeCodeLocally(syntaxJs, 'javascript');
    expect(errDiags.some((d) => d.severity === 'error')).toBe(true);
  });

  it('detects Java missing semicolon and String == warning', () => {
    const buggyJava = `public class Main {
    public static void main(String[] args) {
        String s = "hi"
        if (s == "hi") {
            System.out.println(s);
        }
    }
}`;
    const diags = analyzeCodeLocally(buggyJava, 'java');
    expect(diags.some((d) => d.line === 3 && d.severity === 'error')).toBe(true);
    expect(diags.some((d) => d.line === 4 && d.severity === 'warning')).toBe(true);
  });
});

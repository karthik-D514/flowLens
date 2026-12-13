import type { HeapObject, StackFrame, TraceResult, TraceStep, TraceValue } from '../types';
import {
  buildStaticFlowGraph,
  cloneStack,
  diffFrameLocals,
  diffHeapObjects,
  JsHeapEncoder,
} from './graphUtils';

class ReturnSignal {
  constructor(public value: unknown) {}
}
class BreakSignal {}
class ContinueSignal {}

interface PyStmt {
  line: number;
  indent: number;
  raw: string;
  body?: PyStmt[];
  elseBody?: PyStmt[];
  elifs?: { cond: string; line: number; body: PyStmt[] }[];
}

interface PyScope {
  vars: Record<string, unknown>;
}

const MAX_STEPS = 450;

function parsePythonBlocks(code: string): PyStmt[] {
  const lines = code.split(/\r?\n/);
  const flat: { line: number; indent: number; raw: string }[] = [];

  for (let i = 0; i < lines.length; i++) {
    const lineStr = lines[i];
    const trimmed = lineStr.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = lineStr.search(/\S/);
    flat.push({ line: i + 1, indent, raw: trimmed });
  }

  function parseBlock(idx: number, minIndent: number): [PyStmt[], number] {
    const stmts: PyStmt[] = [];
    while (idx < flat.length) {
      const item = flat[idx];
      if (item.indent < minIndent) break;

      const stmt: PyStmt = { line: item.line, indent: item.indent, raw: item.raw };
      idx++;

      if (item.raw.endsWith(':')) {
        if (idx < flat.length && flat[idx].indent > item.indent) {
          const [body, nextIdx] = parseBlock(idx, flat[idx].indent);
          stmt.body = body;
          idx = nextIdx;
        } else {
          stmt.body = [];
        }

        if (/^if\b/.test(item.raw)) {
          stmt.elifs = [];
          while (idx < flat.length && flat[idx].indent === item.indent && /^elif\b.*:$/.test(flat[idx].raw)) {
            const elifItem = flat[idx++];
            const cond = elifItem.raw.replace(/^elif\s+/, '').replace(/:$/, '').trim();
            let elifBody: PyStmt[] = [];
            if (idx < flat.length && flat[idx].indent > item.indent) {
              const [b, nextIdx] = parseBlock(idx, flat[idx].indent);
              elifBody = b;
              idx = nextIdx;
            }
            stmt.elifs.push({ cond, line: elifItem.line, body: elifBody });
          }
          if (idx < flat.length && flat[idx].indent === item.indent && /^else\s*:$/.test(flat[idx].raw)) {
            idx++;
            if (idx < flat.length && flat[idx].indent > item.indent) {
              const [b, nextIdx] = parseBlock(idx, flat[idx].indent);
              stmt.elseBody = b;
              idx = nextIdx;
            } else {
              stmt.elseBody = [];
            }
          }
        }
      }
      stmts.push(stmt);
    }
    return [stmts, idx];
  }

  return parseBlock(0, 0)[0];
}

function tokenizePyExpr(expr: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if ((ch === 'f' || ch === 'F') && (expr[i + 1] === '"' || expr[i + 1] === "'")) {
      const q = expr[i + 1];
      let j = i + 2;
      while (j < expr.length && expr[j] !== q) {
        if (expr[j] === '\\') j++;
        j++;
      }
      tokens.push(expr.slice(i, j + 1));
      i = j + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const q = ch;
      let j = i + 1;
      while (j < expr.length && expr[j] !== q) {
        if (expr[j] === '\\') j++;
        j++;
      }
      tokens.push(expr.slice(i, j + 1));
      i = j + 1;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let j = i;
      while (j < expr.length && /[0-9.]/.test(expr[j])) j++;
      tokens.push(expr.slice(i, j));
      i = j;
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let j = i;
      while (j < expr.length && /[a-zA-Z0-9_]/.test(expr[j])) j++;
      tokens.push(expr.slice(i, j));
      i = j;
      continue;
    }
    const two = expr.slice(i, i + 2);
    if (['**', '//', '==', '!=', '<=', '>=', '+=', '-=', '*=', '/='].includes(two)) {
      tokens.push(two);
      i += 2;
      continue;
    }
    tokens.push(ch);
    i++;
  }
  return tokens;
}

function splitTopLevel(str: string, sep = ','): string[] {
  const parts: string[] = [];
  let cur = '';
  let depth = 0;
  let inQuote: string | null = null;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inQuote) {
      cur += ch;
      if (ch === '\\' && i + 1 < str.length) {
        cur += str[++i];
      } else if (ch === inQuote) {
        inQuote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      cur += ch;
    } else if ('([{'.includes(ch)) {
      depth++;
      cur += ch;
    } else if (')]}'.includes(ch)) {
      depth--;
      cur += ch;
    } else if (ch === sep && depth === 0) {
      parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim() !== '') parts.push(cur.trim());
  return parts;
}

export function tracePythonLocal(code: string): TraceResult {
  const graphData = buildStaticFlowGraph(code, 'python');
  const graph = { nodes: graphData.nodes, edges: graphData.edges };
  const encoder = new JsHeapEncoder();
  const steps: TraceStep[] = [];
  const stdoutLines: string[] = [];
  const globalScope: PyScope = { vars: {} };
  const functions = new Map<string, { params: string[]; body: PyStmt[]; line: number }>();
  const callStack: { id: string; name: string; line: number; scope: PyScope; isGlobal?: boolean }[] = [
    { id: 'f_global', name: 'Global frame', line: 1, scope: globalScope, isGlobal: true },
  ];
  let frameCounter = 1;
  const prevSnapshots = new Map<string, Record<string, TraceValue>>();
  let prevHeap: Record<string, HeapObject> = {};

  const getStdout = () => stdoutLines.join('\n');

  const encodeState = (returnFrameId?: string, returnVal?: unknown) => {
    const heap: Record<string, HeapObject> = {};
    const seen = new Set<string>();
    const frames: StackFrame[] = callStack.map((f) => {
      const locals: Record<string, TraceValue> = {};
      for (const [k, v] of Object.entries(f.scope.vars)) {
        if (typeof v === 'function') continue;
        locals[k] = encoder.encodeValue(v, heap, seen);
      }
      const fr: StackFrame = {
        id: f.id,
        name: f.name,
        line: f.line,
        isGlobal: f.isGlobal,
        locals,
      };
      if (returnFrameId && f.id === returnFrameId) {
        fr.returnValue = encoder.encodeValue(returnVal, heap, seen);
      }
      return fr;
    });
    return { frames, heap };
  };

  const recordStep = (line: number, event: TraceStep['event'], description: string, returnVal?: unknown) => {
    if (steps.length >= MAX_STEPS) {
      throw new Error(`Step limit reached (${MAX_STEPS} steps)`);
    }
    const top = callStack[callStack.length - 1];
    top.line = line;
    const { frames, heap } = encodeState(event === 'return' ? top.id : undefined, returnVal);
    const topLocals = frames[frames.length - 1]?.locals ?? {};
    const prev = prevSnapshots.get(top.id) ?? {};
    const changedVars = diffFrameLocals(prev, topLocals);
    prevSnapshots.set(top.id, JSON.parse(JSON.stringify(topLocals)));
    const mutatedHeapIds = diffHeapObjects(prevHeap, heap);
    prevHeap = JSON.parse(JSON.stringify(heap)) as Record<string, HeapObject>;

    steps.push({
      index: steps.length,
      line,
      event,
      functionName: top.name,
      description,
      changedVars,
      mutatedHeapIds,
      stack: cloneStack(frames),
      heap,
      stdout: getStdout(),
      returnValue: event === 'return' ? frames[frames.length - 1]?.returnValue : undefined,
      graphNodeId: graphData.lineToNodeId.get(line),
    });
  };

  const pyStr = (v: unknown): string => {
    if (v === null) return 'None';
    if (v === true) return 'True';
    if (v === false) return 'False';
    if (Array.isArray(v)) return `[${v.map((x) => (typeof x === 'string' ? `'${x}'` : pyStr(x))).join(', ')}]`;
    if (typeof v === 'object') return JSON.stringify(v);
    return String(v);
  };

  const pyTruthy = (v: unknown): boolean => {
    if (v === null || v === false || v === 0 || v === '') return false;
    if (Array.isArray(v)) return v.length > 0;
    if (typeof v === 'object') return Object.keys(v as object).length > 0;
    return Boolean(v);
  };

  const resolveVar = (scope: PyScope, name: string): unknown => {
    if (Object.prototype.hasOwnProperty.call(scope.vars, name)) return scope.vars[name];
    if (Object.prototype.hasOwnProperty.call(globalScope.vars, name)) return globalScope.vars[name];
    if (name === 'True') return true;
    if (name === 'False') return false;
    if (name === 'None') return null;
    if (functions.has(name)) {
      return (...args: unknown[]) => callPyFunction(name, args);
    }
    throw new Error(`NameError: name '${name}' is not defined`);
  };

  const callPyFunction = (name: string, args: unknown[]): unknown => {
    if (name === 'print') {
      stdoutLines.push(args.map((a) => pyStr(a)).join(' '));
      return null;
    }
    if (name === 'len') {
      const a = args[0];
      if (typeof a === 'string' || Array.isArray(a)) return a.length;
      if (a && typeof a === 'object') return Object.keys(a).length;
      throw new Error('TypeError: object has no len()');
    }
    if (name === 'range') {
      let start = 0;
      let stop = 0;
      let step = 1;
      if (args.length === 1) stop = Number(args[0]);
      else if (args.length === 2) {
        start = Number(args[0]);
        stop = Number(args[1]);
      } else if (args.length >= 3) {
        start = Number(args[0]);
        stop = Number(args[1]);
        step = Number(args[2]);
      }
      const res: number[] = [];
      if (step > 0) for (let i = start; i < stop; i += step) res.push(i);
      else if (step < 0) for (let i = start; i > stop; i += step) res.push(i);
      return res;
    }
    if (name === 'enumerate') {
      const arr = args[0] as unknown[];
      const start = args[1] !== undefined ? Number(args[1]) : 0;
      return arr.map((v, i) => [i + start, v]);
    }
    if (name === 'sum') return (args[0] as number[]).reduce((a, b) => a + b, 0);
    if (name === 'min') return Array.isArray(args[0]) ? Math.min(...(args[0] as number[])) : Math.min(...(args as number[]));
    if (name === 'max') return Array.isArray(args[0]) ? Math.max(...(args[0] as number[])) : Math.max(...(args as number[]));
    if (name === 'abs') return Math.abs(Number(args[0]));
    if (name === 'int') return parseInt(String(args[0]), 10);
    if (name === 'float') return parseFloat(String(args[0]));
    if (name === 'str') return pyStr(args[0]);
    if (name === 'bool') return pyTruthy(args[0]);
    if (name === 'sorted') return [...(args[0] as unknown[])].sort((a: any, b: any) => (a < b ? -1 : a > b ? 1 : 0));
    if (name === 'list') return [...(args[0] as unknown[])];
    if (name === 'dict') return {};
    if (name === 'zip') {
      const a = args[0] as unknown[];
      const b = args[1] as unknown[];
      const n = Math.min(a.length, b.length);
      return Array.from({ length: n }, (_, i) => [a[i], b[i]]);
    }

    const fn = functions.get(name);
    if (!fn) throw new Error(`NameError: function '${name}' is not defined`);

    const fnScope: PyScope = { vars: {} };
    fn.params.forEach((p, idx) => {
      fnScope.vars[p] = args[idx] !== undefined ? args[idx] : null;
    });
    const fid = `f_${frameCounter++}`;
    callStack.push({ id: fid, name, line: fn.line, scope: fnScope });
    recordStep(fn.line, 'call', `Enter ${name}(${args.map((a) => pyStr(a)).join(', ')})`);

    let ret: unknown = null;
    try {
      execPyBlock(fn.body, fnScope);
    } catch (sig) {
      if (sig instanceof ReturnSignal) {
        ret = sig.value;
      } else {
        callStack.pop();
        throw sig;
      }
    }
    callStack.pop();
    return ret;
  };

  const evalPyExpr = (rawExpr: string, scope: PyScope): any => {
    const tokens = tokenizePyExpr(rawExpr);
    let pos = 0;
    const peek = () => tokens[pos];
    const next = () => tokens[pos++];

    const parseOr = (): any => {
      let left = parseAnd();
      while (peek() === 'or') {
        next();
        const right = parseAnd();
        left = pyTruthy(left) ? left : right;
      }
      return left;
    };

    const parseAnd = (): any => {
      let left = parseNot();
      while (peek() === 'and') {
        next();
        const right = parseNot();
        left = pyTruthy(left) ? right : left;
      }
      return left;
    };

    const parseNot = (): any => {
      if (peek() === 'not') {
        next();
        return !pyTruthy(parseNot());
      }
      return parseCmp();
    };

    const parseCmp = (): any => {
      let left = parseAdd();
      while (['==', '!=', '<', '<=', '>', '>=', 'in', 'not'].includes(peek() || '')) {
        let op = next();
        if (op === 'not' && peek() === 'in') {
          next();
          op = 'not in';
        }
        const right = parseAdd();
        switch (op) {
          case '==': left = JSON.stringify(left) === JSON.stringify(right); break;
          case '!=': left = JSON.stringify(left) !== JSON.stringify(right); break;
          case '<': left = left < right; break;
          case '<=': left = left <= right; break;
          case '>': left = left > right; break;
          case '>=': left = left >= right; break;
          case 'in':
            left = Array.isArray(right)
              ? right.includes(left)
              : typeof right === 'string'
                ? right.includes(String(left))
                : right && typeof right === 'object'
                  ? Object.prototype.hasOwnProperty.call(right, String(left))
                  : false;
            break;
          case 'not in':
            left = Array.isArray(right)
              ? !right.includes(left)
              : typeof right === 'string'
                ? !right.includes(String(left))
                : !(right && typeof right === 'object' && Object.prototype.hasOwnProperty.call(right, String(left)));
            break;
        }
      }
      return left;
    };

    const parseAdd = (): any => {
      let left = parseMul();
      while (peek() === '+' || peek() === '-') {
        const op = next();
        const right = parseMul();
        if (op === '+') {
          left = Array.isArray(left) && Array.isArray(right) ? [...left, ...right] : left + right;
        } else {
          left = left - right;
        }
      }
      return left;
    };

    const parseMul = (): any => {
      let left = parsePow();
      while (['*', '/', '//', '%'].includes(peek() || '')) {
        const op = next();
        const right = parsePow();
        if (op === '*') {
          left = typeof left === 'string' && typeof right === 'number'
            ? left.repeat(right)
            : Array.isArray(left) && typeof right === 'number'
              ? Array.from({ length: right }, () => left).flat()
              : left * right;
        } else if (op === '/') left = left / right;
        else if (op === '//') left = Math.floor(left / right);
        else left = ((left % right) + right) % right;
      }
      return left;
    };

    const parsePow = (): any => {
      const base = parseUnary();
      if (peek() === '**') {
        next();
        return base ** parsePow();
      }
      return base;
    };

    const parseUnary = (): any => {
      if (peek() === '-') {
        next();
        return -parseUnary();
      }
      if (peek() === '+') {
        next();
        return +parseUnary();
      }
      return parsePostfix();
    };

    const parsePostfix = (): any => {
      let obj = parsePrimary();
      while (peek() === '(' || peek() === '[' || peek() === '.') {
        if (peek() === '(') {
          next();
          const args: unknown[] = [];
          while (peek() && peek() !== ')') {
            args.push(parseOr());
            if (peek() === ',') next();
          }
          next(); // ')'
          if (typeof obj === 'function') obj = obj(...args);
          else throw new Error('TypeError: object is not callable');
        } else if (peek() === '[') {
          next();
          let hasColon = false;
          let start: any = undefined;
          let end: any = undefined;
          if (peek() !== ':') start = parseOr();
          if (peek() === ':') {
            hasColon = true;
            next();
            if (peek() !== ']') end = parseOr();
          }
          next(); // ']'
          if (hasColon) {
            obj = (obj as string | unknown[]).slice(start ?? 0, end);
          } else {
            if (Array.isArray(obj) || typeof obj === 'string') {
              const idx = Number(start) < 0 ? obj.length + Number(start) : Number(start);
              obj = obj[idx];
            } else {
              obj = obj[String(start)];
            }
          }
        } else if (peek() === '.') {
          next();
          const prop = next();
          if (Array.isArray(obj)) {
            if (prop === 'append') obj = (v: unknown) => { obj.push(v); return null; };
            else if (prop === 'pop') obj = (i?: number) => (i === undefined ? obj.pop() : obj.splice(i, 1)[0]);
            else if (prop === 'sort') obj = () => { obj.sort((a: any, b: any) => (a < b ? -1 : a > b ? 1 : 0)); return null; };
            else if (prop === 'reverse') obj = () => { obj.reverse(); return null; };
          } else if (typeof obj === 'string') {
            if (prop === 'upper') obj = () => obj.toUpperCase();
            else if (prop === 'lower') obj = () => obj.toLowerCase();
            else if (prop === 'strip') obj = () => obj.trim();
            else if (prop === 'split') obj = (s?: string) => (s ? obj.split(s) : obj.trim().split(/\s+/));
            else if (prop === 'join') obj = (arr: unknown[]) => arr.map((x) => pyStr(x)).join(obj);
          } else if (obj && typeof obj === 'object') {
            if (prop === 'get') obj = (k: string, d: unknown = null) => (k in obj ? obj[k] : d);
            else if (prop === 'keys') obj = () => Object.keys(obj);
            else if (prop === 'values') obj = () => Object.values(obj);
            else if (prop === 'items') obj = () => Object.entries(obj);
            else obj = obj[prop];
          }
        }
      }
      return obj;
    };

    const parsePrimary = (): any => {
      const t = next();
      if (!t) return null;
      if (t === '(') {
        const items: unknown[] = [];
        let isTuple = false;
        while (peek() && peek() !== ')') {
          items.push(parseOr());
          if (peek() === ',') {
            isTuple = true;
            next();
          }
        }
        next(); // ')'
        return isTuple ? items : items[0];
      }
      if (t === '[') {
        const items: unknown[] = [];
        while (peek() && peek() !== ']') {
          items.push(parseOr());
          if (peek() === ',') next();
        }
        next(); // ']'
        return items;
      }
      if (t === '{') {
        const dict: Record<string, unknown> = {};
        while (peek() && peek() !== '}') {
          const k = parseOr();
          if (peek() === ':') next();
          const v = parseOr();
          dict[String(k)] = v;
          if (peek() === ',') next();
        }
        next(); // '}'
        return dict;
      }
      if (/^[fF]['"]/.test(t)) {
        const inner = t.slice(2, -1);
        return inner.replace(/\{([^}]+)\}/g, (_, codePart) => pyStr(evalPyExpr(codePart, scope)));
      }
      if (t.startsWith('"') || t.startsWith("'")) {
        return t.slice(1, -1).replace(/\\n/g, '\n').replace(/\\t/g, '\t');
      }
      if (/^[0-9]/.test(t)) {
        return t.includes('.') ? parseFloat(t) : parseInt(t, 10);
      }
      if (['print', 'len', 'range', 'enumerate', 'sum', 'min', 'max', 'abs', 'int', 'float', 'str', 'bool', 'sorted', 'list', 'dict', 'zip'].includes(t)) {
        return (...args: unknown[]) => callPyFunction(t, args);
      }
      return resolveVar(scope, t);
    };

    const first = parseOr();
    if (peek() === 'if') {
      next();
      const cond = parseOr();
      if (peek() === 'else') next();
      const alt = parseOr();
      return pyTruthy(cond) ? first : alt;
    }
    return first;
  };

  const assignTarget = (lhs: string, value: unknown, scope: PyScope) => {
    if (lhs.includes('[') && lhs.endsWith(']')) {
      const bracketIdx = lhs.indexOf('[');
      const targetName = lhs.slice(0, bracketIdx).trim();
      const keyExpr = lhs.slice(bracketIdx + 1, -1).trim();
      const targetObj = resolveVar(scope, targetName) as any;
      const key = evalPyExpr(keyExpr, scope);
      if (Array.isArray(targetObj)) {
        const idx = Number(key) < 0 ? targetObj.length + Number(key) : Number(key);
        targetObj[idx] = value;
      } else if (targetObj && typeof targetObj === 'object') {
        targetObj[String(key)] = value;
      }
      return;
    }
    const targets = splitTopLevel(lhs);
    if (targets.length > 1 && Array.isArray(value)) {
      targets.forEach((t, i) => {
        scope.vars[t.trim()] = value[i];
      });
      return;
    }
    scope.vars[lhs.trim()] = value;
  };

  const execPyBlock = (stmts: PyStmt[], scope: PyScope) => {
    for (const stmt of stmts) {
      const raw = stmt.raw;

      if (/^def\s+([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*:/.test(raw)) {
        const m = raw.match(/^def\s+([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*:/);
        if (m) {
          const fnName = m[1];
          const params = m[2].trim() ? m[2].split(',').map((p) => p.trim().split('=')[0].trim()) : [];
          functions.set(fnName, { params, body: stmt.body || [], line: stmt.line });
          recordStep(stmt.line, 'line', `Define function ${fnName}(${params.join(', ')})`);
        }
        continue;
      }

      if (/^return\b/.test(raw)) {
        const expr = raw.replace(/^return\s*/, '').trim();
        const val = expr ? evalPyExpr(expr, scope) : null;
        const fnName = callStack[callStack.length - 1]?.name ?? 'Global frame';
        recordStep(stmt.line, 'return', `Return ${pyStr(val)} from ${fnName}()`, val);
        throw new ReturnSignal(val);
      }

      if (raw === 'break') {
        recordStep(stmt.line, 'branch', `Break loop on line ${stmt.line}`);
        throw new BreakSignal();
      }
      if (raw === 'continue') {
        recordStep(stmt.line, 'branch', `Continue loop on line ${stmt.line}`);
        throw new ContinueSignal();
      }
      if (raw === 'pass') {
        recordStep(stmt.line, 'line', `Pass on line ${stmt.line}`);
        continue;
      }

      if (/^if\b.*:$/.test(raw)) {
        const condExpr = raw.replace(/^if\s+/, '').replace(/:$/, '').trim();
        const condVal = pyTruthy(evalPyExpr(condExpr, scope));
        recordStep(stmt.line, 'branch', `if ${condExpr} -> ${condVal ? 'True' : 'False'}`);
        if (condVal) {
          execPyBlock(stmt.body || [], scope);
        } else {
          let matched = false;
          for (const el of stmt.elifs || []) {
            const elVal = pyTruthy(evalPyExpr(el.cond, scope));
            recordStep(el.line, 'branch', `elif ${el.cond} -> ${elVal ? 'True' : 'False'}`);
            if (elVal) {
              execPyBlock(el.body, scope);
              matched = true;
              break;
            }
          }
          if (!matched && stmt.elseBody) {
            execPyBlock(stmt.elseBody, scope);
          }
        }
        continue;
      }

      if (/^while\b.*:$/.test(raw)) {
        const condExpr = raw.replace(/^while\s+/, '').replace(/:$/, '').trim();
        while (pyTruthy(evalPyExpr(condExpr, scope))) {
          recordStep(stmt.line, 'loop', `while ${condExpr} -> True`);
          try {
            execPyBlock(stmt.body || [], scope);
          } catch (sig) {
            if (sig instanceof BreakSignal) break;
            if (sig instanceof ContinueSignal) continue;
            throw sig;
          }
        }
        recordStep(stmt.line, 'loop', `while ${condExpr} exited`);
        continue;
      }

      if (/^for\b.*:$/.test(raw)) {
        const m = raw.match(/^for\s+(.+?)\s+in\s+(.+):$/);
        if (m) {
          const target = m[1].trim();
          const iterable = evalPyExpr(m[2].trim(), scope);
          for (const item of iterable) {
            assignTarget(target, item, scope);
            recordStep(stmt.line, 'loop', `for ${target} = ${pyStr(item)}`);
            try {
              execPyBlock(stmt.body || [], scope);
            } catch (sig) {
              if (sig instanceof BreakSignal) break;
              if (sig instanceof ContinueSignal) continue;
              throw sig;
            }
          }
        }
        continue;
      }

      const augMatch = raw.match(/^(.+?)\s*(\+=|-=|\*=|\/=|\/\/=|%=)\s*(.+)$/);
      if (augMatch) {
        const [, lhs, op, rhs] = augMatch;
        const curr = evalPyExpr(lhs.trim(), scope);
        const val = evalPyExpr(rhs.trim(), scope);
        let nextVal = curr;
        if (op === '+=') nextVal = Array.isArray(curr) && Array.isArray(val) ? [...curr, ...val] : curr + val;
        else if (op === '-=') nextVal = curr - val;
        else if (op === '*=') nextVal = curr * val;
        else if (op === '/=') nextVal = curr / val;
        else if (op === '//=') nextVal = Math.floor(curr / val);
        else if (op === '%=') nextVal = curr % val;
        assignTarget(lhs.trim(), nextVal, scope);
        recordStep(stmt.line, 'line', `Update ${lhs.trim()} ${op} ${pyStr(val)} -> ${pyStr(nextVal)}`);
        continue;
      }

      const assignIdx = (() => {
        let depth = 0;
        let inQ: string | null = null;
        for (let i = 0; i < raw.length; i++) {
          const ch = raw[i];
          if (inQ) {
            if (ch === '\\') i++;
            else if (ch === inQ) inQ = null;
            continue;
          }
          if (ch === '"' || ch === "'") inQ = ch;
          else if ('([{'.includes(ch)) depth++;
          else if (')]}'.includes(ch)) depth--;
          else if (ch === '=' && depth === 0) {
            const prev = raw[i - 1];
            const nextCh = raw[i + 1];
            if (!['=', '!', '<', '>'].includes(prev) && nextCh !== '=') {
              return i;
            }
          }
        }
        return -1;
      })();

      if (assignIdx !== -1) {
        const lhs = raw.slice(0, assignIdx).trim();
        const rhs = raw.slice(assignIdx + 1).trim();
        const rhsParts = splitTopLevel(rhs);
        const val = rhsParts.length > 1 && !rhs.startsWith('[') && !rhs.startsWith('{') && !rhs.startsWith('(')
          ? rhsParts.map((p) => evalPyExpr(p, scope))
          : evalPyExpr(rhs, scope);
        assignTarget(lhs, val, scope);
        recordStep(stmt.line, 'line', `Assign ${lhs} = ${pyStr(val)}`);
        continue;
      }

      evalPyExpr(raw, scope);
      recordStep(stmt.line, 'line', `Execute: ${raw}`);
    }
  };

  let runtimeError: string | undefined;
  try {
    const ast = parsePythonBlocks(code);
    execPyBlock(ast, globalScope);
  } catch (err) {
    if (!(err instanceof ReturnSignal)) {
      runtimeError = err instanceof Error ? err.message : String(err);
      const lastLine = steps[steps.length - 1]?.line ?? 1;
      const { frames, heap } = encodeState();
      steps.push({
        index: steps.length,
        line: lastLine,
        event: 'exception',
        functionName: callStack[callStack.length - 1]?.name ?? 'Global frame',
        description: `Error: ${runtimeError}`,
        changedVars: [],
        mutatedHeapIds: [],
        stack: cloneStack(frames),
        heap,
        stdout: getStdout(),
        graphNodeId: graphData.lineToNodeId.get(lastLine),
      });
    }
  }

  return {
    ok: !runtimeError || steps.length > 0,
    engineLabel: 'Python Local AST Stepper (Offline)',
    error: runtimeError,
    steps,
    stdout: getStdout(),
    graph,
  };
}

export async function tracePython(code: string): Promise<TraceResult> {
  const graphData = buildStaticFlowGraph(code, 'python');
  const graph = { nodes: graphData.nodes, edges: graphData.edges };

  try {
    const resp = await fetch('/api/trace-python', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    if (resp.ok) {
      const data = (await resp.json()) as {
        ok: boolean;
        fallback?: boolean;
        error?: string;
        steps?: Array<Omit<TraceStep, 'graphNodeId'>>;
        stdout?: string;
      };
      if (!data.fallback && Array.isArray(data.steps)) {
        return {
          ok: data.ok,
          engineLabel: 'Python 3 sys.settrace (Live Runtime)',
          error: data.error,
          stdout: data.stdout ?? '',
          graph,
          steps: data.steps.map((s) => ({
            ...s,
            graphNodeId: graphData.lineToNodeId.get(s.line),
          })),
        };
      }
    }
  } catch {
    // Fall back to offline TS Python interpreter
  }

  return tracePythonLocal(code);
}

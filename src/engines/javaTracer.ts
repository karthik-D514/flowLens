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

interface JavaToken {
  type: 'ident' | 'number' | 'string' | 'char' | 'op' | 'punct';
  value: string;
  line: number;
}

interface JavaScope {
  vars: Record<string, unknown>;
  parent: JavaScope | null;
}

interface JavaMethod {
  name: string;
  params: string[];
  body: JavaStmt[];
  line: number;
  isStatic: boolean;
}

interface JavaClass {
  name: string;
  fields: { name: string; initTokens?: JavaToken[] }[];
  methods: Map<string, JavaMethod>;
  constructorMethod?: JavaMethod;
}

type JavaStmt =
  | { kind: 'block'; line: number; stmts: JavaStmt[] }
  | { kind: 'var'; line: number; name: string; initTokens?: JavaToken[] }
  | { kind: 'if'; line: number; condTokens: JavaToken[]; thenBranch: JavaStmt; elseBranch?: JavaStmt }
  | { kind: 'while'; line: number; condTokens: JavaToken[]; body: JavaStmt }
  | { kind: 'for'; line: number; init?: JavaStmt; condTokens?: JavaToken[]; updateTokens?: JavaToken[]; body: JavaStmt }
  | { kind: 'foreach'; line: number; itemName: string; iterTokens: JavaToken[]; body: JavaStmt }
  | { kind: 'return'; line: number; exprTokens?: JavaToken[] }
  | { kind: 'break'; line: number }
  | { kind: 'continue'; line: number }
  | { kind: 'expr'; line: number; tokens: JavaToken[] };

const MAX_STEPS = 400;

function tokenizeJava(code: string): JavaToken[] {
  const tokens: JavaToken[] = [];
  let i = 0;
  let line = 1;

  while (i < code.length) {
    const ch = code[i];
    if (ch === '\n') {
      line++;
      i++;
      continue;
    }
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '/' && code[i + 1] === '/') {
      while (i < code.length && code[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && code[i + 1] === '*') {
      i += 2;
      while (i < code.length && !(code[i] === '*' && code[i + 1] === '/')) {
        if (code[i] === '\n') line++;
        i++;
      }
      i += 2;
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      let val = '';
      while (j < code.length && code[j] !== '"') {
        if (code[j] === '\\' && j + 1 < code.length) {
          const esc = code[j + 1];
          val += esc === 'n' ? '\n' : esc === 't' ? '\t' : esc;
          j += 2;
        } else {
          val += code[j++];
        }
      }
      tokens.push({ type: 'string', value: val, line });
      i = j + 1;
      continue;
    }
    if (ch === "'") {
      let j = i + 1;
      let val = '';
      if (code[j] === '\\') {
        val = code[j + 1];
        j += 2;
      } else {
        val = code[j++];
      }
      if (code[j] === "'") j++;
      tokens.push({ type: 'char', value: val, line });
      i = j;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let j = i;
      while (j < code.length && /[0-9._fFdDlL]/.test(code[j])) j++;
      tokens.push({ type: 'number', value: code.slice(i, j).replace(/[fFdDlL_]$/, ''), line });
      i = j;
      continue;
    }
    if (/[a-zA-Z_$]/.test(ch)) {
      let j = i;
      while (j < code.length && /[a-zA-Z0-9_$]/.test(code[j])) j++;
      tokens.push({ type: 'ident', value: code.slice(i, j), line });
      i = j;
      continue;
    }
    const two = code.slice(i, i + 2);
    if (['++', '--', '==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/=', '%='].includes(two)) {
      tokens.push({ type: 'op', value: two, line });
      i += 2;
      continue;
    }
    if ('+-*/%<>=!&|^~?:'.includes(ch)) {
      tokens.push({ type: 'op', value: ch, line });
      i++;
      continue;
    }
    if ('(){}[];,.'.includes(ch)) {
      tokens.push({ type: 'punct', value: ch, line });
      i++;
      continue;
    }
    i++;
  }
  return tokens;
}

const JAVA_TYPE_KEYWORDS = new Set([
  'int', 'double', 'float', 'long', 'short', 'byte', 'boolean', 'char', 'String', 'var',
  'ArrayList', 'HashMap', 'List', 'Map', 'Set', 'HashSet', 'Object', 'void',
]);

const MODIFIERS = new Set(['public', 'private', 'protected', 'static', 'final', 'abstract', 'synchronized']);

export function traceJava(code: string): TraceResult {
  const graphData = buildStaticFlowGraph(code, 'java');
  const graph = { nodes: graphData.nodes, edges: graphData.edges };
  const tokens = tokenizeJava(code);
  let pos = 0;
  const peek = (offset = 0) => tokens[pos + offset];
  const next = () => tokens[pos++];

  const skipGenerics = () => {
    if (peek()?.value === '<') {
      let depth = 0;
      do {
        const t = next();
        if (t?.value === '<') depth++;
        else if (t?.value === '>') depth--;
      } while (pos < tokens.length && depth > 0);
    }
  };

  const skipTypeBrackets = () => {
    while (peek()?.value === '[') {
      next();
      if (peek()?.value === ']') next();
    }
  };

  const collectUntil = (stops: string[]): JavaToken[] => {
    const out: JavaToken[] = [];
    let paren = 0;
    let brace = 0;
    let bracket = 0;
    while (pos < tokens.length) {
      const t = peek()!;
      if (paren === 0 && brace === 0 && bracket === 0 && stops.includes(t.value)) {
        break;
      }
      if (t.value === '(') paren++;
      else if (t.value === ')') paren--;
      else if (t.value === '{') brace++;
      else if (t.value === '}') brace--;
      else if (t.value === '[') bracket++;
      else if (t.value === ']') bracket--;
      out.push(next());
    }
    return out;
  };

  const parseStmt = (): JavaStmt => {
    const t = peek()!;
    const line = t.line;

    if (t.value === '{') {
      next();
      const stmts: JavaStmt[] = [];
      while (peek() && peek()!.value !== '}') {
        stmts.push(parseStmt());
      }
      if (peek()?.value === '}') next();
      return { kind: 'block', line, stmts };
    }

    if (t.value === 'if') {
      next();
      next(); // '('
      const condTokens = collectUntil([')']);
      next(); // ')'
      const thenBranch = parseStmt();
      let elseBranch: JavaStmt | undefined;
      if (peek()?.value === 'else') {
        next();
        elseBranch = parseStmt();
      }
      return { kind: 'if', line, condTokens, thenBranch, elseBranch };
    }

    if (t.value === 'while') {
      next();
      next(); // '('
      const condTokens = collectUntil([')']);
      next(); // ')'
      const body = parseStmt();
      return { kind: 'while', line, condTokens, body };
    }

    if (t.value === 'for') {
      next();
      next(); // '('
      const headerStart = pos;
      const headerTokens = collectUntil([')']);
      next(); // ')'

      // Check enhanced for: Type name : iterable
      const colonIdx = headerTokens.findIndex((x) => x.value === ':');
      if (colonIdx !== -1) {
        const leftPart = headerTokens.slice(0, colonIdx);
        const itemName = leftPart[leftPart.length - 1].value;
        const iterTokens = headerTokens.slice(colonIdx + 1);
        const body = parseStmt();
        return { kind: 'foreach', line, itemName, iterTokens, body };
      }

      // Standard for: split on top-level ';'
      const savedPos = pos;
      pos = headerStart;
      const initTokens = collectUntil([';']);
      if (peek()?.value === ';') next();
      const condTokens = collectUntil([';']);
      if (peek()?.value === ';') next();
      const updateTokens = collectUntil([')']);
      pos = savedPos;

      let initStmt: JavaStmt | undefined;
      if (initTokens.length > 0) {
        const saved = [...tokens];
        // Parse mini var or expr
        if (JAVA_TYPE_KEYWORDS.has(initTokens[0].value) || initTokens[1]?.type === 'ident') {
          let k = 1;
          if (initTokens[k]?.value === '<') {
            let d = 0;
            do {
              if (initTokens[k].value === '<') d++;
              else if (initTokens[k].value === '>') d--;
              k++;
            } while (k < initTokens.length && d > 0);
          }
          while (initTokens[k]?.value === '[' || initTokens[k]?.value === ']') k++;
          const varName = initTokens[k]?.value ?? 'i';
          const eqIdx = initTokens.findIndex((x) => x.value === '=');
          initStmt = {
            kind: 'var',
            line,
            name: varName,
            initTokens: eqIdx !== -1 ? initTokens.slice(eqIdx + 1) : undefined,
          };
        } else {
          initStmt = { kind: 'expr', line, tokens: initTokens };
        }
        void saved;
      }

      const body = parseStmt();
      return {
        kind: 'for',
        line,
        init: initStmt,
        condTokens: condTokens.length ? condTokens : undefined,
        updateTokens: updateTokens.length ? updateTokens : undefined,
        body,
      };
    }

    if (t.value === 'return') {
      next();
      const exprTokens = collectUntil([';']);
      if (peek()?.value === ';') next();
      return { kind: 'return', line, exprTokens: exprTokens.length ? exprTokens : undefined };
    }

    if (t.value === 'break') {
      next();
      if (peek()?.value === ';') next();
      return { kind: 'break', line };
    }

    if (t.value === 'continue') {
      next();
      if (peek()?.value === ';') next();
      return { kind: 'continue', line };
    }

    // Variable declaration heuristic: Type [<...>] ([])* ident (= expr)?;
    const isVarDecl = (() => {
      if (t.value === 'final') return true;
      if (t.type !== 'ident') return false;
      let look = 1;
      if (peek(look)?.value === '<') {
        let d = 0;
        do {
          if (peek(look)?.value === '<') d++;
          else if (peek(look)?.value === '>') d--;
          look++;
        } while (peek(look) && d > 0);
      }
      while (peek(look)?.value === '[' || peek(look)?.value === ']') look++;
      return peek(look)?.type === 'ident' && (JAVA_TYPE_KEYWORDS.has(t.value) || /^[A-Z]/.test(t.value));
    })();

    if (isVarDecl) {
      if (peek()?.value === 'final') next();
      next(); // type
      skipGenerics();
      skipTypeBrackets();
      const nameTok = next();
      skipTypeBrackets();
      let initTokens: JavaToken[] | undefined;
      if (peek()?.value === '=') {
        next();
        initTokens = collectUntil([';']);
      }
      if (peek()?.value === ';') next();
      return { kind: 'var', line, name: nameTok.value, initTokens };
    }

    const exprTokens = collectUntil([';']);
    if (peek()?.value === ';') next();
    return { kind: 'expr', line, tokens: exprTokens };
  };

  // Parse top-level classes and/or loose methods/statements
  const classes = new Map<string, JavaClass>();
  const looseMethods = new Map<string, JavaMethod>();
  const topStatements: JavaStmt[] = [];

  const parseClassDecl = () => {
    while (peek() && MODIFIERS.has(peek()!.value)) next();
    next(); // 'class'
    const className = next().value;
    next(); // '{'
    const cls: JavaClass = { name: className, fields: [], methods: new Map() };

    while (peek() && peek()!.value !== '}') {
      const memberLine = peek()!.line;
      let isStatic = false;
      let modLook = 0;
      while (peek(modLook) && MODIFIERS.has(peek(modLook)!.value)) modLook++;
      if (peek(modLook)?.value === 'class') {
        parseClassDecl();
        continue;
      }

      while (peek() && MODIFIERS.has(peek()!.value)) {
        if (peek()!.value === 'static') isStatic = true;
        next();
      }
      // Constructor
      if (peek()?.value === className && peek(1)?.value === '(') {
        next(); // name
        next(); // '('
        const params: string[] = [];
        while (peek() && peek()!.value !== ')') {
          next(); // param type
          skipGenerics();
          skipTypeBrackets();
          params.push(next().value);
          skipTypeBrackets();
          if (peek()?.value === ',') next();
        }
        next(); // ')'
        const bodyStmt = parseStmt();
        cls.constructorMethod = {
          name: className,
          params,
          body: bodyStmt.kind === 'block' ? bodyStmt.stmts : [bodyStmt],
          line: memberLine,
          isStatic: false,
        };
        continue;
      }

      // Return type / field type
      next(); // type
      skipGenerics();
      skipTypeBrackets();
      const memberName = next().value;
      skipTypeBrackets();

      if (peek()?.value === '(') {
        next(); // '('
        const params: string[] = [];
        while (peek() && peek()!.value !== ')') {
          next(); // type
          skipGenerics();
          skipTypeBrackets();
          params.push(next().value);
          skipTypeBrackets();
          if (peek()?.value === ',') next();
        }
        next(); // ')'
        const bodyStmt = parseStmt();
        cls.methods.set(memberName, {
          name: memberName,
          params,
          body: bodyStmt.kind === 'block' ? bodyStmt.stmts : [bodyStmt],
          line: memberLine,
          isStatic,
        });
      } else {
        let initTokens: JavaToken[] | undefined;
        if (peek()?.value === '=') {
          next();
          initTokens = collectUntil([';']);
        }
        if (peek()?.value === ';') next();
        cls.fields.push({ name: memberName, initTokens });
      }
    }
    if (peek()?.value === '}') next();
    classes.set(className, cls);
  };

  try {
    while (pos < tokens.length) {
      while (peek()?.value === 'import' || peek()?.value === 'package') {
        collectUntil([';']);
        if (peek()?.value === ';') next();
      }
      if (!peek()) break;

      // Check class declaration
      let look = 0;
      while (peek(look) && MODIFIERS.has(peek(look)!.value)) look++;
      if (peek(look)?.value === 'class') {
        parseClassDecl();
      } else {
        topStatements.push(parseStmt());
      }
    }
  } catch (err) {
    return {
      ok: false,
      engineLabel: 'Java AST Stepper',
      error: err instanceof Error ? `ParseError: ${err.message}` : 'ParseError',
      steps: [],
      stdout: '',
      graph,
    };
  }

  // Execute
  const encoder = new JsHeapEncoder();
  const steps: TraceStep[] = [];
  const stdoutChunks: string[] = [];
  const globalScope: JavaScope = { vars: {}, parent: null };
  const callStack: { id: string; name: string; line: number; scope: JavaScope; activeScope: JavaScope }[] = [];
  let frameCounter = 1;
  const prevSnapshots = new Map<string, Record<string, TraceValue>>();
  let prevHeap: Record<string, HeapObject> = {};

  const getStdout = () => stdoutChunks.join('');

  const collectFrameVars = (topScope: JavaScope, baseScope: JavaScope): Record<string, unknown> => {
    const chain: JavaScope[] = [];
    let cur: JavaScope | null = topScope;
    while (cur && cur !== globalScope) {
      chain.push(cur);
      if (cur === baseScope) break;
      cur = cur.parent;
    }
    chain.reverse();
    const merged: Record<string, unknown> = {};
    for (const sc of chain) {
      for (const [k, v] of Object.entries(sc.vars)) {
        if (typeof v !== 'function') merged[k] = v;
      }
    }
    return merged;
  };

  const encodeState = (returnFrameId?: string, returnVal?: unknown) => {
    const heap: Record<string, HeapObject> = {};
    const seen = new Set<string>();
    const frames: StackFrame[] = [];

    if (Object.keys(globalScope.vars).length > 0) {
      const globals: Record<string, TraceValue> = {};
      for (const [k, v] of Object.entries(globalScope.vars)) {
        if (typeof v !== 'function') globals[k] = encoder.encodeValue(v, heap, seen);
      }
      frames.push({ id: 'f_global', name: 'Static / Global', line: 1, isGlobal: true, locals: globals });
    }

    for (const f of callStack) {
      const merged = collectFrameVars(f.activeScope, f.scope);
      const locals: Record<string, TraceValue> = {};
      for (const [k, v] of Object.entries(merged)) {
        locals[k] = encoder.encodeValue(v, heap, seen);
      }
      const fr: StackFrame = { id: f.id, name: f.name, line: f.line, locals };
      if (returnFrameId && f.id === returnFrameId && returnVal !== undefined) {
        fr.returnValue = encoder.encodeValue(returnVal, heap, seen);
      }
      frames.push(fr);
    }
    return { frames, heap };
  };

  const recordStep = (line: number, event: TraceStep['event'], description: string, returnVal?: unknown) => {
    if (steps.length >= MAX_STEPS) {
      throw new Error(`Step limit reached (${MAX_STEPS} steps)`);
    }
    const top = callStack[callStack.length - 1];
    if (top) top.line = line;
    const { frames, heap } = encodeState(event === 'return' ? top?.id : undefined, returnVal);
    const topFrame = frames[frames.length - 1];
    const topLocals = topFrame?.locals ?? {};
    const frameKey = top?.id ?? 'f_global';
    const prev = prevSnapshots.get(frameKey) ?? {};
    const changedVars = diffFrameLocals(prev, topLocals);
    prevSnapshots.set(frameKey, JSON.parse(JSON.stringify(topLocals)));
    const mutatedHeapIds = diffHeapObjects(prevHeap, heap);
    prevHeap = JSON.parse(JSON.stringify(heap)) as Record<string, HeapObject>;

    steps.push({
      index: steps.length,
      line,
      event,
      functionName: top?.name ?? 'main',
      description,
      changedVars,
      mutatedHeapIds,
      stack: cloneStack(frames),
      heap,
      stdout: getStdout(),
      returnValue: event === 'return' ? topFrame?.returnValue : undefined,
      graphNodeId: graphData.lineToNodeId.get(line),
    });
  };

  const findScope = (scope: JavaScope, name: string): JavaScope | null => {
    let cur: JavaScope | null = scope;
    while (cur) {
      if (Object.prototype.hasOwnProperty.call(cur.vars, name)) return cur;
      cur = cur.parent;
    }
    return null;
  };

  let activeClass: JavaClass | undefined;
  for (const cls of classes.values()) {
    if (cls.methods.has('main')) {
      activeClass = cls;
      break;
    }
  }
  if (!activeClass) activeClass = Array.from(classes.values())[0];

  const evalTokens = (exprTokens: JavaToken[], scope: JavaScope): any => {
    let p = 0;
    const pk = (off = 0) => exprTokens[p + off];
    const nx = () => exprTokens[p++];

    const parseAssign = (): any => {
      // Check simple assignment target: ident (= | += | -= | *= | /= | %=) ... or ident[idx] = ...
      if (pk()?.type === 'ident' && ['=', '+=', '-=', '*=', '/=', '%='].includes(pk(1)?.value || '')) {
        const name = nx().value;
        const op = nx().value;
        const rhs = parseAssign();
        const found = findScope(scope, name) ?? scope;
        const cur = found.vars[name] as any;
        const nextVal =
          op === '=' ? rhs
          : op === '+=' ? cur + rhs
          : op === '-=' ? cur - rhs
          : op === '*=' ? cur * rhs
          : op === '/=' ? cur / rhs
          : cur % rhs;
        found.vars[name] = nextVal;
        return nextVal;
      }
      if (pk()?.value === 'this' && pk(1)?.value === '.' && pk(2)?.type === 'ident' && pk(3)?.value === '=') {
        nx(); nx();
        const field = nx().value;
        nx();
        const rhs = parseAssign();
        const thisObj = findScope(scope, 'this')?.vars['this'] as Record<string, unknown> | undefined;
        if (thisObj) thisObj[field] = rhs;
        return rhs;
      }
      // Object field assignment: node.next = prev
      if (pk()?.type === 'ident' && pk(1)?.value === '.' && pk(2)?.type === 'ident' && ['=', '+=', '-='].includes(pk(3)?.value || '')) {
        const objName = nx().value;
        nx(); // '.'
        const field = nx().value;
        const op = nx().value;
        const rhs = parseAssign();
        const target = findScope(scope, objName)?.vars[objName] as Record<string, any> | undefined;
        if (target && typeof target === 'object') {
          target[field] = op === '=' ? rhs : op === '+=' ? target[field] + rhs : target[field] - rhs;
          return target[field];
        }
      }
      // 1D/2D Array element assignment arr[i] = val or dp[i][j] = val
      if (pk()?.type === 'ident' && pk(1)?.value === '[') {
        const save = p;
        const arrName = nx().value;
        let container: any = findScope(scope, arrName)?.vars[arrName];
        const indices: number[] = [];
        while (pk()?.value === '[') {
          nx();
          indices.push(Number(parseOr()));
          if (pk()?.value === ']') nx();
        }
        if (indices.length > 0 && ['=', '+=', '-=', '*='].includes(pk()?.value || '')) {
          const op = nx().value;
          const rhs = parseAssign();
          for (let k = 0; k < indices.length - 1; k++) {
            container = container[indices[k]];
          }
          const lastIdx = indices[indices.length - 1];
          const cur = container[lastIdx];
          container[lastIdx] =
            op === '=' ? rhs : op === '+=' ? cur + rhs : op === '-=' ? cur - rhs : cur * rhs;
          return container[lastIdx];
        }
        p = save;
      }
      return parseTernary();
    };

    const parseTernary = (): any => {
      const cond = parseOr();
      if (pk()?.value === '?') {
        nx();
        const tVal = parseTernary();
        if (pk()?.value === ':') nx();
        const fVal = parseTernary();
        return cond ? tVal : fVal;
      }
      return cond;
    };

    const parseOr = (): any => {
      let l = parseAnd();
      while (pk()?.value === '||') {
        nx();
        const r = parseAnd();
        l = Boolean(l || r);
      }
      return l;
    };

    const parseAnd = (): any => {
      let l = parseEq();
      while (pk()?.value === '&&') {
        nx();
        const r = parseEq();
        l = Boolean(l && r);
      }
      return l;
    };

    const parseEq = (): any => {
      let l = parseRel();
      while (pk()?.value === '==' || pk()?.value === '!=') {
        const op = nx().value;
        const r = parseRel();
        l = op === '==' ? l === r : l !== r;
      }
      return l;
    };

    const parseRel = (): any => {
      let l = parseAdd();
      while (['<', '<=', '>', '>='].includes(pk()?.value || '')) {
        const op = nx().value;
        const r = parseAdd();
        if (op === '<') l = l < r;
        else if (op === '<=') l = l <= r;
        else if (op === '>') l = l > r;
        else l = l >= r;
      }
      return l;
    };

    const parseAdd = (): any => {
      let l = parseMul();
      while (pk()?.value === '+' || pk()?.value === '-') {
        const op = nx().value;
        const r = parseMul();
        l = op === '+' ? l + r : l - r;
      }
      return l;
    };

    const parseMul = (): any => {
      let l = parseUnary();
      while (['*', '/', '%'].includes(pk()?.value || '')) {
        const op = nx().value;
        const r = parseUnary();
        if (op === '*') l = l * r;
        else if (op === '/') l = Number.isInteger(l) && Number.isInteger(r) ? Math.trunc(l / r) : l / r;
        else l = l % r;
      }
      return l;
    };

    const parseUnary = (): any => {
      if (pk()?.value === '!') { nx(); return !parseUnary(); }
      if (pk()?.value === '-') { nx(); return -parseUnary(); }
      if (pk()?.value === '++' || pk()?.value === '--') {
        const delta = nx().value === '++' ? 1 : -1;
        const name = nx().value;
        const f = findScope(scope, name) ?? scope;
        f.vars[name] = Number(f.vars[name]) + delta;
        return f.vars[name];
      }
      return parsePostfix();
    };

    const callMethodOn = (obj: any, method: string, args: any[]): any => {
      if (obj === '__SYSTEM_OUT__') {
        if (method === 'println') stdoutChunks.push((args[0] !== undefined ? String(args[0]) : '') + '\n');
        else if (method === 'print') stdoutChunks.push(args[0] !== undefined ? String(args[0]) : '');
        return undefined;
      }
      if (obj === Math) {
        return (Math as any)[method](...args);
      }
      if (Array.isArray(obj)) {
        if (method === 'size') return obj.length;
        if (method === 'add') {
          if (args.length === 1) obj.push(args[0]);
          else obj.splice(args[0], 0, args[1]);
          return true;
        }
        if (method === 'get') return obj[args[0]];
        if (method === 'set') return obj.splice(args[0], 1, args[1])[0];
        if (method === 'remove') return obj.splice(args[0], 1)[0];
        if (method === 'contains') return obj.includes(args[0]);
        if (method === 'isEmpty') return obj.length === 0;
      }
      if (typeof obj === 'string') {
        if (method === 'length') return obj.length;
        if (method === 'charAt') return obj.charAt(args[0]);
        if (method === 'substring') return obj.substring(args[0], args[1]);
        if (method === 'equals') return obj === args[0];
        if (method === 'toUpperCase') return obj.toUpperCase();
        if (method === 'toLowerCase') return obj.toLowerCase();
      }
      if (obj instanceof Map) {
        if (method === 'put') { obj.set(args[0], args[1]); return args[1]; }
        if (method === 'get') return obj.get(args[0]) ?? null;
        if (method === 'getOrDefault') return obj.has(args[0]) ? obj.get(args[0]) : args[1];
        if (method === 'containsKey') return obj.has(args[0]);
        if (method === 'size') return obj.size;
      }
      if (obj && typeof obj === 'object' && obj.__className__) {
        const cls = classes.get(obj.__className__);
        const m = cls?.methods.get(method);
        if (m) return invokeMethod(m, args, obj);
      }
      throw new Error(`Unknown method ${method}()`);
    };

    const parsePostfix = (): any => {
      let val = parsePrimary();
      while (pk() && ['.', '[', '(', '++', '--'].includes(pk()!.value)) {
        if (pk()!.value === '++' || pk()!.value === '--') {
          // Postfix update only supported when primary was ident
          const op = nx().value;
          return op === '++' ? Number(val) : Number(val);
        }
        if (pk()!.value === '[') {
          nx();
          const idx = parseOr();
          if (pk()?.value === ']') nx();
          val = val[idx];
        } else if (pk()!.value === '.') {
          nx();
          const prop = nx().value;
          if (pk()?.value === '(') {
            nx();
            const args: any[] = [];
            while (pk() && pk()!.value !== ')') {
              args.push(parseAssign());
              if (pk()?.value === ',') nx();
            }
            if (pk()?.value === ')') nx();
            val = callMethodOn(val, prop, args);
          } else {
            if (val === 'System' && prop === 'out') val = '__SYSTEM_OUT__';
            else if (Array.isArray(val) && prop === 'length') val = val.length;
            else if (val && typeof val === 'object') val = val[prop];
          }
        } else {
          break;
        }
      }
      return val;
    };

    const parsePrimary = (): any => {
      const t = pk();
      if (!t) return undefined;

      // Postfix i++ / i-- handled directly on ident so scope updates
      if (t.type === 'ident' && (pk(1)?.value === '++' || pk(1)?.value === '--')) {
        const name = nx().value;
        const delta = nx().value === '++' ? 1 : -1;
        const f = findScope(scope, name) ?? scope;
        const oldVal = Number(f.vars[name]);
        f.vars[name] = oldVal + delta;
        return oldVal;
      }

      if (t.value === '(') {
        nx();
        const v = parseAssign();
        if (pk()?.value === ')') nx();
        return v;
      }

      // Array initializer {1, 2, 3}
      if (t.value === '{') {
        nx();
        const items: any[] = [];
        while (pk() && pk()!.value !== '}') {
          items.push(parseAssign());
          if (pk()?.value === ',') nx();
        }
        if (pk()?.value === '}') nx();
        return items;
      }

      if (t.value === 'new') {
        nx();
        const typeName = nx().value;
        if (pk()?.value === '<') {
          let d = 0;
          do {
            const x = nx();
            if (x.value === '<') d++;
            else if (x.value === '>') d--;
          } while (pk() && d > 0);
        }
        if (pk()?.value === '[') {
          nx();
          if (pk()?.value === ']') {
            nx();
            if (pk()?.value === '[') {
              nx();
              if (pk()?.value === ']') nx();
            }
            // new int[]{1,2,3} or new int[][]{...}
            return parsePrimary();
          }
          const rows = Number(parseOr());
          if (pk()?.value === ']') nx();
          if (pk()?.value === '[') {
            nx();
            const cols = Number(parseOr());
            if (pk()?.value === ']') nx();
            const fillVal = typeName === 'boolean' ? false : typeName === 'String' ? null : 0;
            return Array.from({ length: rows }, () => new Array(cols).fill(fillVal));
          }
          return new Array(rows).fill(typeName === 'boolean' ? false : typeName === 'String' ? null : 0);
        }
        if (pk()?.value === '(') {
          nx();
          const args: any[] = [];
          while (pk() && pk()!.value !== ')') {
            args.push(parseAssign());
            if (pk()?.value === ',') nx();
          }
          if (pk()?.value === ')') nx();
          if (typeName === 'ArrayList' || typeName === 'List' || typeName === 'Stack' || typeName === 'LinkedList') return [];
          if (typeName === 'HashMap' || typeName === 'Map') return new Map();
          if (typeName === 'HashSet' || typeName === 'Set') return new Set();
          const cls = classes.get(typeName);
          if (cls) {
            const inst: Record<string, unknown> = { __className__: typeName };
            for (const f of cls.fields) {
              inst[f.name] = f.initTokens ? evalTokens(f.initTokens, scope) : null;
            }
            if (cls.constructorMethod) {
              invokeMethod(cls.constructorMethod, args, inst);
            }
            return inst;
          }
          return {};
        }
      }

      nx();
      if (t.type === 'number') return t.value.includes('.') ? parseFloat(t.value) : parseInt(t.value, 10);
      if (t.type === 'string' || t.type === 'char') return t.value;
      if (t.value === 'true') return true;
      if (t.value === 'false') return false;
      if (t.value === 'null') return null;
      if (t.value === 'System') return 'System';
      if (t.value === 'Math') return Math;
      if (t.value === 'Arrays' && pk()?.value === '.' && pk(1)?.value === 'toString') {
        nx(); nx(); nx();
        const arg = parseAssign();
        if (pk()?.value === ')') nx();
        return JSON.stringify(arg);
      }

      // Direct function call in current class or loose methods
      if (pk()?.value === '(') {
        nx();
        const args: any[] = [];
        while (pk() && pk()!.value !== ')') {
          args.push(parseAssign());
          if (pk()?.value === ',') nx();
        }
        if (pk()?.value === ')') nx();
        const m = activeClass?.methods.get(t.value) ?? looseMethods.get(t.value);
        if (!m) throw new Error(`Unknown method: ${t.value}()`);
        return invokeMethod(m, args, findScope(scope, 'this')?.vars['this']);
      }

      const found = findScope(scope, t.value);
      if (found) return found.vars[t.value];
      const thisObj = findScope(scope, 'this')?.vars['this'] as Record<string, unknown> | undefined;
      if (thisObj && Object.prototype.hasOwnProperty.call(thisObj, t.value)) return thisObj[t.value];
      throw new Error(`Cannot find symbol '${t.value}' on line ${t.line}`);
    };

    return parseAssign();
  };

  const invokeMethod = (method: JavaMethod, args: unknown[], thisObj?: unknown): unknown => {
    const fnScope: JavaScope = { vars: {}, parent: globalScope };
    if (thisObj) fnScope.vars['this'] = thisObj;
    method.params.forEach((pName, i) => {
      fnScope.vars[pName] = args[i];
    });
    const fid = `f_${frameCounter++}`;
    callStack.push({ id: fid, name: method.name, line: method.line, scope: fnScope, activeScope: fnScope });
    recordStep(method.line, 'call', `Invoke ${method.name}(${args.map((a) => JSON.stringify(a)).join(', ')})`);
    let ret: unknown = undefined;
    try {
      for (const s of method.body) execStmt(s, fnScope);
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

  const withScope = (newScope: JavaScope, fn: () => void) => {
    const top = callStack[callStack.length - 1];
    const prevActive = top?.activeScope;
    if (top) top.activeScope = newScope;
    try {
      fn();
    } finally {
      if (top && prevActive) top.activeScope = prevActive;
    }
  };

  const execStmt = (stmt: JavaStmt, scope: JavaScope): void => {
    switch (stmt.kind) {
      case 'block': {
        const bs: JavaScope = { vars: {}, parent: scope };
        withScope(bs, () => {
          for (const s of stmt.stmts) execStmt(s, bs);
        });
        return;
      }
      case 'var': {
        const val = stmt.initTokens ? evalTokens(stmt.initTokens, scope) : undefined;
        scope.vars[stmt.name] = val;
        recordStep(stmt.line, 'line', `Declare ${stmt.name} = ${JSON.stringify(val)}`);
        return;
      }
      case 'expr': {
        if (stmt.tokens.length === 0) return;
        evalTokens(stmt.tokens, scope);
        const rawLine = code.split(/\r?\n/)[stmt.line - 1]?.trim() ?? '';
        recordStep(stmt.line, 'line', `Execute: ${rawLine}`);
        return;
      }
      case 'if': {
        const cond = Boolean(evalTokens(stmt.condTokens, scope));
        recordStep(stmt.line, 'branch', `if condition on line ${stmt.line} -> ${cond}`);
        if (cond) execStmt(stmt.thenBranch, scope);
        else if (stmt.elseBranch) execStmt(stmt.elseBranch, scope);
        return;
      }
      case 'while': {
        while (Boolean(evalTokens(stmt.condTokens, scope))) {
          recordStep(stmt.line, 'loop', `while condition true on line ${stmt.line}`);
          try {
            execStmt(stmt.body, scope);
          } catch (sig) {
            if (sig instanceof BreakSignal) break;
            if (sig instanceof ContinueSignal) continue;
            throw sig;
          }
        }
        recordStep(stmt.line, 'loop', `while loop exited on line ${stmt.line}`);
        return;
      }
      case 'for': {
        const fs: JavaScope = { vars: {}, parent: scope };
        withScope(fs, () => {
          if (stmt.init) execStmt(stmt.init, fs);
          while (!stmt.condTokens || Boolean(evalTokens(stmt.condTokens, fs))) {
            recordStep(stmt.line, 'loop', `for-loop iteration on line ${stmt.line}`);
            try {
              execStmt(stmt.body, fs);
            } catch (sig) {
              if (sig instanceof BreakSignal) break;
              if (sig instanceof ContinueSignal) {
                if (stmt.updateTokens) evalTokens(stmt.updateTokens, fs);
                continue;
              }
              throw sig;
            }
            if (stmt.updateTokens) evalTokens(stmt.updateTokens, fs);
          }
          recordStep(stmt.line, 'loop', `for-loop exited on line ${stmt.line}`);
        });
        return;
      }
      case 'foreach': {
        const iter = evalTokens(stmt.iterTokens, scope) as unknown[];
        for (const item of iter) {
          const fs: JavaScope = { vars: { [stmt.itemName]: item }, parent: scope };
          withScope(fs, () => {
            recordStep(stmt.line, 'loop', `for-each ${stmt.itemName} = ${JSON.stringify(item)}`);
            try {
              execStmt(stmt.body, fs);
            } catch (sig) {
              if (sig instanceof BreakSignal) throw sig;
              if (sig instanceof ContinueSignal) return;
              throw sig;
            }
          });
        }
        return;
      }
      case 'return': {
        const val = stmt.exprTokens ? evalTokens(stmt.exprTokens, scope) : undefined;
        const fnName = callStack[callStack.length - 1]?.name ?? 'main';
        recordStep(stmt.line, 'return', `Return ${JSON.stringify(val)} from ${fnName}()`, val);
        throw new ReturnSignal(val);
      }
      case 'break':
        recordStep(stmt.line, 'branch', `break at line ${stmt.line}`);
        throw new BreakSignal();
      case 'continue':
        recordStep(stmt.line, 'branch', `continue at line ${stmt.line}`);
        throw new ContinueSignal();
    }
  };

  let runtimeError: string | undefined;
  try {
    if (activeClass) {
      for (const f of activeClass.fields) {
        globalScope.vars[f.name] = f.initTokens ? evalTokens(f.initTokens, globalScope) : undefined;
      }
      const mainMethod = activeClass.methods.get('main');
      if (mainMethod) {
        invokeMethod(mainMethod, [[]]);
      } else {
        throw new Error(`No main(String[] args) method found in class ${activeClass.name}`);
      }
    } else if (topStatements.length > 0) {
      callStack.push({ id: 'f_main', name: 'main', line: 1, scope: globalScope, activeScope: globalScope });
      for (const s of topStatements) execStmt(s, globalScope);
    } else {
      throw new Error('No Java class or statements found.');
    }
  } catch (err) {
    if (!(err instanceof ReturnSignal)) {
      runtimeError = err instanceof Error ? err.message : String(err);
      const lastLine = steps[steps.length - 1]?.line ?? 1;
      const { frames, heap } = encodeState();
      steps.push({
        index: steps.length,
        line: lastLine,
        event: 'exception',
        functionName: callStack[callStack.length - 1]?.name ?? 'main',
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
    engineLabel: 'Java Heap & AST Stepper (Offline JVM Sim)',
    error: runtimeError,
    steps,
    stdout: getStdout(),
    graph,
  };
}

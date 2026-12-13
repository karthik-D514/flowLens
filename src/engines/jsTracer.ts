import { parse, type Node } from 'acorn';
import type { HeapObject, StackFrame, TraceResult, TraceStep, TraceValue } from '../types';
import {
  buildStaticFlowGraph,
  cloneStack,
  diffFrameLocals,
  diffHeapObjects,
  JsHeapEncoder,
  makePrimitive,
} from './graphUtils';

interface Scope {
  vars: Record<string, unknown>;
  consts: Set<string>;
  parent: Scope | null;
}

class ReturnSignal {
  constructor(public value: unknown) {}
}
class BreakSignal {}
class ContinueSignal {}

type AnyNode = Node & Record<string, any>;

const MAX_STEPS = 450;

export function traceJavaScript(code: string): TraceResult {
  const graphData = buildStaticFlowGraph(code, 'javascript');
  const graph = { nodes: graphData.nodes, edges: graphData.edges };
  let ast: AnyNode;

  try {
    ast = parse(code, { ecmaVersion: 'latest', locations: true }) as AnyNode;
  } catch (err) {
    return {
      ok: false,
      engineLabel: 'JavaScript AST Stepper (Acorn)',
      error: err instanceof Error ? `SyntaxError: ${err.message}` : 'SyntaxError',
      steps: [],
      stdout: '',
      graph,
    };
  }

  const encoder = new JsHeapEncoder();
  const steps: TraceStep[] = [];
  const stdoutLines: string[] = [];
  const globalScope: Scope = { vars: {}, consts: new Set(), parent: null };
  const callStack: { id: string; name: string; line: number; scope: Scope; isGlobal?: boolean }[] = [
    { id: 'f_global', name: 'Global frame', line: 1, scope: globalScope, isGlobal: true },
  ];
  let frameCounter = 1;
  const prevSnapshots = new Map<string, Record<string, TraceValue>>();
  let prevHeap: Record<string, HeapObject> = {};

  const getStdout = () => stdoutLines.join('\n');

  const encodeState = (returnTargetFrameId?: string, returnVal?: unknown) => {
    const heap: Record<string, HeapObject> = {};
    const seen = new Set<string>();
    const frames: StackFrame[] = callStack.map((f) => {
      const locals: Record<string, TraceValue> = {};
      for (const [k, v] of Object.entries(f.scope.vars)) {
        if (typeof v === 'function') continue;
        locals[k] = encoder.encodeValue(v, heap, seen);
      }
      const frameObj: StackFrame = {
        id: f.id,
        name: f.name,
        line: f.line,
        isGlobal: f.isGlobal,
        locals,
      };
      if (returnTargetFrameId && f.id === returnTargetFrameId && returnVal !== undefined) {
        frameObj.returnValue = encoder.encodeValue(returnVal, heap, seen);
      }
      return frameObj;
    });
    return { frames, heap };
  };

  const recordStep = (
    line: number,
    event: TraceStep['event'],
    description: string,
    returnVal?: unknown
  ) => {
    if (steps.length >= MAX_STEPS) {
      throw new Error(`Execution stopped at ${MAX_STEPS} steps (loop/step guard).`);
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

  const lookupScope = (scope: Scope, name: string): Scope | null => {
    let cur: Scope | null = scope;
    while (cur) {
      if (Object.prototype.hasOwnProperty.call(cur.vars, name)) return cur;
      cur = cur.parent;
    }
    return null;
  };

  const formatForConsole = (v: unknown): string => {
    if (v === null) return 'null';
    if (v === undefined) return 'undefined';
    if (typeof v === 'object') {
      try {
        return JSON.stringify(v);
      } catch {
        return '[Object]';
      }
    }
    return String(v);
  };

  const builtins: Record<string, unknown> = {
    Math,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    parseInt,
    parseFloat,
    isNaN,
    console: {
      log: (...args: unknown[]) => {
        stdoutLines.push(args.map(formatForConsole).join(' '));
      },
    },
  };

  const getVar = (scope: Scope, name: string): unknown => {
    const found = lookupScope(scope, name);
    if (found) return found.vars[name];
    if (Object.prototype.hasOwnProperty.call(builtins, name)) return builtins[name];
    if (name === 'undefined') return undefined;
    throw new ReferenceError(`${name} is not defined`);
  };

  const setVar = (scope: Scope, name: string, value: unknown) => {
    const found = lookupScope(scope, name);
    if (found) {
      if (found.consts.has(name)) throw new TypeError(`Assignment to constant variable '${name}'`);
      found.vars[name] = value;
    } else {
      scope.vars[name] = value;
    }
  };

  const declarePattern = (pattern: AnyNode, value: unknown, scope: Scope, isConst: boolean) => {
    if (pattern.type === 'Identifier') {
      scope.vars[pattern.name] = value;
      if (isConst) scope.consts.add(pattern.name);
    } else if (pattern.type === 'ArrayPattern') {
      const arr = Array.isArray(value) ? value : [];
      pattern.elements.forEach((el: AnyNode | null, i: number) => {
        if (!el) return;
        if (el.type === 'RestElement') {
          declarePattern(el.argument, arr.slice(i), scope, isConst);
        } else {
          declarePattern(el, arr[i], scope, isConst);
        }
      });
    } else if (pattern.type === 'ObjectPattern') {
      const obj = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
      for (const prop of pattern.properties) {
        if (prop.type === 'Property') {
          const key = prop.key.type === 'Identifier' ? prop.key.name : String(evalExpr(prop.key, scope));
          declarePattern(prop.value, obj[key], scope, isConst);
        }
      }
    } else if (pattern.type === 'AssignmentPattern') {
      const finalVal = value === undefined ? evalExpr(pattern.right, scope) : value;
      declarePattern(pattern.left, finalVal, scope, isConst);
    }
  };

  const createFunction = (fnNode: AnyNode, closureScope: Scope, fallbackName?: string) => {
    const fnName = fnNode.id?.name || fallbackName || 'anonymous';
    const callable = function (this: unknown, ...args: unknown[]) {
      const fnScope: Scope = { vars: {}, consts: new Set(), parent: closureScope };
      if (this !== undefined && this !== null && typeof this === 'object') {
        fnScope.vars['this'] = this;
      }
      fnNode.params.forEach((p: AnyNode, i: number) => {
        if (p.type === 'RestElement') {
          declarePattern(p.argument, args.slice(i), fnScope, false);
        } else {
          declarePattern(p, args[i], fnScope, false);
        }
      });
      const callLine = fnNode.loc?.start.line ?? 1;
      const fid = `f_${frameCounter++}`;
      callStack.push({ id: fid, name: fnName, line: callLine, scope: fnScope });
      recordStep(callLine, 'call', `Call ${fnName}(${args.map(formatForConsole).join(', ')})`);
      let ret: unknown = undefined;
      try {
        if (fnNode.body.type === 'BlockStatement') {
          execBlock(fnNode.body.body, fnScope);
          recordStep(fnNode.body.loc?.end.line ?? callLine, 'return', `Return undefined from ${fnName}()`, undefined);
        } else {
          ret = evalExpr(fnNode.body, fnScope);
          recordStep(fnNode.body.loc?.start.line ?? callLine, 'return', `Return ${formatForConsole(ret)} from ${fnName}()`, ret);
        }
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
    Object.defineProperty(callable, 'name', { value: fnName });
    return callable;
  };

  const createClass = (clsNode: AnyNode, closureScope: Scope) => {
    const clsName = clsNode.id?.name || 'Class';
    let ctorNode: AnyNode | null = null;
    const methods: Record<string, (...args: unknown[]) => unknown> = {};

    for (const member of clsNode.body.body) {
      if (member.type === 'MethodDefinition') {
        const mName = member.key.name;
        if (member.kind === 'constructor') {
          ctorNode = member.value;
        } else {
          methods[mName] = createFunction(member.value, closureScope, `${clsName}.${mName}`);
        }
      }
    }

    const ctorWrapper = function (...args: unknown[]) {
      const instance: Record<string, unknown> = { __className__: clsName };
      for (const [mName, mFn] of Object.entries(methods)) {
        instance[mName] = mFn;
      }
      if (ctorNode) {
        const ctorFn = createFunction(ctorNode, closureScope, `new ${clsName}`);
        ctorFn.apply(instance, args);
      }
      return instance;
    };
    (ctorWrapper as { __isCustomClass__?: boolean }).__isCustomClass__ = true;
    return ctorWrapper;
  };

  const evalMemberTarget = (node: AnyNode, scope: Scope): { obj: any; prop: any } => {
    const obj = evalExpr(node.object, scope);
    const prop = node.computed ? evalExpr(node.property, scope) : node.property.name;
    return { obj, prop };
  };

  const evalExpr = (node: AnyNode, scope: Scope): any => {
    switch (node.type) {
      case 'Literal':
        return node.value;
      case 'ThisExpression':
        return getVar(scope, 'this');
      case 'Identifier':
        return getVar(scope, node.name);
      case 'TemplateLiteral': {
        let res = '';
        for (let i = 0; i < node.quasis.length; i++) {
          res += node.quasis[i].value.cooked ?? '';
          if (i < node.expressions.length) {
            res += String(evalExpr(node.expressions[i], scope));
          }
        }
        return res;
      }
      case 'ArrayExpression':
        return node.elements.flatMap((el: AnyNode | null) => {
          if (!el) return [undefined];
          if (el.type === 'SpreadElement') return [...evalExpr(el.argument, scope)];
          return [evalExpr(el, scope)];
        });
      case 'ObjectExpression': {
        const obj: Record<string, unknown> = {};
        for (const prop of node.properties) {
          if (prop.type === 'SpreadElement') {
            Object.assign(obj, evalExpr(prop.argument, scope));
          } else {
            const key = prop.computed
              ? String(evalExpr(prop.key, scope))
              : prop.key.type === 'Identifier'
                ? prop.key.name
                : String(prop.key.value);
            obj[key] = evalExpr(prop.value, scope);
          }
        }
        return obj;
      }
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        return createFunction(node, scope);
      case 'UnaryExpression': {
        const arg = evalExpr(node.argument, scope);
        switch (node.operator) {
          case '-': return -arg;
          case '+': return +arg;
          case '!': return !arg;
          case '~': return ~arg;
          case 'typeof': return typeof arg;
          default: throw new Error(`Unsupported unary operator ${node.operator}`);
        }
      }
      case 'UpdateExpression': {
        const delta = node.operator === '++' ? 1 : -1;
        if (node.argument.type === 'Identifier') {
          const oldVal = Number(getVar(scope, node.argument.name));
          const newVal = oldVal + delta;
          setVar(scope, node.argument.name, newVal);
          return node.prefix ? newVal : oldVal;
        }
        if (node.argument.type === 'MemberExpression') {
          const { obj, prop } = evalMemberTarget(node.argument, scope);
          const oldVal = Number(obj[prop]);
          const newVal = oldVal + delta;
          obj[prop] = newVal;
          return node.prefix ? newVal : oldVal;
        }
        throw new Error('Invalid update target');
      }
      case 'BinaryExpression': {
        const l = evalExpr(node.left, scope);
        const r = evalExpr(node.right, scope);
        switch (node.operator) {
          case '+': return l + r;
          case '-': return l - r;
          case '*': return l * r;
          case '/': return l / r;
          case '%': return l % r;
          case '**': return l ** r;
          case '===': return l === r;
          case '!==': return l !== r;
          case '==': return l == r;
          case '!=': return l != r;
          case '<': return l < r;
          case '<=': return l <= r;
          case '>': return l > r;
          case '>=': return l >= r;
          case '&': return l & r;
          case '|': return l | r;
          case '^': return l ^ r;
          case '<<': return l << r;
          case '>>': return l >> r;
          case 'in': return l in r;
          default: throw new Error(`Unsupported binary operator ${node.operator}`);
        }
      }
      case 'LogicalExpression': {
        const l = evalExpr(node.left, scope);
        if (node.operator === '&&') return l ? evalExpr(node.right, scope) : l;
        if (node.operator === '||') return l ? l : evalExpr(node.right, scope);
        if (node.operator === '??') return l ?? evalExpr(node.right, scope);
        return l;
      }
      case 'ConditionalExpression':
        return evalExpr(node.test, scope) ? evalExpr(node.consequent, scope) : evalExpr(node.alternate, scope);
      case 'AssignmentExpression': {
        const computeAssign = (curr: any, rhs: any) => {
          switch (node.operator) {
            case '=': return rhs;
            case '+=': return curr + rhs;
            case '-=': return curr - rhs;
            case '*=': return curr * rhs;
            case '/=': return curr / rhs;
            case '%=': return curr % rhs;
            default: throw new Error(`Unsupported assignment ${node.operator}`);
          }
        };
        const rhs = evalExpr(node.right, scope);
        if (node.left.type === 'Identifier') {
          const val = node.operator === '=' ? rhs : computeAssign(getVar(scope, node.left.name), rhs);
          setVar(scope, node.left.name, val);
          return val;
        }
        if (node.left.type === 'MemberExpression') {
          const { obj, prop } = evalMemberTarget(node.left, scope);
          const val = node.operator === '=' ? rhs : computeAssign(obj[prop], rhs);
          obj[prop] = val;
          return val;
        }
        throw new Error('Unsupported assignment target');
      }
      case 'MemberExpression': {
        if (node.optional) {
          const obj = evalExpr(node.object, scope);
          if (obj == null) return undefined;
          const prop = node.computed ? evalExpr(node.property, scope) : node.property.name;
          return obj[prop];
        }
        const { obj, prop } = evalMemberTarget(node, scope);
        return obj[prop];
      }
      case 'ChainExpression':
        return evalExpr(node.expression, scope);
      case 'CallExpression': {
        const args = node.arguments.flatMap((a: AnyNode) =>
          a.type === 'SpreadElement' ? [...evalExpr(a.argument, scope)] : [evalExpr(a, scope)]
        );
        if (node.callee.type === 'MemberExpression') {
          const { obj, prop } = evalMemberTarget(node.callee, scope);
          const fn = obj?.[prop];
          if (typeof fn !== 'function') {
            throw new TypeError(`${String(prop)} is not a function`);
          }
          return fn.apply(obj, args);
        }
        const fn = evalExpr(node.callee, scope);
        if (typeof fn !== 'function') {
          throw new TypeError(`${node.callee.name || 'callee'} is not a function`);
        }
        return fn(...args);
      }
      case 'NewExpression': {
        const Ctor = evalExpr(node.callee, scope);
        const args = node.arguments.map((a: AnyNode) => evalExpr(a, scope));
        if (Ctor && Ctor.__isCustomClass__) {
          return Ctor(...args);
        }
        return new Ctor(...args);
      }
      case 'SequenceExpression': {
        let last: unknown;
        for (const e of node.expressions) last = evalExpr(e, scope);
        return last;
      }
      default:
        throw new Error(`Unsupported expression: ${node.type}`);
    }
  };

  const execBlock = (stmts: AnyNode[], scope: Scope) => {
    for (const st of stmts) {
      if (st.type === 'FunctionDeclaration' && st.id) {
        scope.vars[st.id.name] = createFunction(st, scope, st.id.name);
      } else if (st.type === 'ClassDeclaration' && st.id) {
        scope.vars[st.id.name] = createClass(st, scope);
      }
    }
    for (const st of stmts) {
      execStmt(st, scope);
    }
  };

  const execStmt = (node: AnyNode, scope: Scope): void => {
    const line = node.loc?.start.line ?? 1;
    switch (node.type) {
      case 'EmptyStatement':
      case 'FunctionDeclaration':
      case 'ClassDeclaration':
        return;
      case 'BlockStatement': {
        const blockScope: Scope = { vars: {}, consts: new Set(), parent: scope };
        execBlock(node.body, blockScope);
        return;
      }
      case 'VariableDeclaration': {
        const isConst = node.kind === 'const';
        const names: string[] = [];
        for (const decl of node.declarations) {
          const val = decl.init ? evalExpr(decl.init, scope) : undefined;
          declarePattern(decl.id, val, scope, isConst);
          if (decl.id.type === 'Identifier') names.push(decl.id.name);
        }
        recordStep(line, 'line', `Declare ${node.kind} ${names.join(', ') || 'binding'}`);
        return;
      }
      case 'ExpressionStatement': {
        evalExpr(node.expression, scope);
        const rawSnippet = code.split(/\r?\n/)[line - 1]?.trim() ?? '';
        recordStep(line, 'line', `Execute: ${rawSnippet}`);
        return;
      }
      case 'ReturnStatement': {
        const val = node.argument ? evalExpr(node.argument, scope) : undefined;
        const fnName = callStack[callStack.length - 1]?.name ?? 'Global frame';
        recordStep(line, 'return', `Return ${formatForConsole(val)} from ${fnName}()`, val);
        throw new ReturnSignal(val);
      }
      case 'IfStatement': {
        const cond = Boolean(evalExpr(node.test, scope));
        recordStep(line, 'branch', `Condition on line ${line} -> ${cond}`);
        if (cond) {
          execStmt(node.consequent, scope);
        } else if (node.alternate) {
          execStmt(node.alternate, scope);
        }
        return;
      }
      case 'WhileStatement': {
        while (Boolean(evalExpr(node.test, scope))) {
          recordStep(line, 'loop', `While condition true (line ${line})`);
          try {
            execStmt(node.body, scope);
          } catch (sig) {
            if (sig instanceof BreakSignal) break;
            if (sig instanceof ContinueSignal) continue;
            throw sig;
          }
        }
        recordStep(line, 'loop', `While loop exited (line ${line})`);
        return;
      }
      case 'DoWhileStatement': {
        do {
          recordStep(line, 'loop', `Do-while iteration (line ${line})`);
          try {
            execStmt(node.body, scope);
          } catch (sig) {
            if (sig instanceof BreakSignal) break;
            if (sig instanceof ContinueSignal) continue;
            throw sig;
          }
        } while (Boolean(evalExpr(node.test, scope)));
        return;
      }
      case 'ForStatement': {
        // Store loop variables on current frame's scope or child scope; record in current frame for visibility
        const loopScope: Scope = { vars: {}, consts: new Set(), parent: scope };
        if (node.init) {
          if (node.init.type === 'VariableDeclaration') {
            for (const decl of node.init.declarations) {
              const val = decl.init ? evalExpr(decl.init, scope) : undefined;
              declarePattern(decl.id, val, scope, node.init.kind === 'const');
            }
          } else {
            evalExpr(node.init, scope);
          }
        }
        while (!node.test || Boolean(evalExpr(node.test, scope))) {
          recordStep(line, 'loop', `For-loop iteration (line ${line})`);
          try {
            execStmt(node.body, scope);
          } catch (sig) {
            if (sig instanceof BreakSignal) break;
            if (sig instanceof ContinueSignal) {
              if (node.update) evalExpr(node.update, scope);
              continue;
            }
            throw sig;
          }
          if (node.update) evalExpr(node.update, scope);
        }
        void loopScope;
        recordStep(line, 'loop', `For-loop exited (line ${line})`);
        return;
      }
      case 'ForOfStatement': {
        const iterable = evalExpr(node.right, scope);
        for (const item of iterable) {
          if (node.left.type === 'VariableDeclaration') {
            declarePattern(node.left.declarations[0].id, item, scope, false);
          } else if (node.left.type === 'Identifier') {
            setVar(scope, node.left.name, item);
          }
          recordStep(line, 'loop', `For-of item = ${formatForConsole(item)}`);
          try {
            execStmt(node.body, scope);
          } catch (sig) {
            if (sig instanceof BreakSignal) break;
            if (sig instanceof ContinueSignal) continue;
            throw sig;
          }
        }
        return;
      }
      case 'ForInStatement': {
        const target = evalExpr(node.right, scope);
        for (const key in target) {
          if (node.left.type === 'VariableDeclaration') {
            declarePattern(node.left.declarations[0].id, key, scope, false);
          } else if (node.left.type === 'Identifier') {
            setVar(scope, node.left.name, key);
          }
          recordStep(line, 'loop', `For-in key = ${JSON.stringify(key)}`);
          try {
            execStmt(node.body, scope);
          } catch (sig) {
            if (sig instanceof BreakSignal) break;
            if (sig instanceof ContinueSignal) continue;
            throw sig;
          }
        }
        return;
      }
      case 'SwitchStatement': {
        const disc = evalExpr(node.discriminant, scope);
        let matched = false;
        for (const c of node.cases) {
          if (!matched && (c.test === null || evalExpr(c.test, scope) === disc)) {
            matched = true;
          }
          if (matched) {
            try {
              for (const st of c.consequent) execStmt(st, scope);
            } catch (sig) {
              if (sig instanceof BreakSignal) break;
              throw sig;
            }
          }
        }
        return;
      }
      case 'BreakStatement':
        recordStep(line, 'branch', `Break out of loop/switch at line ${line}`);
        throw new BreakSignal();
      case 'ContinueStatement':
        recordStep(line, 'branch', `Continue to next iteration at line ${line}`);
        throw new ContinueSignal();
      case 'TryStatement': {
        try {
          execStmt(node.block, scope);
        } catch (err) {
          if (err instanceof ReturnSignal || err instanceof BreakSignal || err instanceof ContinueSignal) {
            throw err;
          }
          if (node.handler) {
            const catchScope: Scope = { vars: {}, consts: new Set(), parent: scope };
            if (node.handler.param) {
              declarePattern(node.handler.param, err instanceof Error ? err.message : err, catchScope, false);
            }
            recordStep(node.handler.loc?.start.line ?? line, 'exception', `Caught exception: ${err instanceof Error ? err.message : String(err)}`);
            execStmt(node.handler.body, catchScope);
          }
        } finally {
          if (node.finalizer) execStmt(node.finalizer, scope);
        }
        return;
      }
      default:
        throw new Error(`Unsupported statement: ${node.type}`);
    }
  };

  let runtimeError: string | undefined;
  try {
    execBlock(ast.body, globalScope);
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
    engineLabel: 'JavaScript Heap & AST Tracer (Acorn)',
    error: runtimeError,
    steps,
    stdout: getStdout(),
    graph,
  };
}

// Keep unused makePrimitive import clean if needed
void makePrimitive;

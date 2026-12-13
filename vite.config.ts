import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { spawn } from 'node:child_process';
import type { IncomingMessage, ServerResponse } from 'node:http';

const PYTHON_TRACER_HARNESS = `
import sys, json, io, contextlib, copy

MAX_STEPS = 450
source_code = sys.stdin.read()
lines = source_code.splitlines()

steps = []
stdout_buf = io.StringIO()
prev_locals_by_frame = {}
prev_heap = {}

def make_primitive(val):
    if val is None:
        return {"kind": "primitive", "type": "null", "display": "None", "raw": None}
    if isinstance(val, bool):
        return {"kind": "primitive", "type": "bool", "display": "True" if val else "False", "raw": val}
    if isinstance(val, int):
        return {"kind": "primitive", "type": "int", "display": str(val), "raw": val}
    if isinstance(val, float):
        return {"kind": "primitive", "type": "float", "display": str(round(val, 6)), "raw": val}
    if isinstance(val, str):
        disp = val if len(val) <= 60 else val[:57] + "..."
        return {"kind": "primitive", "type": "str", "display": repr(disp), "raw": val}
    return {"kind": "primitive", "type": "other", "display": repr(val), "raw": repr(val)}

def encode_value(val, heap, seen):
    if val is None or isinstance(val, (bool, int, float, str)):
        return make_primitive(val)
    if callable(val) and type(val).__name__ in ("function", "builtin_function_or_method", "method"):
        name = getattr(val, "__name__", "fn")
        return {"kind": "primitive", "type": "other", "display": f"fn {name}()", "raw": name}

    oid = f"py_{id(val)}"
    if oid in seen or oid in heap:
        return {"kind": "ref", "id": oid}
    seen.add(oid)

    if isinstance(val, list):
        is_matrix = (
            2 <= len(val) <= 16
            and all(
                isinstance(r, list) and 2 <= len(r) <= 16
                and all(c is None or isinstance(c, (bool, int, float, str)) for c in r)
                for r in val
            )
        )
        if is_matrix:
            heap[oid] = {
                "id": oid,
                "kind": "matrix",
                "typeName": f"list[{len(val)}×{len(val[0])}]",
                "matrix": [[encode_value(c, heap, seen) for c in row] for row in val],
            }
        else:
            heap[oid] = {
                "id": oid,
                "kind": "list",
                "typeName": "list",
                "items": [encode_value(x, heap, seen) for x in val[:32]],
            }
        return {"kind": "ref", "id": oid}

    if isinstance(val, tuple):
        heap[oid] = {
            "id": oid,
            "kind": "tuple",
            "typeName": "tuple",
            "items": [encode_value(x, heap, seen) for x in val[:32]],
        }
        return {"kind": "ref", "id": oid}

    if isinstance(val, set):
        heap[oid] = {
            "id": oid,
            "kind": "set",
            "typeName": "set",
            "items": [encode_value(x, heap, seen) for x in list(val)[:32]],
        }
        return {"kind": "ref", "id": oid}

    if isinstance(val, dict):
        entries = []
        for i, (k, v) in enumerate(val.items()):
            if i >= 28:
                break
            entries.append({"key": str(k), "value": encode_value(v, heap, seen)})
        heap[oid] = {
            "id": oid,
            "kind": "dict",
            "typeName": "dict",
            "entries": entries,
        }
        return {"kind": "ref", "id": oid}

    if hasattr(val, "__dict__"):
        entries = []
        for k, v in val.__dict__.items():
            if k.startswith("__"):
                continue
            entries.append({"key": str(k), "value": encode_value(v, heap, seen)})
        heap[oid] = {
            "id": oid,
            "kind": "instance",
            "typeName": type(val).__name__,
            "entries": entries,
        }
        return {"kind": "ref", "id": oid}

    return {"kind": "primitive", "type": "other", "display": repr(val), "raw": repr(val)}

def should_skip_var(k, v):
    if k.startswith("__") and k.endswith("__"):
        return True
    tname = type(v).__name__
    if tname in ("module", "type", "builtin_function_or_method"):
        return True
    if tname == "function" and getattr(v, "__module__", None) != "__main__":
        return True
    return False

def collect_state(frame, ret_arg=None, is_return=False):
    heap = {}
    seen = set()
    frames = []
    cur = frame
    while cur is not None:
        if cur.f_code.co_filename == "<user_code>":
            fn_name = "Global frame" if cur.f_code.co_name == "<module>" else cur.f_code.co_name
            encoded_locals = {}
            for k, v in cur.f_locals.items():
                if should_skip_var(k, v):
                    continue
                if type(v).__name__ == "function":
                    continue
                encoded_locals[k] = encode_value(v, heap, seen)
            fr = {
                "id": f"f_{id(cur)}",
                "name": fn_name,
                "line": cur.f_lineno,
                "isGlobal": cur.f_code.co_name == "<module>",
                "locals": encoded_locals,
            }
            if is_return and cur is frame and cur.f_code.co_name != "<module>":
                fr["returnValue"] = encode_value(ret_arg, heap, seen)
            frames.append(fr)
        cur = cur.f_back
    frames.reverse()
    return frames, heap

def trace_calls(frame, event, arg):
    global prev_heap
    if frame.f_code.co_filename != "<user_code>":
        return None
    if len(steps) >= MAX_STEPS:
        raise RuntimeError(f"Step limit reached ({MAX_STEPS} steps)")
    if event in ("call", "line", "return", "exception"):
        line_no = frame.f_lineno
        code_line = lines[line_no - 1].strip() if 1 <= line_no <= len(lines) else ""
        fn_name = "Global frame" if frame.f_code.co_name == "<module>" else frame.f_code.co_name
        frames, heap = collect_state(frame, arg, event == "return")
        top_locals = frames[-1]["locals"] if frames else {}
        fid = id(frame)
        old_locals = prev_locals_by_frame.get(fid, {})
        changed = [k for k, v in top_locals.items() if old_locals.get(k) != v]
        prev_locals_by_frame[fid] = copy.deepcopy(top_locals)

        mutated_heap = [hid for hid, hobj in heap.items() if prev_heap.get(hid) != hobj]
        prev_heap = copy.deepcopy(heap)

        note = f"Execute line {line_no}: {code_line}"
        if event == "call":
            note = f"Enter {fn_name}()" if fn_name != "Global frame" else "Start program execution"
        elif event == "return":
            ret_disp = frames[-1].get("returnValue", {}).get("display", "None") if frames else "None"
            note = f"Return {ret_disp} from {fn_name}()" if fn_name != "Global frame" else "Program finished"
        elif event == "exception":
            note = f"Exception on line {line_no}: {arg[0].__name__}: {arg[1]}"

        steps.append({
            "index": len(steps),
            "line": line_no,
            "event": event,
            "functionName": fn_name,
            "description": note,
            "changedVars": changed,
            "mutatedHeapIds": mutated_heap,
            "stack": frames,
            "heap": heap,
            "stdout": stdout_buf.getvalue(),
            "returnValue": frames[-1].get("returnValue") if event == "return" and frames else None,
        })
    return trace_calls

error_msg = None
try:
    compiled = compile(source_code, "<user_code>", "exec")
    ns = {"__name__": "__main__"}
    with contextlib.redirect_stdout(stdout_buf):
        sys.settrace(trace_calls)
        try:
            exec(compiled, ns, ns)
        finally:
            sys.settrace(None)
except Exception as exc:
    error_msg = f"{type(exc).__name__}: {exc}"

print(json.dumps({
    "ok": error_msg is None or len(steps) > 0,
    "error": error_msg,
    "steps": steps,
    "stdout": stdout_buf.getvalue()
}))
`;

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 128_000) {
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(body || '{}') as Record<string, unknown>);
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function flowlensServerPlugin(serverGeminiKey: string, serverGeminiModel: string): Plugin {
  return {
    name: 'flowlens-server-plugin',
    configureServer(server) {
      server.middlewares.use('/api/ai-status', (_req: IncomingMessage, res: ServerResponse) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            hasServerGeminiKey: Boolean(serverGeminiKey),
            defaultModel: serverGeminiModel || 'gemini-flash-latest',
          })
        );
      });

      server.middlewares.use('/api/gemini-proxy', async (req: IncomingMessage, res: ServerResponse) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end(JSON.stringify({ error: 'Method not allowed' }));
          return;
        }
        try {
          const payload = await readJsonBody(req);
          const prompt = String(payload.prompt ?? '');
          const model = String(payload.model || serverGeminiModel || 'gemini-flash-latest');
          const apiKey = String(payload.apiKey || serverGeminiKey || '').trim();
          const responseMimeType = payload.responseMimeType ? String(payload.responseMimeType) : undefined;

          if (!apiKey) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'No Gemini API key configured.' }));
            return;
          }

          const candidateModels = Array.from(
            new Set([model, 'gemini-flash-lite-latest', 'gemma-4-26b-a4b-it', 'gemma-4-31b-it'])
          );
          const genCfg: Record<string, unknown> = { temperature: 0.2 };
          if (responseMimeType) genCfg.responseMimeType = responseMimeType;

          let lastStatus = 500;
          let lastBody = '';
          for (const candidate of candidateModels) {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidate)}:generateContent?key=${encodeURIComponent(apiKey)}`;
            const upstream = await fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [{ role: 'user', parts: [{ text: prompt }] }],
                generationConfig: candidate.startsWith('gemma-')
                  ? { temperature: 0.2 }
                  : genCfg,
              }),
            });
            lastStatus = upstream.status;
            lastBody = await upstream.text();
            if (upstream.ok || (upstream.status !== 429 && upstream.status !== 404)) {
              break;
            }
          }

          res.statusCode = lastStatus;
          res.setHeader('Content-Type', 'application/json');
          res.end(lastBody);
        } catch (e) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: e instanceof Error ? e.message : 'Proxy error' }));
        }
      });

      server.middlewares.use('/api/trace-python', async (req: IncomingMessage, res: ServerResponse) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end(JSON.stringify({ error: 'Method not allowed' }));
          return;
        }
        try {
          const parsed = await readJsonBody(req);
          const code = String(parsed.code ?? '');
          const child = spawn('python', ['-c', PYTHON_TRACER_HARNESS], {
            stdio: ['pipe', 'pipe', 'pipe'],
          });
          let out = '';
          let err = '';
          const timer = setTimeout(() => {
            child.kill();
          }, 3500);

          child.stdout.on('data', (d) => (out += d.toString()));
          child.stderr.on('data', (d) => (err += d.toString()));
          child.on('error', (spawnErr) => {
            clearTimeout(timer);
            res.statusCode = 503;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, fallback: true, error: spawnErr.message }));
          });
          child.on('close', () => {
            clearTimeout(timer);
            res.setHeader('Content-Type', 'application/json');
            if (out.trim()) {
              res.end(out);
            } else {
              res.statusCode = 500;
              res.end(JSON.stringify({ ok: false, fallback: true, error: err || 'Python execution failed' }));
            }
          });
          child.stdin.write(code);
          child.stdin.end();
        } catch (e) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: e instanceof Error ? e.message : 'Invalid request' }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    base: './',
    plugins: [
      react(),
      flowlensServerPlugin(env.GEMINI_API_KEY || '', env.GEMINI_MODEL || 'gemini-flash-latest'),
    ],
  };
});

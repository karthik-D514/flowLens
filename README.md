# flowLens

Interactive step-by-step **Code Execution & Elements Visualizer** (Python, JavaScript, Java) and **Network & Document Concept Visualizer**.

## Features

- **Code Line Trace & Live Elements**:
  - **Python 3 `sys.settrace`** live runtime tracer (with offline AST fallback), **JavaScript (Acorn)** AST stepper, and **Java** offline JVM simulator.
  - Inline code-line value annotations (`// low = 0`, `// mid = 3`), cell-level `old -> new` diffs, array index pins (`▲ low`, `▲ mid`, `▲ high`), auto-rendered Linked Lists, Binary Trees, Adjacency Graphs, and 2D DP matrices.
  - Live IDE static & runtime error diagnostics, clickable gutter breakpoints + run-to-breakpoint, and Quiz Mode.
- **AI Prompt Copilot (Gemini / OpenAI-compatible)**:
  - Generate & auto-execute code or network flows from plain-English prompts, edit/convert existing code, generate edge cases, or find & auto-fix bugs in live IDE code.
- **Network & Document Concept Visualizer**:
  - Animated Topology & Sequence Swimlane views, Wireshark-style L2–L7 Packet Dissector, live node internal tables (TCB, NAT, ARP, RIB, DNS Cache, Redis KV), Chaos/Failure simulation, and Docker Compose / Kubernetes / OpenAPI YAML parsing.

## Run Locally

```bash
npm install
npm run dev
```

To enable server-side Gemini AI proxying during `npm run dev`, create `.env.local`:

```env
GEMINI_API_KEY=your_key_here
GEMINI_MODEL=gemini-flash-latest
```

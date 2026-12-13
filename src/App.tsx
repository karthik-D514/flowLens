import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Box,
  Check,
  Code2,
  Copy,
  Cpu,
  Download,
  FileText,
  Flame,
  GitBranch,
  Layers,
  ListOrdered,
  Network,
  Settings,
  Share2,
  Sparkles,
  Table2,
  Terminal,
  Upload,
  Wand2,
  Workflow,
} from 'lucide-react';
import { CodeEditorPane } from './components/CodeEditorPane';
import { CodeFlowCanvas } from './components/CodeFlowCanvas';
import { DiagnosticsPanel } from './components/DiagnosticsPanel';
import { formatInlineValue, LineElementTraceView } from './components/LineElementTraceView';
import { MemoryGraphCanvas } from './components/MemoryGraphCanvas';
import { NetworkCanvas } from './components/NetworkCanvas';
import { NetworkDetailInspector } from './components/NetworkDetailInspector';
import { NetworkSequenceCanvas } from './components/NetworkSequenceCanvas';
import { PlaybackBar } from './components/PlaybackBar';
import { SettingsModal } from './components/SettingsModal';
import { CODE_PRESETS, NETWORK_PRESETS } from './data/presets';
import {
  analyzeAndFixCodeWithAi,
  analyzeDocWithAi,
  checkServerAiStatus,
  explainCodeStepWithAi,
  generateCodeFromPrompt,
  generateEdgeCaseForCode,
  modifyOrConvertCodeWithAi,
} from './engines/aiAnalyzer';
import { analyzeCodeLocally } from './engines/codeAnalyzer';
import { traceJava } from './engines/javaTracer';
import { traceJavaScript } from './engines/jsTracer';
import {
  applyChaosScenario,
  diagramToMermaid,
  parseDocumentToNetworkDiagram,
  type ChaosScenario,
} from './engines/networkParser';
import { tracePython } from './engines/pythonTracer';
import type {
  AiProviderConfig,
  AppMode,
  CodeAnalysisReport,
  CodeLanguage,
  HeapObject,
  NetDiagram,
  TraceResult,
  TraceValue,
} from './types';

const AI_CONFIG_STORAGE_KEY = 'flowlens_ai_config_v1';

interface ShareStatePayload {
  mode: AppMode;
  language?: CodeLanguage;
  code?: string;
  docText?: string;
  step?: number;
}

function encodeShareHash(payload: ShareStatePayload): string {
  const json = JSON.stringify(payload);
  const b64 = btoa(unescape(encodeURIComponent(json)));
  return `#state=${b64}`;
}

function decodeShareHash(hash: string): ShareStatePayload | null {
  if (!hash.startsWith('#state=')) return null;
  try {
    const b64 = hash.slice('#state='.length);
    const json = decodeURIComponent(escape(atob(b64)));
    return JSON.parse(json) as ShareStatePayload;
  } catch {
    return null;
  }
}

function loadAiConfig(): AiProviderConfig {
  try {
    const raw = localStorage.getItem(AI_CONFIG_STORAGE_KEY);
    if (raw) return JSON.parse(raw) as AiProviderConfig;
  } catch {
    // ignore storage errors
  }
  return { provider: 'gemini', apiKey: '', model: 'gemini-flash-latest' };
}

function summarizeTraceValue(val: TraceValue, heap: Record<string, HeapObject>): string {
  if (val.kind === 'primitive') return val.display;
  const obj = heap[val.id];
  if (!obj) return `-> ${val.id}`;
  if (obj.items) return `${obj.typeName}[${obj.items.length}]`;
  if (obj.matrix) return `${obj.typeName}`;
  if (obj.entries) return `${obj.typeName}{${obj.entries.length}}`;
  return obj.typeName;
}

export function App() {
  const initialShared = useMemo(() => decodeShareHash(window.location.hash), []);

  const [mode, setMode] = useState<AppMode>(initialShared?.mode ?? 'code');
  const [codeViewTab, setCodeViewTab] = useState<'line-trace' | 'memory' | 'flow'>('line-trace');
  const [netViewTab, setNetViewTab] = useState<'topology' | 'sequence'>('topology');

  // Split pane resizer
  const [splitPct, setSplitPct] = useState(42);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);

  // Code mode state
  const [language, setLanguage] = useState<CodeLanguage>(initialShared?.language ?? 'python');
  const [codeByLang, setCodeByLang] = useState<Record<CodeLanguage, string>>(() => {
    const base = {
      python: CODE_PRESETS.find((p) => p.id === 'py-binary-search')!.code,
      javascript: CODE_PRESETS.find((p) => p.id === 'js-two-sum')!.code,
      java: CODE_PRESETS.find((p) => p.id === 'java-bubble-sort')!.code,
    };
    if (initialShared?.language && initialShared.code) {
      base[initialShared.language] = initialShared.code;
    }
    return base;
  });
  const [traceResult, setTraceResult] = useState<TraceResult | null>(null);
  const [codeStepIdx, setCodeStepIdx] = useState(initialShared?.step ?? 0);
  const [isTracing, setIsTracing] = useState(false);
  const [breakpoints, setBreakpoints] = useState<Set<number>>(new Set());

  // AI prompt, diagnostics & explanation state
  const [aiStepExplanation, setAiStepExplanation] = useState<string | null>(null);
  const [isExplainingStep, setIsExplainingStep] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiPromptAction, setAiPromptAction] = useState<'new' | 'modify' | 'analyze'>('new');
  const [isGeneratingPrompt, setIsGeneratingPrompt] = useState(false);
  const [aiPromptError, setAiPromptError] = useState<string | null>(null);
  const [aiAnalysisReport, setAiAnalysisReport] = useState<CodeAnalysisReport | null>(null);
  const [isAnalyzingCode, setIsAnalyzingCode] = useState(false);
  const [focusEditorLine, setFocusEditorLine] = useState<{ line: number; seq: number } | null>(null);

  // Network / Doc mode state
  const [docText, setDocText] = useState(initialShared?.docText ?? NETWORK_PRESETS[0].docText);
  const [netDiagram, setNetDiagram] = useState<NetDiagram>(() =>
    initialShared?.docText
      ? parseDocumentToNetworkDiagram(initialShared.docText)
      : NETWORK_PRESETS[0].diagram
  );
  const [chaosScenario, setChaosScenario] = useState<ChaosScenario>('normal');
  const [netStepIdx, setNetStepIdx] = useState(initialShared?.mode === 'network' ? (initialShared.step ?? 0) : 0);
  const [netError, setNetError] = useState<string | null>(null);
  const [isAnalyzingAi, setIsAnalyzingAi] = useState(false);

  // Shared playback, export & settings state
  const [isPlaying, setIsPlaying] = useState(false);
  const [speedMs, setSpeedMs] = useState(850);
  const [aiConfig, setAiConfig] = useState<AiProviderConfig>(loadAiConfig);
  const [hasServerGeminiKey, setHasServerGeminiKey] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLElement>(null);

  const currentCode = codeByLang[language];
  const aiReady = hasServerGeminiKey || Boolean(aiConfig.apiKey.trim());

  const localDiagnostics = useMemo(
    () => analyzeCodeLocally(currentCode, language, traceResult),
    [currentCode, language, traceResult]
  );

  const mergedDiagnostics = useMemo(() => {
    const out = [...localDiagnostics];
    if (aiAnalysisReport) {
      for (const it of aiAnalysisReport.issues) {
        if (!out.some((d) => d.line === it.line && d.message === it.message)) {
          out.push(it);
        }
      }
    }
    return out;
  }, [localDiagnostics, aiAnalysisReport]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((cur) => (cur === msg ? null : cur)), 2200);
  };

  // Drag split-pane listener
  useEffect(() => {
    if (!isDraggingSplit) return;
    const onMove = (e: MouseEvent) => {
      const pct = Math.min(65, Math.max(26, (e.clientX / window.innerWidth) * 100));
      setSplitPct(Math.round(pct * 10) / 10);
    };
    const onUp = () => setIsDraggingSplit(false);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [isDraggingSplit]);

  useEffect(() => {
    void checkServerAiStatus().then((st) => {
      setHasServerGeminiKey(st.hasServerGeminiKey);
      if (st.defaultModel) {
        setAiConfig((prev) =>
          prev.model === 'gemini-2.5-flash' ? { ...prev, model: st.defaultModel } : prev
        );
      }
    });
  }, []);

  const runCodeTrace = useCallback(
    async (langToRun: CodeLanguage, sourceCode: string, preserveStep?: number) => {
      setIsPlaying(false);
      setIsTracing(true);
      setAiStepExplanation(null);
      try {
        let res: TraceResult;
        if (langToRun === 'javascript') {
          res = traceJavaScript(sourceCode);
        } else if (langToRun === 'java') {
          res = traceJava(sourceCode);
        } else {
          res = await tracePython(sourceCode);
        }
        setTraceResult(res);
        setCodeStepIdx(
          preserveStep !== undefined
            ? Math.min(preserveStep, Math.max(0, res.steps.length - 1))
            : 0
        );
      } finally {
        setIsTracing(false);
      }
    },
    []
  );

  useEffect(() => {
    void runCodeTrace(language, codeByLang[language], initialShared?.step);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language]);

  const effectiveDiagram = useMemo(
    () => applyChaosScenario(netDiagram, chaosScenario),
    [netDiagram, chaosScenario]
  );

  const totalSteps = mode === 'code' ? traceResult?.steps.length ?? 0 : effectiveDiagram.steps.length;
  const currentIndex = mode === 'code' ? codeStepIdx : netStepIdx;

  useEffect(() => {
    if (!isPlaying || totalSteps === 0) return;
    if (currentIndex >= totalSteps - 1) {
      setIsPlaying(false);
      return;
    }
    const timer = setTimeout(() => {
      if (mode === 'code') {
        const nextIdx = Math.min(totalSteps - 1, codeStepIdx + 1);
        setCodeStepIdx(nextIdx);
        const nextLine = traceResult?.steps[nextIdx]?.line;
        if (nextLine && breakpoints.has(nextLine)) {
          setIsPlaying(false);
        }
      } else {
        setNetStepIdx((i) => Math.min(totalSteps - 1, i + 1));
      }
    }, speedMs);
    return () => clearTimeout(timer);
  }, [isPlaying, currentIndex, totalSteps, speedMs, mode, codeStepIdx, traceResult, breakpoints]);

  const activeCodeStep = traceResult?.steps[codeStepIdx];
  const nextCodeStep = traceResult?.steps[codeStepIdx + 1];
  const activeNetStep = effectiveDiagram.steps[netStepIdx];

  const inlineLineNotes = useMemo(() => {
    const notes: Record<number, string> = {};
    const steps = traceResult?.steps ?? [];
    for (let i = 0; i <= codeStepIdx && i < steps.length; i++) {
      const st = steps[i];
      const top = st.stack[st.stack.length - 1];
      const locals = top?.locals ?? {};
      if (st.returnValue) {
        notes[st.line] = `return ${formatInlineValue(st.returnValue, st.heap)}`;
      } else if (st.changedVars.length > 0) {
        notes[st.line] = st.changedVars
          .slice(0, 3)
          .map((v) => `${v} = ${locals[v] ? formatInlineValue(locals[v], st.heap) : '?'}`)
          .join(', ');
      }
    }
    return notes;
  }, [traceResult, codeStepIdx]);

  const visitedGraphNodeIds = useMemo(() => {
    const set = new Set<string>();
    if (!traceResult) return set;
    for (let i = 0; i <= codeStepIdx && i < traceResult.steps.length; i++) {
      const id = traceResult.steps[i].graphNodeId;
      if (id) set.add(id);
    }
    return set;
  }, [traceResult, codeStepIdx]);

  const topFrame = activeCodeStep?.stack[activeCodeStep.stack.length - 1];

  const handleSaveAiConfig = (cfg: AiProviderConfig) => {
    setAiConfig(cfg);
    try {
      localStorage.setItem(AI_CONFIG_STORAGE_KEY, JSON.stringify(cfg));
    } catch {
      // ignore
    }
  };

  const handleExplainCurrentStep = async () => {
    if (!activeCodeStep) return;
    if (!aiReady) {
      setShowSettings(true);
      return;
    }
    setIsExplainingStep(true);
    try {
      const text = await explainCodeStepWithAi(
        language,
        currentCode,
        activeCodeStep.line,
        activeCodeStep.description,
        aiConfig,
        hasServerGeminiKey
      );
      setAiStepExplanation(text);
    } catch (err) {
      setAiStepExplanation(err instanceof Error ? `AI error: ${err.message}` : 'AI explanation failed.');
    } finally {
      setIsExplainingStep(false);
    }
  };

  const handleVisualizeDocOffline = () => {
    setIsPlaying(false);
    setNetError(null);
    setChaosScenario('normal');
    const parsed = parseDocumentToNetworkDiagram(docText);
    setNetDiagram(parsed);
    setNetStepIdx(0);
  };

  const handleVisualizeDocAi = async () => {
    if (!aiReady) {
      setShowSettings(true);
      return;
    }
    setIsPlaying(false);
    setNetError(null);
    setChaosScenario('normal');
    setIsAnalyzingAi(true);
    try {
      const diagram = await analyzeDocWithAi(docText, aiConfig, hasServerGeminiKey);
      setNetDiagram(diagram);
      setNetStepIdx(0);
    } catch (err) {
      setNetError(err instanceof Error ? err.message : 'AI analysis failed');
    } finally {
      setIsAnalyzingAi(false);
    }
  };

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setDocText(text);
    setChaosScenario('normal');
    const parsed = parseDocumentToNetworkDiagram(text);
    setNetDiagram(parsed);
    setNetStepIdx(0);
    setNetError(null);
  };

  const handleFindErrors = async (customPrompt?: string, autoApplyFix = false) => {
    setAiPromptError(null);
    const localIssues = analyzeCodeLocally(currentCode, language, traceResult);
    if (!aiReady) {
      setAiAnalysisReport({
        summary:
          localIssues.length > 0
            ? `Local static check found ${localIssues.length} issue(s). Connect an AI key for deep logic analysis.`
            : 'Local syntax check passed with 0 errors. Connect an AI key for deep logic analysis.',
        issues: [],
      });
      return;
    }

    setIsAnalyzingCode(true);
    try {
      const report = await analyzeAndFixCodeWithAi(
        currentCode,
        language,
        localIssues,
        customPrompt || 'Analyze this live IDE code, find syntax/runtime/logic errors, and suggest a fix.',
        aiConfig,
        hasServerGeminiKey
      );
      if (autoApplyFix && report.fixedCode) {
        setCodeByLang((prev) => ({ ...prev, [language]: report.fixedCode! }));
        setAiAnalysisReport({ summary: `Fixed & re-ran: ${report.summary}`, issues: [] });
        await runCodeTrace(language, report.fixedCode);
        showToast('AI fix applied & executed!');
      } else {
        setAiAnalysisReport(report);
      }
    } catch (err) {
      setAiPromptError(err instanceof Error ? err.message : 'Code analysis failed');
    } finally {
      setIsAnalyzingCode(false);
    }
  };

  const handleApplyAiFix = async (fixedCode: string) => {
    setCodeByLang((prev) => ({ ...prev, [language]: fixedCode }));
    setAiAnalysisReport(null);
    await runCodeTrace(language, fixedCode);
    showToast('AI fix applied & traced!');
  };

  const handleRunAiPrompt = async () => {
    const trimmed = aiPrompt.trim();
    if (!trimmed) return;

    const looksLikeErrorAnalysis =
      aiPromptAction === 'analyze' ||
      /\b(find\s*errors?|find\s*bugs?|check\s*(?:for\s*)?(?:errors?|bugs?)|analy[sz]e(?:\s+this)?|debug|what'?s\s*wrong|why\s+is.*failing|fix\s+(?:this|the|my)?\s*(?:code|bug|error))\b/i.test(
        trimmed
      );

    if (mode === 'code' && looksLikeErrorAnalysis) {
      const wantsAutoFix = /\bfix\b|\bsolve\b|\bcorrect\b|\brepair\b/i.test(trimmed);
      await handleFindErrors(trimmed, wantsAutoFix);
      return;
    }

    if (!aiReady) {
      setShowSettings(true);
      return;
    }
    setAiPromptError(null);
    setIsGeneratingPrompt(true);
    setIsPlaying(false);
    try {
      if (mode === 'code') {
        const generated =
          aiPromptAction === 'modify'
            ? await modifyOrConvertCodeWithAi(
                currentCode,
                language,
                trimmed,
                aiConfig,
                hasServerGeminiKey
              )
            : await generateCodeFromPrompt(
                trimmed,
                language,
                aiConfig,
                hasServerGeminiKey
              );
        setBreakpoints(new Set());
        setAiAnalysisReport(null);
        setCodeByLang((prev) => ({ ...prev, [generated.language]: generated.code }));
        if (generated.language !== language) {
          setLanguage(generated.language);
        }
        await runCodeTrace(generated.language, generated.code);
      } else {
        setDocText(trimmed);
        setChaosScenario('normal');
        const diagram = await analyzeDocWithAi(trimmed, aiConfig, hasServerGeminiKey);
        setNetDiagram(diagram);
        setNetStepIdx(0);
        setNetError(null);
      }
    } catch (err) {
      setAiPromptError(err instanceof Error ? err.message : 'AI prompt execution failed');
    } finally {
      setIsGeneratingPrompt(false);
    }
  };

  const handleGenerateEdgeCase = async () => {
    if (!aiReady) {
      setShowSettings(true);
      return;
    }
    setAiPromptError(null);
    setIsGeneratingPrompt(true);
    setIsPlaying(false);
    try {
      const updated = await generateEdgeCaseForCode(
        currentCode,
        language,
        aiConfig,
        hasServerGeminiKey
      );
      setCodeByLang((prev) => ({ ...prev, [updated.language]: updated.code }));
      await runCodeTrace(updated.language, updated.code);
      showToast('Loaded tricky edge-case input!');
    } catch (err) {
      setAiPromptError(err instanceof Error ? err.message : 'Edge-case generation failed');
    } finally {
      setIsGeneratingPrompt(false);
    }
  };

  const handleToggleBreakpoint = (line: number) => {
    setBreakpoints((prev) => {
      const next = new Set(prev);
      if (next.has(line)) next.delete(line);
      else next.add(line);
      return next;
    });
  };

  const handleJumpNextBreakpoint = () => {
    if (!traceResult || breakpoints.size === 0) return;
    setIsPlaying(false);
    for (let i = codeStepIdx + 1; i < traceResult.steps.length; i++) {
      if (breakpoints.has(traceResult.steps[i].line)) {
        setCodeStepIdx(i);
        return;
      }
    }
    // Jump to end if no later breakpoint hit
    setCodeStepIdx(Math.max(0, traceResult.steps.length - 1));
    showToast('Reached end of trace');
  };

  const handleShareLink = async () => {
    const hash = encodeShareHash(
      mode === 'code'
        ? { mode, language, code: currentCode, step: codeStepIdx }
        : { mode, docText, step: netStepIdx }
    );
    window.history.replaceState(null, '', hash);
    try {
      await navigator.clipboard.writeText(window.location.href);
      showToast('Share link copied!');
    } catch {
      showToast('Share link updated in URL');
    }
  };

  const handleCopyMermaid = async () => {
    const mmd = diagramToMermaid(effectiveDiagram);
    try {
      await navigator.clipboard.writeText(mmd);
      showToast('Mermaid copied!');
    } catch {
      showToast('Mermaid copy failed');
    }
  };

  const handleExportSvg = () => {
    const svg = stageRef.current?.querySelector('svg');
    if (!svg) {
      showToast('Switch to Topology, Sequence, or Graph tab to export SVG');
      return;
    }
    const serialized = new XMLSerializer().serializeToString(svg);
    const blob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `flowlens-${mode}.svg`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('SVG downloaded!');
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">
            <Workflow size={18} />
          </div>
          <div className="brand-text">
            <span className="brand-title">FlowLens</span>
            <span className="brand-sub">Code-Line Element Trace &amp; Network Visualizer</span>
          </div>
        </div>

        <div className="mode-switch">
          <button
            type="button"
            className={`mode-btn ${mode === 'code' ? 'active' : ''}`}
            onClick={() => {
              setIsPlaying(false);
              setMode('code');
            }}
          >
            <Code2 size={15} />
            Code Line Trace
          </button>
          <button
            type="button"
            className={`mode-btn ${mode === 'network' ? 'active' : ''}`}
            onClick={() => {
              setIsPlaying(false);
              setMode('network');
            }}
          >
            <Network size={15} />
            Network &amp; Doc Visualizer
          </button>
        </div>

        <div className="topbar-actions">
          {toastMsg && (
            <span className="badge badge-emerald">
              <Check size={11} />
              {toastMsg}
            </span>
          )}
          <span className={`badge ${aiReady ? 'badge-violet' : 'badge-emerald'}`}>
            {aiReady ? 'Gemini AI Connected' : 'Offline Mode Ready'}
          </span>
          <button type="button" className="btn" onClick={() => void handleShareLink()} title="Copy shareable URL">
            <Share2 size={14} />
            Share
          </button>
          <button type="button" className="btn" onClick={() => setShowSettings(true)}>
            <Settings size={14} />
            AI Settings
          </button>
        </div>
      </header>

      <main
        className="workspace"
        style={{ gridTemplateColumns: `${splitPct}% 6px 1fr` }}
      >
        {/* LEFT PANE: INPUT */}
        <section className="pane pane-left">
          <div className="ai-prompt-bar">
            <Sparkles size={15} color="var(--accent-violet)" style={{ flexShrink: 0 }} />
            {mode === 'code' && (
              <select
                className="ai-mode-select"
                value={aiPromptAction}
                onChange={(e) => setAiPromptAction(e.target.value as 'new' | 'modify' | 'analyze')}
                aria-label="AI prompt mode"
              >
                <option value="new">New Code</option>
                <option value="modify">Edit / Convert</option>
                <option value="analyze">Find Errors / Fix</option>
              </select>
            )}
            <input
              type="text"
              className="ai-prompt-input"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleRunAiPrompt();
                }
              }}
              placeholder={
                mode === 'code'
                  ? aiPromptAction === 'analyze'
                    ? 'Ask AI to find/fix bugs in your live code (e.g. "find errors and fix")...'
                    : aiPromptAction === 'modify'
                      ? 'Modify or convert current code (e.g. "convert to Java" or "handle duplicates")...'
                      : 'Ask AI to create, analyze, or fix code (e.g. "find bugs" or "Python BFS")...'
                  : 'Ask AI to generate a network flow (e.g. "Kafka consumer group rebalance")...'
              }
              aria-label="AI prompt to generate and execute flow"
            />
            <button
              type="button"
              className="btn btn-accent"
              onClick={() => void handleRunAiPrompt()}
              disabled={isGeneratingPrompt || isAnalyzingCode || !aiPrompt.trim()}
              style={{ whiteSpace: 'nowrap' }}
            >
              <Sparkles size={13} />
              {isGeneratingPrompt || isAnalyzingCode
                ? 'Analyzing...'
                : aiPromptAction === 'analyze'
                  ? 'Analyze Code'
                  : 'Generate & Run'}
            </button>
            {mode === 'code' && (
              <button
                type="button"
                className="btn"
                onClick={() => void handleGenerateEdgeCase()}
                disabled={isGeneratingPrompt}
                title="Ask AI to swap in a tricky edge-case input and re-run"
                style={{ whiteSpace: 'nowrap' }}
              >
                <Wand2 size={13} />
                Edge Case
              </button>
            )}
          </div>
          {aiPromptError && (
            <div className="ai-prompt-error">
              <AlertTriangle size={13} />
              <span>{aiPromptError}</span>
            </div>
          )}

          {mode === 'code' ? (
            <>
              <CodeEditorPane
                language={language}
                code={currentCode}
                activeLine={activeCodeStep?.line}
                nextLine={nextCodeStep?.line}
                focusLine={focusEditorLine}
                inlineLineNotes={inlineLineNotes}
                breakpoints={breakpoints}
                diagnostics={mergedDiagnostics}
                onToggleBreakpoint={handleToggleBreakpoint}
                isRunning={isTracing}
                isAnalyzing={isAnalyzingCode}
                onLanguageChange={(lang) => {
                  setIsPlaying(false);
                  setBreakpoints(new Set());
                  setAiAnalysisReport(null);
                  setLanguage(lang);
                }}
                onCodeChange={(val) => {
                  setAiAnalysisReport(null);
                  setCodeByLang((prev) => ({ ...prev, [language]: val }));
                }}
                onRun={() => void runCodeTrace(language, currentCode)}
                onFindErrors={() => void handleFindErrors()}
                onSelectPreset={(presetId) => {
                  const found = CODE_PRESETS.find((p) => p.id === presetId);
                  if (found) {
                    setBreakpoints(new Set());
                    setAiAnalysisReport(null);
                    setCodeByLang((prev) => ({ ...prev, [language]: found.code }));
                    void runCodeTrace(language, found.code);
                  }
                }}
              />
              <DiagnosticsPanel
                diagnostics={localDiagnostics}
                aiReport={aiAnalysisReport}
                onJumpToLine={(line) => setFocusEditorLine((prev) => ({ line, seq: (prev?.seq ?? 0) + 1 }))}
                onApplyFix={(fixed) => void handleApplyAiFix(fixed)}
                onDismissAiReport={() => setAiAnalysisReport(null)}
              />
            </>
          ) : (
            <div className="code-container">
              <div className="pane-header">
                <div className="pane-title">
                  <FileText size={15} color="var(--accent-cyan)" />
                  Doc / YAML / Protocol Input
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <select
                    className="select-control"
                    value=""
                    onChange={(e) => {
                      const preset = NETWORK_PRESETS.find((p) => p.id === e.target.value);
                      if (preset) {
                        setIsPlaying(false);
                        setChaosScenario('normal');
                        setDocText(preset.docText);
                        setNetDiagram(preset.diagram);
                        setNetStepIdx(0);
                        setNetError(null);
                      }
                    }}
                    aria-label="Load network preset"
                  >
                    <option value="">Load concept preset...</option>
                    {NETWORK_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title} ({p.category})
                      </option>
                    ))}
                  </select>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".md,.txt,.log,.mmd,.yml,.yaml,.json"
                    style={{ display: 'none' }}
                    onChange={(e) => void handleFileUpload(e.target.files?.[0])}
                  />
                  <button
                    type="button"
                    className="btn"
                    onClick={() => fileInputRef.current?.click()}
                    title="Upload Markdown, Docker Compose, Kubernetes YAML, or OpenAPI"
                  >
                    <Upload size={14} />
                    Upload Doc/YAML
                  </button>
                </div>
              </div>

              <textarea
                className="doc-textarea"
                value={docText}
                onChange={(e) => setDocText(e.target.value)}
                placeholder={`Paste networking docs, Markdown, Docker Compose, Kubernetes YAML, OpenAPI, or arrow steps:\n\nClient -> DNS: Query api.example.com\nDNS -> Client: Return 93.184.216.34`}
                aria-label="Document or networking concept input"
              />

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 14px',
                  borderTop: '1px solid var(--border)',
                  background: '#0d1320',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                  Supports Markdown, Compose, K8s YAML, OpenAPI, or AI
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="btn btn-primary" onClick={handleVisualizeDocOffline}>
                    <Network size={14} />
                    Parse &amp; Visualize
                  </button>
                  <button
                    type="button"
                    className="btn btn-accent"
                    onClick={() => void handleVisualizeDocAi()}
                    disabled={isAnalyzingAi}
                  >
                    <Sparkles size={14} />
                    {isAnalyzingAi ? 'Analyzing...' : aiReady ? 'Analyze with Gemini' : 'AI Analyze'}
                  </button>
                </div>
              </div>

              {netError && (
                <div className="error-banner">
                  <AlertTriangle size={14} />
                  <span>{netError}</span>
                </div>
              )}
            </div>
          )}

          <PlaybackBar
            currentIndex={currentIndex}
            totalSteps={totalSteps}
            isPlaying={isPlaying}
            speedMs={speedMs}
            hasBreakpoints={mode === 'code' && breakpoints.size > 0}
            onPlayToggle={() => {
              if (currentIndex >= totalSteps - 1) {
                if (mode === 'code') setCodeStepIdx(0);
                else setNetStepIdx(0);
              }
              setIsPlaying((p) => !p);
            }}
            onStepBack={() => {
              setIsPlaying(false);
              if (mode === 'code') setCodeStepIdx((i) => Math.max(0, i - 1));
              else setNetStepIdx((i) => Math.max(0, i - 1));
            }}
            onStepForward={() => {
              setIsPlaying(false);
              if (mode === 'code') setCodeStepIdx((i) => Math.min(totalSteps - 1, i + 1));
              else setNetStepIdx((i) => Math.min(totalSteps - 1, i + 1));
            }}
            onJumpBreakpoint={mode === 'code' ? handleJumpNextBreakpoint : undefined}
            onReset={() => {
              setIsPlaying(false);
              if (mode === 'code') setCodeStepIdx(0);
              else setNetStepIdx(0);
            }}
            onSeek={(idx) => {
              setIsPlaying(false);
              setAiStepExplanation(null);
              if (mode === 'code') setCodeStepIdx(idx);
              else setNetStepIdx(idx);
            }}
            onSpeedChange={setSpeedMs}
          />
        </section>

        <div
          className={`split-resizer ${isDraggingSplit ? 'dragging' : ''}`}
          onMouseDown={() => setIsDraggingSplit(true)}
          title="Drag to resize panels"
        />

        {/* RIGHT PANE: VISUALIZATION STAGE */}
        <section className="pane viz-stage" ref={stageRef}>
          {mode === 'code' ? (
            <>
              <div className="narration-banner">
                <div className="narration-text">
                  <span className="badge badge-amber">
                    {activeCodeStep ? `Line ${activeCodeStep.line}` : 'Ready'}
                  </span>
                  {activeCodeStep && (
                    <span className="badge">{activeCodeStep.event.toUpperCase()}</span>
                  )}
                  <span>
                    {activeCodeStep?.description ?? 'Click "Visualize Execution" to step through your code.'}
                  </span>
                </div>
                <span className="badge badge-emerald">
                  <Cpu size={11} />
                  {traceResult?.engineLabel ?? 'Tracer Ready'}
                </span>
              </div>

              <div className="stage-subbar">
                <div className="subtab-group">
                  <button
                    type="button"
                    className={`subtab-btn ${codeViewTab === 'line-trace' ? 'active' : ''}`}
                    onClick={() => setCodeViewTab('line-trace')}
                  >
                    <Table2 size={13} />
                    Live Elements Trace
                  </button>
                  <button
                    type="button"
                    className={`subtab-btn ${codeViewTab === 'memory' ? 'active' : ''}`}
                    onClick={() => setCodeViewTab('memory')}
                  >
                    <Box size={13} />
                    Frames &amp; Heap Pointers
                  </button>
                  <button
                    type="button"
                    className={`subtab-btn ${codeViewTab === 'flow' ? 'active' : ''}`}
                    onClick={() => setCodeViewTab('flow')}
                  >
                    <GitBranch size={13} />
                    Control Flow Graph
                  </button>
                </div>
                <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                  Click gutter line # for breakpoints • ▶ executing • → next
                </span>
              </div>

              {codeViewTab === 'line-trace' ? (
                <LineElementTraceView
                  code={currentCode}
                  steps={traceResult?.steps ?? []}
                  currentIndex={codeStepIdx}
                  aiExplanation={aiStepExplanation}
                  isExplaining={isExplainingStep}
                  onExplainStep={() => void handleExplainCurrentStep()}
                  onAdvanceStep={() => setCodeStepIdx((i) => Math.min((traceResult?.steps.length ?? 1) - 1, i + 1))}
                />
              ) : codeViewTab === 'memory' ? (
                <div className="memory-viz-grid">
                  <MemoryGraphCanvas step={activeCodeStep} />

                  <div className="net-inspector-row">
                    <div className="inspector-col">
                      <div className="inspector-title">
                        <span>Print / Console Output</span>
                        <Terminal size={13} />
                      </div>
                      <div className="inspector-body">
                        {activeCodeStep?.stdout ? (
                          <div className="console-box">{activeCodeStep.stdout}</div>
                        ) : (
                          <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                            No stdout printed up to this step.
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="inspector-col">
                      <div className="inspector-title">
                        <span>Execution Step Timeline ({traceResult?.steps.length ?? 0} steps)</span>
                        <ListOrdered size={13} />
                      </div>
                      <div className="inspector-body">
                        {(traceResult?.steps ?? []).map((st) => (
                          <div
                            key={st.index}
                            className={`step-list-item ${st.index === codeStepIdx ? 'active' : ''}`}
                            onClick={() => {
                              setIsPlaying(false);
                              setCodeStepIdx(st.index);
                            }}
                          >
                            <span className="badge" style={{ minWidth: 26, justifyContent: 'center' }}>
                              {st.index + 1}
                            </span>
                            <div style={{ minWidth: 0, fontSize: 11.5 }}>
                              <span style={{ color: 'var(--accent-amber)', fontFamily: 'var(--font-mono)', marginRight: 6 }}>
                                L{st.line}
                              </span>
                              <span style={{ color: 'var(--text-primary)' }}>{st.description}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="viz-grid">
                  <CodeFlowCanvas
                    nodes={traceResult?.graph.nodes ?? []}
                    edges={traceResult?.graph.edges ?? []}
                    activeNodeId={activeCodeStep?.graphNodeId}
                    visitedNodeIds={visitedGraphNodeIds}
                    onSelectLine={(line) => {
                      const idx = traceResult?.steps.findIndex((s) => s.line === line) ?? -1;
                      if (idx !== -1) {
                        setIsPlaying(false);
                        setCodeStepIdx(idx);
                      }
                    }}
                  />

                  <div className="inspector-row">
                    <div className="inspector-col">
                      <div className="inspector-title">
                        <span>Variables ({topFrame?.name ?? 'scope'})</span>
                        <Activity size={13} />
                      </div>
                      <div className="inspector-body">
                        {topFrame && Object.keys(topFrame.locals).length > 0 ? (
                          Object.entries(topFrame.locals).map(([k, v]) => {
                            const isChanged = activeCodeStep?.changedVars.includes(k);
                            return (
                              <div key={k} className={`var-row ${isChanged ? 'changed' : ''}`}>
                                <span className="var-name">{k}</span>
                                <span className="var-val">
                                  {summarizeTraceValue(v, activeCodeStep?.heap ?? {})}
                                </span>
                              </div>
                            );
                          })
                        ) : (
                          <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>No local variables yet at this step.</div>
                        )}
                      </div>
                    </div>

                    <div className="inspector-col">
                      <div className="inspector-title">
                        <span>Call Stack ({activeCodeStep?.stack.length ?? 0})</span>
                        <Layers size={13} />
                      </div>
                      <div className="inspector-body">
                        {activeCodeStep?.stack.length ? (
                          [...activeCodeStep.stack].reverse().map((frame, i) => (
                            <div key={frame.id} className={`frame-card ${i === 0 ? 'top' : ''}`}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
                                <span style={{ color: i === 0 ? 'var(--accent-cyan)' : 'var(--text-primary)' }}>
                                  {frame.isGlobal ? frame.name : `${frame.name}()`}
                                </span>
                                <span style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                                  L{frame.line}
                                </span>
                              </div>
                              <div style={{ color: 'var(--text-secondary)', fontSize: 11, marginTop: 3, fontFamily: 'var(--font-mono)' }}>
                                {Object.keys(frame.locals).length > 0
                                  ? Object.entries(frame.locals)
                                      .slice(0, 4)
                                      .map(([k, v]) => `${k}=${summarizeTraceValue(v, activeCodeStep.heap)}`)
                                      .join(', ')
                                  : 'empty frame'}
                              </div>
                            </div>
                          ))
                        ) : (
                          <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>Call stack empty.</div>
                        )}
                      </div>
                    </div>

                    <div className="inspector-col">
                      <div className="inspector-title">
                        <span>Console Output</span>
                        <Terminal size={13} />
                      </div>
                      <div className="inspector-body">
                        {activeCodeStep?.stdout ? (
                          <div className="console-box">{activeCodeStep.stdout}</div>
                        ) : (
                          <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>No stdout printed up to this step.</div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="narration-banner">
                <div className="narration-text">
                  <span className="badge">{activeNetStep?.protocol ?? 'NET'}</span>
                  <span className="badge badge-violet">{activeNetStep?.osiLayer ?? 'Topology'}</span>
                  <strong>{activeNetStep?.title ?? effectiveDiagram.title}</strong>
                  <span style={{ color: 'var(--text-secondary)' }}>— {activeNetStep?.description ?? effectiveDiagram.summary}</span>
                </div>
                {activeNetStep?.latencyMs !== undefined && (
                  <span className={`badge ${activeNetStep.status === 'error' ? 'badge-rose' : 'badge-emerald'}`}>
                    {activeNetStep.latencyMs} ms RTT
                  </span>
                )}
              </div>

              <div className="stage-subbar">
                <div className="subtab-group">
                  <button
                    type="button"
                    className={`subtab-btn ${netViewTab === 'topology' ? 'active' : ''}`}
                    onClick={() => setNetViewTab('topology')}
                  >
                    <Network size={13} />
                    Animated Topology
                  </button>
                  <button
                    type="button"
                    className={`subtab-btn ${netViewTab === 'sequence' ? 'active' : ''}`}
                    onClick={() => setNetViewTab('sequence')}
                  >
                    <ListOrdered size={13} />
                    Sequence Swimlane
                  </button>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, color: 'var(--text-secondary)' }}>
                    <Flame size={12} color="var(--accent-rose)" />
                    Chaos:
                  </span>
                  <select
                    className="select-control"
                    value={chaosScenario}
                    onChange={(e) => {
                      setIsPlaying(false);
                      setChaosScenario(e.target.value as ChaosScenario);
                      setNetStepIdx(0);
                    }}
                    aria-label="Failure chaos simulation"
                  >
                    <option value="normal">Normal Flow</option>
                    <option value="packet-loss">Packet Loss + Retry</option>
                    <option value="timeout">504 Timeout + Fallback</option>
                    <option value="tls-error">TLS Cert Expired</option>
                  </select>

                  <button type="button" className="btn" style={{ padding: '4px 9px', fontSize: 11.5 }} onClick={() => void handleCopyMermaid()}>
                    <Copy size={12} />
                    Mermaid
                  </button>
                  <button type="button" className="btn" style={{ padding: '4px 9px', fontSize: 11.5 }} onClick={handleExportSvg}>
                    <Download size={12} />
                    SVG
                  </button>
                </div>
              </div>

              <div className="viz-grid">
                {netViewTab === 'topology' ? (
                  <NetworkCanvas diagram={effectiveDiagram} currentStep={activeNetStep} stepIndex={netStepIdx} />
                ) : (
                  <NetworkSequenceCanvas
                    diagram={effectiveDiagram}
                    stepIndex={netStepIdx}
                    onSelectStep={(idx) => {
                      setIsPlaying(false);
                      setNetStepIdx(idx);
                    }}
                  />
                )}

                <NetworkDetailInspector
                  diagram={effectiveDiagram}
                  activeStep={activeNetStep}
                  stepIndex={netStepIdx}
                  onSelectStep={(idx) => {
                    setIsPlaying(false);
                    setNetStepIdx(idx);
                  }}
                />
              </div>
            </>
          )}
        </section>
      </main>

      {showSettings && (
        <SettingsModal
          config={aiConfig}
          hasServerGeminiKey={hasServerGeminiKey}
          onSave={handleSaveAiConfig}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}
export default App;

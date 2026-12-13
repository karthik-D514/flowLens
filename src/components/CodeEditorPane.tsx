import { useEffect, useRef, type ReactNode } from 'react';
import { Bug, Play, Sparkles } from 'lucide-react';
import { CODE_PRESETS } from '../data/presets';
import type { CodeDiagnostic, CodeLanguage } from '../types';

interface CodeEditorPaneProps {
  language: CodeLanguage;
  code: string;
  activeLine?: number;
  nextLine?: number;
  focusLine?: { line: number; seq: number } | null;
  inlineLineNotes?: Record<number, string>;
  breakpoints?: Set<number>;
  diagnostics?: CodeDiagnostic[];
  onToggleBreakpoint?: (line: number) => void;
  isRunning: boolean;
  isAnalyzing?: boolean;
  onLanguageChange: (lang: CodeLanguage) => void;
  onCodeChange: (code: string) => void;
  onRun: () => void;
  onFindErrors?: () => void;
  onSelectPreset: (presetId: string) => void;
}

const LANGS: { id: CodeLanguage; label: string }[] = [
  { id: 'python', label: 'Python' },
  { id: 'javascript', label: 'JavaScript' },
  { id: 'java', label: 'Java' },
];

const KEYWORDS: Record<CodeLanguage, Set<string>> = {
  python: new Set([
    'def', 'return', 'if', 'elif', 'else', 'for', 'while', 'in', 'not', 'and', 'or',
    'class', 'break', 'continue', 'pass', 'True', 'False', 'None', 'import', 'from', 'as', 'self',
  ]),
  javascript: new Set([
    'function', 'return', 'if', 'else', 'for', 'while', 'do', 'of', 'in', 'const', 'let', 'var',
    'class', 'constructor', 'new', 'this', 'break', 'continue', 'switch', 'case', 'default',
    'try', 'catch', 'finally', 'true', 'false', 'null', 'undefined',
  ]),
  java: new Set([
    'public', 'private', 'protected', 'static', 'final', 'class', 'void', 'return', 'if', 'else',
    'for', 'while', 'new', 'this', 'break', 'continue', 'true', 'false', 'null', 'int', 'double',
    'float', 'long', 'boolean', 'char', 'String', 'var', 'ArrayList', 'HashMap', 'HashSet', 'Stack',
  ]),
};

function highlightLine(line: string, lang: CodeLanguage): ReactNode {
  if (!line) return ' ';
  const kwSet = KEYWORDS[lang];
  const tokens: ReactNode[] = [];
  let i = 0;
  let k = 0;

  while (i < line.length) {
    // Comments
    if ((lang === 'python' && line[i] === '#') || (lang !== 'python' && line[i] === '/' && line[i + 1] === '/')) {
      tokens.push(
        <span key={k++} className="tok-comment">
          {line.slice(i)}
        </span>
      );
      break;
    }
    // Strings
    if (line[i] === '"' || line[i] === "'") {
      const q = line[i];
      let j = i + 1;
      while (j < line.length && line[j] !== q) {
        if (line[j] === '\\') j++;
        j++;
      }
      const str = line.slice(i, j + 1);
      tokens.push(
        <span key={k++} className="tok-string">
          {str}
        </span>
      );
      i = j + 1;
      continue;
    }
    // Numbers
    if (/[0-9]/.test(line[i]) && (i === 0 || !/[a-zA-Z0-9_]/.test(line[i - 1]))) {
      let j = i;
      while (j < line.length && /[0-9.]/.test(line[j])) j++;
      tokens.push(
        <span key={k++} className="tok-number">
          {line.slice(i, j)}
        </span>
      );
      i = j;
      continue;
    }
    // Identifiers / Keywords / Function calls
    if (/[a-zA-Z_]/.test(line[i])) {
      let j = i;
      while (j < line.length && /[a-zA-Z0-9_]/.test(line[j])) j++;
      const word = line.slice(i, j);
      if (kwSet.has(word)) {
        tokens.push(
          <span key={k++} className="tok-keyword">
            {word}
          </span>
        );
      } else if (line[j] === '(') {
        tokens.push(
          <span key={k++} className="tok-fn">
            {word}
          </span>
        );
      } else {
        tokens.push(word);
      }
      i = j;
      continue;
    }
    // Plain char
    let j = i + 1;
    while (j < line.length && !/[a-zA-Z0-9_"'#/]/.test(line[j])) j++;
    tokens.push(line.slice(i, j));
    i = j;
  }

  return tokens;
}

export function CodeEditorPane({
  language,
  code,
  activeLine,
  nextLine,
  focusLine,
  inlineLineNotes,
  breakpoints,
  diagnostics,
  onToggleBreakpoint,
  isRunning,
  isAnalyzing,
  onLanguageChange,
  onCodeChange,
  onRun,
  onFindErrors,
  onSelectPreset,
}: CodeEditorPaneProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const lines = code.split(/\r?\n/);
  const presetsForLang = CODE_PRESETS.filter((p) => p.language === language);

  const diagByLine = new Map<number, CodeDiagnostic>();
  for (const d of diagnostics ?? []) {
    const existing = diagByLine.get(d.line);
    if (!existing || (existing.severity !== 'error' && d.severity === 'error')) {
      diagByLine.set(d.line, d);
    }
  }

  // Auto-scroll active line or focused diagnostic line into view
  useEffect(() => {
    const targetLine = focusLine?.line ?? activeLine;
    const scroller = scrollRef.current;
    if (!scroller || !targetLine) return;
    const lineTop = (targetLine - 1) * 22 + 12;
    const viewTop = scroller.scrollTop;
    const viewBottom = viewTop + scroller.clientHeight;
    if (focusLine || lineTop < viewTop + 30 || lineTop > viewBottom - 54) {
      scroller.scrollTo({
        top: Math.max(0, lineTop - scroller.clientHeight / 2 + 11),
        behavior: 'smooth',
      });
    }
  }, [activeLine, focusLine]);

  return (
    <div className="code-container">
      <div className="pane-header">
        <div className="lang-pills">
          {LANGS.map((l) => (
            <button
              key={l.id}
              type="button"
              className={`lang-pill ${language === l.id ? 'active' : ''}`}
              onClick={() => onLanguageChange(l.id)}
            >
              {l.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <select
            className="select-control"
            value=""
            onChange={(e) => {
              if (e.target.value) onSelectPreset(e.target.value);
            }}
            aria-label="Load code example"
          >
            <option value="">Load example...</option>
            {presetsForLang.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>

          {onFindErrors && (
            <button
              type="button"
              className="btn"
              onClick={onFindErrors}
              disabled={isAnalyzing}
              title="Analyze live IDE code for syntax, runtime, and logic bugs"
            >
              <Bug size={14} color="#fb7185" />
              {isAnalyzing ? 'Analyzing...' : 'Find Errors'}
            </button>
          )}

          <button
            type="button"
            className="btn btn-primary"
            onClick={onRun}
            disabled={isRunning}
          >
            {isRunning ? <Sparkles size={14} /> : <Play size={14} />}
            {isRunning ? 'Tracing...' : 'Visualize Execution'}
          </button>
        </div>
      </div>

      <div className="code-scroll" ref={scrollRef}>
        <div className="code-editor-wrap" style={{ minHeight: Math.max(360, lines.length * 22 + 32) }}>
          <div className="gutter">
            {lines.map((_, idx) => {
              const lineNo = idx + 1;
              const isActive = activeLine === lineNo;
              const isNext = nextLine === lineNo && nextLine !== activeLine;
              const hasBp = breakpoints?.has(lineNo);
              const lineDiag = diagByLine.get(lineNo);
              return (
                <div
                  key={lineNo}
                  className={`gutter-line ${isActive ? 'active-line' : isNext ? 'next-line' : ''} ${lineDiag ? `diag-gutter-${lineDiag.severity}` : ''}`}
                  onClick={() => onToggleBreakpoint?.(lineNo)}
                  title={lineDiag ? `${lineDiag.severity.toUpperCase()}: ${lineDiag.message}` : 'Click to toggle breakpoint'}
                  style={{ cursor: 'pointer' }}
                >
                  {lineDiag && (
                    <span className={`diag-gutter-mark ${lineDiag.severity}`}>
                      {lineDiag.severity === 'error' ? '✖' : '⚠'}
                    </span>
                  )}
                  {hasBp && <span className="bp-dot" aria-label={`Breakpoint line ${lineNo}`} />}
                  {isActive && <span style={{ color: 'var(--accent-amber)', fontSize: 10 }}>▶</span>}
                  {!isActive && isNext && <span style={{ color: 'var(--accent-emerald)', fontSize: 10 }}>→</span>}
                  <span>{lineNo}</span>
                </div>
              );
            })}
          </div>

          <div className="code-lines-layer">
            {lines.map((lineText, idx) => {
              const lineNo = idx + 1;
              const isActive = activeLine === lineNo;
              const isNext = nextLine === lineNo && nextLine !== activeLine;
              const note = inlineLineNotes?.[lineNo];
              const lineDiag = diagByLine.get(lineNo);
              return (
                <div
                  key={lineNo}
                  className={`code-highlight-row syntax-row ${isActive ? 'active-line' : isNext ? 'next-line' : ''} ${lineDiag ? `diag-row-${lineDiag.severity}` : ''}`}
                >
                  <span>{highlightLine(lineText, language)}</span>
                  {note && (
                    <span className={`inline-trace-note ${isActive ? 'active' : ''}`}>
                      {'  // '}
                      {note}
                    </span>
                  )}
                </div>
              );
            })}
            <textarea
              className="code-textarea transparent-ink"
              value={code}
              onChange={(e) => onCodeChange(e.target.value)}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              aria-label={`${language} code editor`}
              onKeyDown={(e) => {
                if (e.key === 'Tab') {
                  e.preventDefault();
                  const el = e.currentTarget;
                  const start = el.selectionStart;
                  const end = el.selectionEnd;
                  const nextVal = code.slice(0, start) + '    ' + code.slice(end);
                  onCodeChange(nextVal);
                  requestAnimationFrame(() => {
                    el.selectionStart = el.selectionEnd = start + 4;
                  });
                } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  onRun();
                }
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

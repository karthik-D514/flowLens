import { AlertCircle, AlertTriangle, CheckCircle2, Info, Sparkles, Wand2, X } from 'lucide-react';
import type { CodeAnalysisReport, CodeDiagnostic } from '../types';

interface DiagnosticsPanelProps {
  diagnostics: CodeDiagnostic[];
  aiReport: CodeAnalysisReport | null;
  onJumpToLine: (line: number) => void;
  onApplyFix?: (fixedCode: string) => void;
  onDismissAiReport?: () => void;
}

export function DiagnosticsPanel({
  diagnostics,
  aiReport,
  onJumpToLine,
  onApplyFix,
  onDismissAiReport,
}: DiagnosticsPanelProps) {
  const merged = [...diagnostics];
  if (aiReport) {
    for (const aiDiag of aiReport.issues) {
      const dup = merged.some(
        (d) => d.line === aiDiag.line && d.message.toLowerCase() === aiDiag.message.toLowerCase()
      );
      if (!dup) merged.push(aiDiag);
    }
  }

  const errCount = merged.filter((d) => d.severity === 'error').length;
  const warnCount = merged.filter((d) => d.severity === 'warning').length;

  if (merged.length === 0 && !aiReport) {
    return (
      <div className="diag-bar-ok">
        <CheckCircle2 size={13} color="var(--accent-emerald)" />
        <span>0 errors detected in editor</span>
      </div>
    );
  }

  return (
    <div className="diag-panel">
      <div className="diag-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 700, fontSize: 11.5, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            IDE Diagnostics
          </span>
          {errCount > 0 && <span className="badge badge-rose">{errCount} Error{errCount > 1 ? 's' : ''}</span>}
          {warnCount > 0 && <span className="badge badge-amber">{warnCount} Warning{warnCount > 1 ? 's' : ''}</span>}
          {errCount === 0 && warnCount === 0 && (
            <span className="badge badge-emerald">Clean</span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {aiReport?.fixedCode && onApplyFix && (
            <button
              type="button"
              className="btn btn-primary"
              style={{ padding: '3px 9px', fontSize: 11.5 }}
              onClick={() => onApplyFix(aiReport.fixedCode!)}
            >
              <Wand2 size={12} />
              Apply AI Fix &amp; Re-Run
            </button>
          )}
          {aiReport && onDismissAiReport && (
            <button
              type="button"
              className="btn btn-icon"
              style={{ width: 24, height: 24 }}
              onClick={onDismissAiReport}
              title="Clear AI report"
            >
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      {aiReport && (
        <div className="diag-ai-summary">
          <Sparkles size={13} color="var(--accent-violet)" style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{aiReport.summary}</span>
        </div>
      )}

      {merged.length > 0 && (
        <div className="diag-list">
          {merged.map((d) => (
            <div
              key={d.id}
              className={`diag-item ${d.severity}`}
              onClick={() => onJumpToLine(d.line)}
              title="Click to scroll to line"
            >
              {d.severity === 'error' ? (
                <AlertCircle size={13} color="#fb7185" style={{ flexShrink: 0, marginTop: 2 }} />
              ) : d.severity === 'warning' ? (
                <AlertTriangle size={13} color="#fbbf24" style={{ flexShrink: 0, marginTop: 2 }} />
              ) : (
                <Info size={13} color="#38bdf8" style={{ flexShrink: 0, marginTop: 2 }} />
              )}
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span className="diag-line-tag">L{d.line}</span>
                  <span className="diag-source-tag">{d.source}</span>
                  <span style={{ color: 'var(--text-primary)' }}>{d.message}</span>
                </div>
                {d.suggestion && (
                  <div style={{ color: 'var(--text-secondary)', fontSize: 11, marginTop: 2 }}>
                    Fix: {d.suggestion}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

import { KeyRound, X } from 'lucide-react';
import { useState } from 'react';
import type { AiProviderConfig } from '../types';

interface SettingsModalProps {
  config: AiProviderConfig;
  hasServerGeminiKey?: boolean;
  onSave: (cfg: AiProviderConfig) => void;
  onClose: () => void;
}

export function SettingsModal({ config, hasServerGeminiKey, onSave, onClose }: SettingsModalProps) {
  const [draft, setDraft] = useState<AiProviderConfig>(config);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15 }}>
            <KeyRound size={17} color="var(--accent-cyan)" />
            Hybrid AI Analyzer Settings
          </div>
          <button type="button" className="btn btn-icon" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 0, lineHeight: 1.5 }}>
          {hasServerGeminiKey
            ? 'A Gemini API key is active on your local server (.env.local). You can override it below or switch providers.'
            : 'FlowLens works offline out-of-the-box. Optionally add a Gemini or OpenAI-compatible API key (stored in localStorage) for AI diagramming and step explanations.'}
        </p>

        <div className="form-field">
          <label className="form-label">Provider</label>
          <select
            className="form-input"
            value={draft.provider}
            onChange={(e) => {
              const p = e.target.value as 'gemini' | 'openai';
              setDraft({
                ...draft,
                provider: p,
                model: p === 'gemini' ? 'gemini-flash-latest' : 'gpt-4o-mini',
              });
            }}
          >
            <option value="gemini">Google Gemini API</option>
            <option value="openai">OpenAI / Compatible API</option>
          </select>
        </div>

        <div className="form-field">
          <label className="form-label">Model</label>
          <input
            className="form-input"
            value={draft.model}
            onChange={(e) => setDraft({ ...draft, model: e.target.value })}
            placeholder={draft.provider === 'gemini' ? 'gemini-flash-latest' : 'gpt-4o-mini'}
          />
        </div>

        <div className="form-field">
          <label className="form-label">API Key</label>
          <input
            type="password"
            className="form-input"
            value={draft.apiKey}
            onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
            placeholder="Paste your API key (optional)"
          />
        </div>

        {draft.provider === 'openai' && (
          <div className="form-field">
            <label className="form-label">Base URL (optional)</label>
            <input
              className="form-input"
              value={draft.baseUrl || ''}
              onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
              placeholder="https://api.openai.com/v1"
            />
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
          <button
            type="button"
            className="btn"
            onClick={() => {
              onSave({ provider: draft.provider, apiKey: '', model: draft.model, baseUrl: draft.baseUrl });
              onClose();
            }}
          >
            Clear Key
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              onSave(draft);
              onClose();
            }}
          >
            Save Settings
          </button>
        </div>
      </div>
    </div>
  );
}

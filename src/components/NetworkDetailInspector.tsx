import { Activity, Cpu, Database, Network } from 'lucide-react';
import { getOsiEncapsulationStack } from '../engines/networkParser';
import type { NetDiagram, NetStep, NodeStateTable } from '../types';

interface NetworkDetailInspectorProps {
  diagram: NetDiagram;
  activeStep: NetStep | undefined;
  stepIndex: number;
  onSelectStep: (idx: number) => void;
}

function renderLayerSection(
  badge: string,
  title: string,
  fields: Record<string, string> | undefined,
  changedSet: Set<string>
) {
  if (!fields || Object.keys(fields).length === 0) return null;
  return (
    <div className="wire-layer-group">
      <div className="wire-layer-head">
        <span className="osi-badge">{badge}</span>
        <span>{title}</span>
      </div>
      <div className="wire-fields-grid">
        {Object.entries(fields).map(([k, v]) => {
          const isChanged = changedSet.has(k);
          return (
            <div key={k} className={`wire-field-row ${isChanged ? 'mutated' : ''}`}>
              <span className="wire-field-key">{k}</span>
              <span className="wire-field-val">{v}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function NetworkDetailInspector({
  diagram,
  activeStep,
  stepIndex,
  onSelectStep,
}: NetworkDetailInspectorProps) {
  // Accumulate live node tables up to current step
  const liveTables: Record<string, NodeStateTable> = {};
  for (let i = 0; i <= stepIndex && i < diagram.steps.length; i++) {
    const tables = diagram.steps[i].nodeTables;
    if (tables) {
      for (const [nodeId, tbl] of Object.entries(tables)) {
        liveTables[nodeId] = tbl;
      }
    }
  }

  let cumulativeRtt = 0;
  const cumulativeByStep = diagram.steps.map((st) => {
    cumulativeRtt += st.latencyMs ?? 0;
    return cumulativeRtt;
  });

  const changedSet = new Set(activeStep?.wireFrame?.changedFields ?? []);
  const hasWireFrame = Boolean(
    activeStep?.wireFrame &&
      (activeStep.wireFrame.l7 || activeStep.wireFrame.l4 || activeStep.wireFrame.l3 || activeStep.wireFrame.l2)
  );
  const osiLayers = getOsiEncapsulationStack(activeStep);

  return (
    <div className="net-inspector-3col">
      {/* Col 1: Flow Sequence + Cumulative RTT */}
      <div className="inspector-col">
        <div className="inspector-title">
          <span>Hop Sequence ({diagram.steps.length})</span>
          <Network size={13} />
        </div>
        <div className="inspector-body">
          {diagram.steps.map((st, idx) => (
            <div
              key={st.index}
              className={`step-list-item ${idx === stepIndex ? 'active' : ''}`}
              onClick={() => onSelectStep(idx)}
            >
              <span
                className={`badge ${st.status === 'error' ? 'badge-rose' : st.status === 'warning' ? 'badge-amber' : ''}`}
                style={{ minWidth: 26, justifyContent: 'center' }}
              >
                {idx + 1}
              </span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                  <span style={{ fontWeight: 600, fontSize: 12 }}>{st.title}</span>
                  <span style={{ fontSize: 10.5, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                    +{st.latencyMs ?? 0}ms (Σ{cumulativeByStep[idx]}ms)
                  </span>
                </div>
                <div style={{ color: 'var(--text-secondary)', fontSize: 11.5 }}>{st.packetLabel}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Col 2: Wireshark Packet Dissector (L2 - L7) */}
      <div className="inspector-col">
        <div className="inspector-title">
          <span>Packet Dissector (Wire Frame)</span>
          <Activity size={13} />
        </div>
        <div className="inspector-body">
          {activeStep ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {hasWireFrame ? (
                <>
                  {renderLayerSection('L7', 'Application / Session', activeStep.wireFrame?.l7, changedSet)}
                  {renderLayerSection('L4', 'Transport (TCP / UDP)', activeStep.wireFrame?.l4, changedSet)}
                  {renderLayerSection('L3', 'Network (IPv4 / ARP)', activeStep.wireFrame?.l3, changedSet)}
                  {renderLayerSection('L2', 'Data Link (Ethernet)', activeStep.wireFrame?.l2, changedSet)}
                </>
              ) : (
                <>
                  {activeStep.headers &&
                    Object.entries(activeStep.headers).map(([hk, hv]) => (
                      <div key={hk} className="var-row">
                        <span className="var-name">{hk}</span>
                        <span className="var-val">{hv}</span>
                      </div>
                    ))}
                  <div className="osi-stack">
                    {osiLayers.map((l) => (
                      <div key={l.layer} className={`osi-layer-row ${l.active ? 'active' : ''}`}>
                        <span className="osi-badge">{l.layer}</span>
                        <span style={{ fontWeight: 600, minWidth: 85 }}>{l.name}</span>
                        <span style={{ color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)', fontSize: 11 }}>
                          {l.detail}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
              {activeStep.payload && (
                <div
                  style={{
                    marginTop: 2,
                    padding: 7,
                    borderRadius: 7,
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border)',
                    fontFamily: 'var(--font-mono)',
                    fontSize: 11,
                    color: 'var(--accent-emerald)',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {activeStep.payload}
                </div>
              )}
            </div>
          ) : (
            <div style={{ color: 'var(--text-muted)' }}>Select a hop to dissect packet headers.</div>
          )}
        </div>
      </div>

      {/* Col 3: Live Node Internal Tables & Protocol Mechanics */}
      <div className="inspector-col">
        <div className="inspector-title">
          <span>Node Tables &amp; Protocol Mechanics</span>
          <Database size={13} />
        </div>
        <div className="inspector-body">
          {activeStep?.technicalDetail && (
            <div className="tech-detail-callout">
              <Cpu size={13} color="var(--accent-cyan)" style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{activeStep.technicalDetail}</span>
            </div>
          )}

          {Object.keys(liveTables).length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {Object.entries(liveTables).map(([nodeId, tbl]) => {
                const updatedNow = Boolean(activeStep?.nodeTables?.[nodeId]);
                return (
                  <div key={nodeId} className={`node-table-card ${updatedNow ? 'updated' : ''}`}>
                    <div className="node-table-title">{tbl.title}</div>
                    {tbl.rows.map((r) => (
                      <div key={r.key} className={`node-table-row ${r.highlight && updatedNow ? 'hl' : ''}`}>
                        <span className="nt-key">{r.key}</span>
                        <span className="nt-val">{r.value}</span>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          ) : (
            <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>
              Live routing tables, NAT mappings, TCB sockets, and DNS/Redis caches appear here as packets arrive.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

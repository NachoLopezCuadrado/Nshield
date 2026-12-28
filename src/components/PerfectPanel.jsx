import React, { useEffect, useRef, useState } from 'react';
import {
  WandSparkles, CircleCheck, TriangleAlert, LoaderCircle, Circle, CircleMinus,
  KeyRound, ShieldCheck, HardDrive, Sparkles, RefreshCw, Wrench, ExternalLink,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import ConfirmModal from './ConfirmModal';

const GROUPS = {
  clean: 'Limpieza',
  optimize: 'Optimización',
  security: 'Seguridad',
  check: 'Comprobación',
};

function StepIcon({ status }) {
  if (status === 'running') return <LoaderCircle size={18} className="spinning" color="var(--accent-cyan)" />;
  if (status === 'done') return <CircleCheck size={18} color="var(--accent-green)" />;
  if (status === 'warning') return <TriangleAlert size={18} color="var(--accent-orange)" />;
  if (status === 'skipped') return <CircleMinus size={18} color="var(--text-muted)" />;
  return <Circle size={18} color="var(--text-muted)" />;
}

function FixButtons({ fixes, onFix, disabled }) {
  if (!fixes || !fixes.length) return null;
  return fixes.map((f) => (
    <button key={f.id} className="perfect-fix" onClick={() => onFix(f)} disabled={disabled}>
      {f.manual ? <ExternalLink size={13} /> : <Wrench size={13} />}
      {f.label}
    </button>
  ));
}

export default function PerfectPanel({ onNavigate }) {
  const { addToast } = useToast();
  const [steps, setSteps] = useState([]);
  const [running, setRunning] = useState(false);
  const [summary, setSummary] = useState(null);
  const [priv, setPriv] = useState(null);
  const [privBusy, setPrivBusy] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const live = useRef(false); // a progress message arrived: newer than the saved state

  const refreshPriv = async () => {
    try { setPriv(await window.macshield.privStatus()); } catch { setPriv(null); }
  };

  useEffect(() => {
    refreshPriv();
    const off = window.macshield.onPerfectProgress((msg) => {
      live.current = true;
      if (msg.type === 'plan') { setSteps(msg.steps); setSummary(null); setRunning(true); }
      if (msg.type === 'step') setSteps((prev) => prev.map((s) => (s.id === msg.step.id ? msg.step : s)));
      if (msg.type === 'done') { setSummary(msg.summary); setSteps(msg.summary.steps); setRunning(false); }
      if (msg.type === 'error') setRunning(false);
    });
    // Coming back from another panel: show the last report, with its buttons.
    window.macshield.perfectState().then((st) => {
      if (!st || live.current) return;
      setSteps(st.steps);
      setSummary(st.summary);
      setRunning(st.running);
    }).catch(() => {});
    return off;
  }, []);

  const run = async () => {
    setRunning(true);
    setSummary(null);
    setSteps([]);
    try {
      const res = await window.macshield.perfectRun();
      if (res && res.error) addToast({ type: 'error', message: res.error });
    } catch (e) {
      addToast({ type: 'error', message: e.message });
    }
    setRunning(false);
  };

  // Every button on a warning ends here. The step's new state arrives as progress.
  const report = async (promise) => {
    try {
      const r = await promise;
      if (!r.cancelled) addToast({ type: !r.success ? 'error' : r.manual ? 'info' : 'success', message: r.message, duration: r.manual ? 10000 : undefined });
    } catch (e) {
      addToast({ type: 'error', message: e.message });
    }
    refreshPriv();
  };
  const applyFix = (fix) => report(window.macshield.perfectFix(fix.id));
  const onFix = (fix) => (fix.confirm ? setConfirm(fix) : applyFix(fix));
  const recheck = (stepId) => report(window.macshield.perfectRecheck(stepId));
  const isBusy = (stepId) => steps.some((s) => s.id === stepId && s.status === 'running');
  const fixing = !running && steps.some((s) => s.status === 'running');

  const togglePriv = async () => {
    setPrivBusy(true);
    const installed = priv && priv.installed && !priv.outdated;
    const r = installed ? await window.macshield.privUninstall() : await window.macshield.privInstall();
    if (!r.cancelled) addToast({ type: r.success ? 'success' : 'error', message: r.message });
    await refreshPriv();
    setPrivBusy(false);
  };

  const done = steps.filter((s) => ['done', 'warning', 'skipped'].includes(s.status)).length;
  const pct = steps.length ? Math.round((done / steps.length) * 100) : 0;
  const passwordless = priv && priv.installed && !priv.outdated;

  return (
    <div className="panel">
      <div className="panel-header">
        <h1 className="panel-title">✨ Dejar perfecto</h1>
        <p className="panel-subtitle">
          Un solo botón: limpia, optimiza, refuerza la seguridad y te dice qué queda pendiente.
          Solo borra cachés, logs y temporales antiguos. Nunca tus archivos.
        </p>
      </div>

      <div className="perfect-hero">
        <button className={`perfect-button ${running ? 'running' : ''}`} onClick={run} disabled={running || fixing}>
          {running ? <LoaderCircle size={40} className="spinning" /> : <WandSparkles size={40} />}
          <span>{running ? `${pct}%` : 'Dejar perfecto'}</span>
        </button>

        <div className={`perfect-priv ${passwordless ? 'on' : ''}`}>
          <div className="perfect-priv-head">
            <KeyRound size={18} />
            <strong>Modo sin contraseña</strong>
            <span className="perfect-pill">{passwordless ? 'Activado' : priv && priv.outdated ? 'Actualizar' : 'Desactivado'}</span>
          </div>
          <p>
            {passwordless
              ? 'N Shield aplica sus ajustes seguros sin pedirte la clave. Lo que reduce la protección (apagar el firewall, borrar archivos del sistema) seguirá pidiéndola.'
              : 'Sin él te pedimos la clave una sola vez por pasada. Actívalo (te la pedirá una última vez) para no volver a escribirla: solo permite una lista fija de acciones que protegen o mantienen el Mac.'}
          </p>
          {priv && priv.supported !== false && (
            <button className="btn-scan outline" onClick={togglePriv} disabled={privBusy || running || fixing}>
              {privBusy ? <span className="spinner" /> : <ShieldCheck size={16} />}
              {passwordless ? 'Desactivar' : priv && priv.outdated ? 'Actualizar asistente' : 'Activar'}
            </button>
          )}
        </div>
      </div>

      {steps.length > 0 && (
        <div className="progress-bar-wrapper" style={{ marginTop: 20 }}>
          <div className="progress-bar-fill" style={{ width: `${pct}%` }} />
        </div>
      )}

      {summary && (
        <div className="perfect-summary">
          <div className="perfect-stat">
            <HardDrive size={20} />
            <span className="perfect-stat-value">{summary.freedFormatted}</span>
            <span className="perfect-stat-label">liberados</span>
          </div>
          <div className="perfect-stat">
            <ShieldCheck size={20} />
            <span className="perfect-stat-value">{summary.score}/100</span>
            <span className="perfect-stat-label">seguridad</span>
          </div>
          <div className="perfect-stat">
            <Sparkles size={20} />
            <span className="perfect-stat-value">{summary.fixed.length}</span>
            <span className="perfect-stat-label">ajustes aplicados</span>
          </div>
          <div className="perfect-stat">
            <KeyRound size={20} />
            <span className="perfect-stat-value">{summary.usedHelper ? '0' : '1'}</span>
            <span className="perfect-stat-label">contraseñas pedidas</span>
          </div>
        </div>
      )}

      {summary && summary.fixed.length > 0 && (
        <div className="perfect-box ok">
          <h3>Arreglado ahora</h3>
          <ul>{summary.fixed.map((f) => <li key={f}>✓ {f}</li>)}</ul>
        </div>
      )}

      {summary && summary.warnings.length > 0 && (
        <div className="perfect-box warn">
          <h3>Queda en tus manos ({summary.warnings.length})</h3>
          <ul>
            {summary.warnings.map((w, i) => (
              <li key={i}>
                <strong>{w.title}</strong>
                <span>{w.detail}</span>
                <div className="perfect-actions">
                  <FixButtons fixes={w.fixes} onFix={onFix} disabled={isBusy(w.stepId)} />
                  {w.panel && onNavigate && (
                    <button className="perfect-link" onClick={() => onNavigate(w.panel)}>Ir al panel →</button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {steps.length > 0 && (
        <div className="perfect-steps">
          {Object.entries(GROUPS).map(([g, title]) => {
            const items = steps.filter((s) => s.group === g);
            if (!items.length) return null;
            return (
              <div key={g} className="perfect-group">
                <div className="section-header">{title}</div>
                {items.map((s) => (
                  <div key={s.id} className={`perfect-step ${s.status}`}>
                    <StepIcon status={s.status} />
                    <div className="perfect-step-info">
                      <div className="perfect-step-label">{s.label}</div>
                      {s.detail && <div className="perfect-step-detail">{s.detail}</div>}
                      {s.findings && (
                        <ul className="perfect-findings">
                          {s.findings.map((f) => (
                            <li key={f.plist}>
                              <code>{f.plist}</code> — {f.reasons.join(', ')}
                              {f.fixes && f.fixes.length > 0 && (
                                <div className="perfect-actions"><FixButtons fixes={f.fixes} onFix={onFix} disabled={running} /></div>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    {!running && (s.canRecheck || (s.fixes && s.fixes.length > 0)) && (
                      <div className="perfect-actions perfect-step-actions">
                        <FixButtons fixes={s.fixes} onFix={onFix} />
                        {s.canRecheck && (
                          <button className="perfect-fix ghost" onClick={() => recheck(s.id)}>
                            <RefreshCw size={13} />
                            Volver a comprobar
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}

      <ConfirmModal
        isOpen={!!confirm}
        variant="warning"
        title={confirm ? confirm.label : ''}
        message={confirm ? confirm.confirm : ''}
        items={(confirm && confirm.items) || []}
        confirmText={confirm ? confirm.label : 'Confirmar'}
        onCancel={() => setConfirm(null)}
        onConfirm={() => { const fix = confirm; setConfirm(null); applyFix(fix); }}
      />
    </div>
  );
}

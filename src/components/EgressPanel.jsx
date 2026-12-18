import React, { useEffect, useMemo, useState } from 'react';
import {
  Radar, RefreshCw, ShieldCheck, ShieldAlert, ShieldQuestion, ChevronDown, ChevronRight,
  FolderSearch, XCircle, ThumbsUp, History, Globe, Bell, Eye,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import ConfirmModal from './ConfirmModal';

const VERDICT_CLASS = { 'Legítimo': 'ok', 'Revisar': 'review', 'Sospechoso': 'bad' };
const VERDICT_ICON = { 'Legítimo': ShieldCheck, 'Revisar': ShieldQuestion, 'Sospechoso': ShieldAlert };

function fmtBytes(b) {
  if (!b) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(b) / Math.log(1024)));
  return `${(b / 1024 ** i).toFixed(i ? 1 : 0)} ${u[i]}`;
}
const fmtRate = (r) => (r >= 1 ? `${fmtBytes(r)}/s` : '—');
const fmtDate = (t) => new Date(t).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function VerdictPill({ verdict }) {
  const Icon = VERDICT_ICON[verdict] || ShieldQuestion;
  return (
    <span className={`eg-pill ${VERDICT_CLASS[verdict] || 'review'}`}>
      <Icon size={13} /> {verdict}
    </span>
  );
}

function Toggle({ on, onChange, label, hint, icon: Icon }) {
  return (
    <label className="eg-toggle" title={hint}>
      <input type="checkbox" checked={!!on} onChange={(e) => onChange(e.target.checked)} />
      <span className="eg-toggle-track"><span className="eg-toggle-knob" /></span>
      {Icon && <Icon size={14} />}
      <span>{label}</span>
    </label>
  );
}

export default function EgressPanel() {
  const { addToast } = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [settings, setSettings] = useState(null);
  const [open, setOpen] = useState({});
  const [hist, setHist] = useState({});
  const [filter, setFilter] = useState('internet');
  const [confirm, setConfirm] = useState(null);
  const [killPid, setKillPid] = useState(null);

  const scan = async () => {
    setLoading(true);
    try {
      const r = await window.macshield.egressScan();
      if (r && r.error) addToast({ type: 'error', message: r.error });
      else setData(r);
    } catch (e) {
      addToast({ type: 'error', message: e.message });
    }
    setLoading(false);
  };

  useEffect(() => {
    window.macshield.egressSettings().then(setSettings).catch(() => {});
    scan();
  }, []);

  const setSetting = async (patch) => setSettings(await window.macshield.egressSetSettings(patch));

  const trust = async (opts) => {
    const r = await window.macshield.egressTrust(opts);
    addToast({ type: r.success ? 'success' : 'error', message: r.success ? 'Guardado en tu lista de confianza' : r.message });
    if (r.success) { setSettings(r.settings); scan(); }
  };

  const untrust = async (kind, value) => {
    setSettings(await window.macshield.egressUntrust({ kind, value }));
    scan();
  };

  // Abre la confirmación: se elige UN proceso de la fila, viendo su comando completo.
  const askKill = (p) => {
    const closable = (p.members || []).filter((m) => m.closable);
    setKillPid(closable.length === 1 && (p.members || []).length === 1 ? closable[0].pid : null);
    setConfirm(p);
  };

  const kill = async () => {
    const pid = killPid;
    setConfirm(null);
    setKillPid(null);
    if (!pid) return;
    const r = await window.macshield.egressKill({ pid });
    addToast({ type: r.success ? 'success' : 'error', message: r.message });
    scan();
  };

  const toggleHistory = async (p) => {
    const k = p.path || p.name;
    if (hist[k]) return setHist((h) => ({ ...h, [k]: null }));
    const r = await window.macshield.egressHistory(p.pid);
    setHist((h) => ({ ...h, [k]: r || { dests: [] } }));
  };

  const list = useMemo(() => {
    if (!data) return [];
    if (filter === 'all') return data.processes;
    if (filter === 'attention') return data.processes.filter((p) => p.verdict !== 'Legítimo');
    return data.processes.filter((p) => p.internetCount > 0);
  }, [data, filter]);

  const t = data && data.totals;

  return (
    <div className="panel">
      <div className="panel-header">
        <h1 className="panel-title">📡 Envíos de datos</h1>
        <p className="panel-subtitle">
          Qué programas están enviando datos fuera de tu Mac, a dónde y si es legítimo.
          Cada veredicto explica sus motivos: nada se cierra ni se bloquea sin que tú lo pidas.
        </p>
      </div>

      <div className="eg-toolbar">
        <button className="btn-scan" onClick={scan} disabled={loading}>
          {loading ? <span className="spinner" /> : <RefreshCw size={16} />}
          {loading ? 'Analizando…' : 'Analizar ahora'}
        </button>
        <div className="eg-filters">
          {[['internet', 'Hacia Internet'], ['attention', 'Requieren atención'], ['all', 'Todo']].map(([id, label]) => (
            <button key={id} className={`eg-filter ${filter === id ? 'active' : ''}`} onClick={() => setFilter(id)}>{label}</button>
          ))}
        </div>
      </div>

      {t && (
        <div className="eg-stats">
          <div className="eg-stat"><span className="eg-stat-value">{t.internet}</span><span className="eg-stat-label">programas hablando con Internet</span></div>
          <div className="eg-stat bad"><span className="eg-stat-value">{t.suspicious}</span><span className="eg-stat-label">sospechosos</span></div>
          <div className="eg-stat review"><span className="eg-stat-value">{t.review}</span><span className="eg-stat-label">para revisar</span></div>
          <div className="eg-stat"><span className="eg-stat-value">{fmtRate(t.uploadRate)}</span><span className="eg-stat-label">subida ahora</span></div>
        </div>
      )}

      {settings && (
        <div className="eg-settings">
          <Toggle icon={Eye} on={settings.watch} onChange={(v) => setSetting({ watch: v })}
            label={`Vigilar en segundo plano (cada ${settings.intervalSec} s)`} hint="Revisa las conexiones mientras N Shield está abierto o en la barra de menús" />
          <Toggle icon={Bell} on={settings.notify} onChange={(v) => setSetting({ notify: v })}
            label="Avisarme si algo es sospechoso" hint="Notificación del sistema ante una conexión sospechosa nueva o una subida grande anómala" />
          <Toggle icon={Globe} on={settings.externalLookups} onChange={(v) => setSetting({ externalLookups: v })}
            label="Consultar dueño y país de las IP (RDAP)" hint="Solo se envía la IP remota al registro público (ARIN/RIPE…). Caché de 7 días." />
        </div>
      )}

      {data && data.note && <p className="eg-note">{data.note}</p>}

      {data && list.length === 0 && (
        <div className="empty-state">
          <div className="empty-state-icon"><Radar size={40} /></div>
          <div className="empty-state-text">{filter === 'attention' ? 'Nada que revisar: todo lo que sale es legítimo.' : 'No hay conexiones en este momento.'}</div>
        </div>
      )}

      <div className="eg-list">
        {list.map((p) => {
          const key = p.path || `${p.name}-${p.pid}`;
          const isOpen = open[key] ?? p.verdict === 'Sospechoso';
          const h = hist[p.path || p.name];
          const shown = filter === 'all' ? p.destinations : p.destinations.filter((d) => d.scope === 'internet');
          return (
            <div key={key} className={`eg-proc ${VERDICT_CLASS[p.verdict]}`}>
              <div className="eg-proc-head" onClick={() => setOpen((o) => ({ ...o, [key]: !isOpen }))}>
                {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                {p.icon ? <img src={p.icon} alt="" className="eg-icon" /> : <div className="eg-icon eg-icon-fallback">{p.name.slice(0, 1).toUpperCase()}</div>}
                <div className="eg-proc-name">
                  <strong>{p.name}</strong>
                  <span>{p.signLabel}{p.pids.length > 1 ? ` · ${p.pids.length} procesos` : ''}{p.persistent ? ' · arranca solo' : ''}</span>
                </div>
                <div className="eg-proc-num"><strong>{fmtBytes(p.bytesOut)}</strong><span>enviado</span></div>
                <div className="eg-proc-num"><strong>{fmtRate(p.uploadRate)}</strong><span>ahora</span></div>
                <div className="eg-proc-num"><strong>{p.internetCount}</strong><span>destinos</span></div>
                <VerdictPill verdict={p.verdict} />
              </div>

              {isOpen && (
                <div className="eg-proc-body">
                  <div className="eg-path"><code>{p.path || p.command}</code></div>
                  {p.findings.length > 0 && (
                    <ul className="eg-findings">{p.findings.map((f) => <li key={f}>⚠️ {f}</li>)}</ul>
                  )}

                  <table className="eg-table">
                    <thead>
                      <tr><th>Destino</th><th>Organización</th><th>País</th><th>Puerto</th><th>Veredicto y motivos</th><th /></tr>
                    </thead>
                    <tbody>
                      {shown.map((d) => (
                        <tr key={`${d.ip}|${d.port}|${d.proto}`} className={VERDICT_CLASS[d.verdict]}>
                          <td>
                            <div className="eg-host">{d.host || <em>sin nombre</em>}</div>
                            <div className="eg-ip">{d.ip}</div>
                          </td>
                          <td>{d.scope !== 'internet' ? d.scopeLabel : (d.org || '—')}{d.asn ? <div className="eg-ip">{d.asn}</div> : null}</td>
                          <td>{d.country || '—'}</td>
                          <td>{d.port}<div className="eg-ip">{d.proto}</div></td>
                          <td>
                            <VerdictPill verdict={d.verdict} />
                            {d.tags.includes('rastreo') && <span className="eg-pill track">Rastreo/telemetría</span>}
                            <ul className="eg-reasons">{d.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                          </td>
                          <td>
                            {d.scope === 'internet' && (d.trusted
                              ? <button className="eg-mini" onClick={() => untrust('destination', d.host || d.ip)}>Quitar confianza</button>
                              : d.verdict !== 'Legítimo' && <button className="eg-mini" onClick={() => trust({ kind: 'destination', pid: p.pid, value: d.ip })}><ThumbsUp size={12} /> Confiar en el destino</button>)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <div className="button-row">
                    {p.trusted
                      ? <button className="btn-scan outline" onClick={() => untrust('process', p.path)}><ThumbsUp size={14} /> Quitar confianza</button>
                      : p.path && <button className="btn-scan outline" onClick={() => trust({ kind: 'process', pid: p.pid })}><ThumbsUp size={14} /> Confiar en este proceso</button>}
                    {p.path && <button className="btn-scan outline" onClick={() => window.macshield.egressReveal(p.pid)}><FolderSearch size={14} /> Mostrar en Finder</button>}
                    <button className="btn-scan outline" onClick={() => toggleHistory(p)}><History size={14} /> A dónde ha enviado (7 días)</button>
                    <button className="btn-scan red" onClick={() => askKill(p)}><XCircle size={14} /> Cerrar proceso</button>
                  </div>

                  {p.verdict === 'Sospechoso' && (
                    <div className="eg-block-help">
                      <strong>¿Quieres bloquearlo?</strong> N Shield todavía no bloquea conexiones salientes de forma segura
                      (el firewall de macOS solo filtra las entrantes). Ciérralo aquí y, para bloquearlo siempre, usa un
                      cortafuegos de salida como LuLu (gratuito, de Objective-See) o Little Snitch y deniega <code>{p.path || p.name}</code>.
                    </div>
                  )}

                  {h && (
                    <div className="eg-history">
                      <div className="section-header">Destinos de los últimos 7 días ({h.dests.length})</div>
                      {h.dests.length === 0 ? <p className="eg-note">Sin historial todavía.</p> : (
                        <ul>
                          {h.dests.slice(0, 40).map((d) => (
                            <li key={d.key}>
                              <VerdictPill verdict={d.verdict || 'Revisar'} />
                              <span className="eg-host">{d.key}</span>
                              <span className="eg-ip">{d.org || ''}{d.country ? ` · ${d.country}` : ''} · puerto {d.port} · visto {fmtDate(d.firstSeen)} → {fmtDate(d.lastSeen)}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {settings && (settings.trustedProcesses.length > 0 || settings.trustedDestinations.length > 0) && (
        <div className="perfect-box ok" style={{ marginTop: 20 }}>
          <h3>Tu lista de confianza</h3>
          <ul>
            {settings.trustedProcesses.map((x) => (
              <li key={x}><span><code>{x}</code> <button className="eg-mini" onClick={() => untrust('process', x)}>Quitar</button></span></li>
            ))}
            {settings.trustedDestinations.map((x) => (
              <li key={x}><span>Destino <code>{x}</code> <button className="eg-mini" onClick={() => untrust('destination', x)}>Quitar</button></span></li>
            ))}
          </ul>
        </div>
      )}

      <ConfirmModal
        isOpen={!!confirm}
        title="Cerrar un proceso"
        message={confirm ? (
          (confirm.members || []).some((m) => m.closable)
            ? `Elige cuál cerrar de ${confirm.name}. Solo se cierra ese; si tiene trabajo sin guardar, se perderá.`
            : `Ninguno de los procesos de ${confirm.name} se puede cerrar desde aquí.`
        ) : ''}
        confirmDisabled={!killPid}
        confirmText={killPid ? `Cerrar el proceso ${killPid}` : 'Elige un proceso'}
        onConfirm={kill}
        onCancel={() => { setConfirm(null); setKillPid(null); }}
        variant="danger"
      >
        {confirm && (
          <div className="eg-kill-list" role="radiogroup" aria-label="Proceso que se cerrará">
            {(confirm.members || []).map((m) => (
              <label key={m.pid} className={`eg-kill-item${m.closable ? '' : ' locked'}${killPid === m.pid ? ' picked' : ''}`}>
                <input
                  type="radio"
                  name="eg-kill"
                  value={m.pid}
                  disabled={!m.closable}
                  checked={killPid === m.pid}
                  onChange={() => setKillPid(m.pid)}
                />
                <span className="eg-kill-body">
                  <span className="eg-kill-pid">PID {m.pid}</span>
                  {!m.closable && <span className="eg-kill-why">{m.protectedReason}</span>}
                  <code className="eg-kill-cmd">{m.args || confirm.path || confirm.command}</code>
                </span>
              </label>
            ))}
          </div>
        )}
      </ConfirmModal>
    </div>
  );
}

import React, { useState, useEffect } from 'react';
import {
  Flame, Shield, ShieldCheck, ShieldOff, Eye, EyeOff, Ban,
  Globe, Wifi, Activity, Radio, RefreshCw, ChevronDown, ChevronUp,
  Lock, Unlock, AlertTriangle, Check, X, Target, Crosshair, Radar, Skull
} from 'lucide-react';
import GaugeCircle from './GaugeCircle';

export default function FirewallPanel() {
  const [status, setStatus] = useState(null);
  const [connections, setConnections] = useState([]);
  const [ports, setPorts] = useState([]);
  const [networkInfo, setNetworkInfo] = useState(null);
  const [defense, setDefense] = useState(null);
  const [loading, setLoading] = useState(false);
  const [activeSection, setActiveSection] = useState('overview');
  const [connectionsFilter, setConnectionsFilter] = useState('');
  const [toast, setToast] = useState(null);

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3000);
  };

  const loadStatus = async () => {
    setLoading(true);
    try {
      const [fw, net, def] = await Promise.all([
        window.macshield.firewallStatus(),
        window.macshield.firewallNetworkInfo(),
        window.macshield.defenseStatus()
      ]);
      setStatus(fw);
      setNetworkInfo(net);
      setDefense(def);
    } catch (e) {
      showToast('error', `Error al cargar estado: ${e.message}`);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadStatus();
  }, []);

  // Poll for threats automatically when Radar is open
  useEffect(() => {
    let interval;
    if (activeSection === 'radar') {
      interval = setInterval(() => {
        loadStatus();
      }, 2000);
    }
    return () => clearInterval(interval);
  }, [activeSection]);

  // Load connections/ports when switching to their sections
  useEffect(() => {
    if (activeSection === 'connections') {
      loadConnections();
    } else if (activeSection === 'ports') {
      loadPorts();
    }
  }, [activeSection]);

  const loadConnections = async () => {
    try {
      const data = await window.macshield.firewallConnections();
      setConnections(data);
    } catch (e) {
      showToast('error', `Error al cargar conexiones: ${e.message}`);
    }
  };

  const loadPorts = async () => {
    try {
      const data = await window.macshield.firewallPorts();
      setPorts(data);
    } catch (e) {
      showToast('error', `Error al cargar puertos: ${e.message}`);
    }
  };

  const handleToggleFirewall = async () => {
    if (!status) return;
    try {
      const result = await window.macshield.firewallToggle(!status.enabled);
      if (result.success) {
        setStatus(prev => ({ ...prev, enabled: result.enabled }));
        showToast('success', result.enabled ? '✅ Firewall activado' : '⚠️ Firewall desactivado');
        loadStatus();
      } else {
        showToast('error', '❌ Error al cambiar el firewall');
      }
    } catch (e) {
      showToast('error', `Error: ${e.message}`);
    }
  };

  const handleToggleStealth = async () => {
    if (!status) return;
    try {
      const result = await window.macshield.firewallStealth(!status.stealthMode);
      if (result.success) {
        setStatus(prev => ({ ...prev, stealthMode: result.enabled }));
        showToast('success', result.enabled ? '✅ Modo Stealth activado' : 'Modo Stealth desactivado');
        loadStatus();
      } else {
        showToast('error', '❌ Error al cambiar modo stealth');
      }
    } catch (e) {
      showToast('error', `Error: ${e.message}`);
    }
  };

  const handleToggleBlockAll = async () => {
    if (!status) return;
    try {
      const result = await window.macshield.firewallBlockAll(!status.blockAll);
      if (result.success) {
        setStatus(prev => ({ ...prev, blockAll: result.enabled }));
        showToast('success', result.enabled ? '🛑 Bloqueo total activado' : 'Bloqueo total desactivado');
        loadStatus();
      } else {
        showToast('error', '❌ Error al cambiar bloqueo total');
      }
    } catch (e) {
      showToast('error', `Error: ${e.message}`);
    }
  };

  const handleRuleAction = async (appPath, action) => {
    try {
      const result = await window.macshield.firewallRule({ appPath, action });
      if (result.success) {
        const labels = { allow: 'permitida', block: 'bloqueada', remove: 'eliminada' };
        showToast('success', `✅ Regla ${labels[action]}`);
        loadStatus();
      } else {
        showToast('error', '❌ Error al modificar regla');
      }
    } catch (e) {
      showToast('error', `Error: ${e.message}`);
    }
  };

  const getScoreColor = (score) => {
    if (score >= 80) return '#10b981';
    if (score >= 50) return '#f59e0b';
    return '#ef4444';
  };

  const getScoreGlow = (score) => {
    if (score >= 80) return 'rgba(16,185,129,0.3)';
    if (score >= 50) return 'rgba(245,158,11,0.3)';
    return 'rgba(239,68,68,0.3)';
  };

  const autoConfigure = async () => {
    try {
      showToast('info', 'Optimizando configuración de red...');
      await window.macshield.firewallAutoConfigure();
      await loadStatus();
      showToast('success', '✅ Firewall autoconfigurado al 70%+');
    } catch (e) {
      showToast('error', `Error: ${e.message}`);
    }
  };

  const toggleDefense = async () => {
    if (!defense) return;
    try {
      if (defense.active) {
        await window.macshield.defenseStop();
        showToast('success', 'Modo Trampa desactivado');
      } else {
        await window.macshield.defenseStart();
        showToast('warning', 'Modo Trampa ACTIVADO. Cebo desplegado.');
      }
      loadStatus();
    } catch (e) {
      showToast('error', `Error: ${e.message}`);
    }
  };

  const changeDefenseLevel = async (e) => {
    try {
      await window.macshield.defenseSetLevel(e.target.value);
      loadStatus();
      showToast('success', `Nivel de respuesta actualizado`);
    } catch (err) {
      showToast('error', `Error: ${err.message}`);
    }
  };

  const clearThreats = async () => {
    await window.macshield.defenseClear();
    loadStatus();
  };

  const getStateColor = (state) => {
    if (!state) return 'var(--text-muted)';
    const s = state.toUpperCase();
    if (s === 'ESTABLISHED') return '#10b981';
    if (s === 'LISTEN') return '#06b6d4';
    if (s === 'CLOSE_WAIT') return '#f59e0b';
    return 'var(--text-secondary)';
  };

  const getBasename = (path) => {
    if (!path) return 'Desconocido';
    const parts = path.split('/');
    return parts[parts.length - 1] || path;
  };

  const filteredConnections = connections.filter(c =>
    !connectionsFilter || (c.app && c.app.toLowerCase().includes(connectionsFilter.toLowerCase()))
  );

  const portsByRisk = {
    warning: ports.filter(p => p.risk === 'warning'),
    info: ports.filter(p => p.risk !== 'warning'),
  };

  const sections = [
    { id: 'overview', label: 'Vista General' },
    { id: 'radar', label: 'Radar de Ataques' },
    { id: 'rules', label: 'Reglas' },
    { id: 'connections', label: 'Conexiones' },
    { id: 'ports', label: 'Puertos' },
  ];

  return (
    <div className="panel">
      <div className="panel-header">
        <h1 className="panel-title">🔥 Firewall y Red</h1>
        <p className="panel-subtitle">
          Controla el firewall, gestiona reglas de aplicaciones y monitoriza la actividad de red
        </p>
      </div>

      {/* Sub-tab navigation */}
      <div className="sub-tab-nav">
        {sections.map(s => (
          <button
            key={s.id}
            className={`sub-tab ${activeSection === s.id ? 'active' : ''}`}
            onClick={() => setActiveSection(s.id)}
          >
            {s.label}
          </button>
        ))}
      </div>

      {/* Loading state */}
      {loading && !status && (
        <div className="empty-state">
          <span className="spinner" style={{ width: 32, height: 32, borderWidth: 3 }} />
          <p className="empty-state-text" style={{ marginTop: 16 }}>Cargando estado del firewall...</p>
        </div>
      )}

      {/* ── OVERVIEW ── */}
      {activeSection === 'overview' && status && (
        <>
          {/* Score gauge */}
          <div className="score-summary" style={{ marginTop: 24, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 20px' }}>
            <div className="score-gauge">
              <GaugeCircle
                value={status?.score ?? 0}
                max={100}
                size={120}
                strokeWidth={10}
                color={getScoreColor(status?.score ?? 0)}
                glowColor={getScoreGlow(status?.score ?? 0)}
                label="PROTECCIÓN"
              />
            </div>
            
            {(status?.score ?? 0) < 70 && (
              <button 
                className="btn-fix primary" 
                onClick={autoConfigure}
                style={{ padding: '10px 20px', fontSize: 13, gap: 8 }}
              >
                <ShieldCheck size={16} />
                Auto-Configurar
              </button>
            )}
          </div>

          {/* Toggle cards */}
          <div className="fw-toggles-row" style={{ display: 'flex', gap: 12, marginTop: 20, flexWrap: 'wrap' }}>
            {/* Firewall toggle */}
            <div className={`fw-toggle-card ${status.enabled ? 'active' : ''}`}>
              <div className="fw-toggle-card-header">
                {status.enabled ? <ShieldCheck size={20} /> : <ShieldOff size={20} />}
                <span>Firewall</span>
              </div>
              <p className="fw-toggle-card-status">
                {status.enabled ? 'Activado' : 'Desactivado'}
              </p>
              <button
                className={`fw-toggle ${status.enabled ? 'active' : ''}`}
                onClick={handleToggleFirewall}
              >
                <span className="fw-toggle-knob" />
              </button>
            </div>

            {/* Stealth toggle */}
            <div className={`fw-toggle-card ${status.stealthMode ? 'active' : ''}`}>
              <div className="fw-toggle-card-header">
                {status.stealthMode ? <EyeOff size={20} /> : <Eye size={20} />}
                <span>Modo Stealth</span>
              </div>
              <p className="fw-toggle-card-status">
                {status.stealthMode ? 'Activado' : 'Desactivado'}
              </p>
              <button
                className={`fw-toggle ${status.stealthMode ? 'active' : ''}`}
                onClick={handleToggleStealth}
              >
                <span className="fw-toggle-knob" />
              </button>
            </div>

            {/* Block All toggle */}
            <div className={`fw-toggle-card ${status.blockAll ? 'active' : ''}`}>
              <div className="fw-toggle-card-header">
                <Ban size={20} />
                <span>Bloquear Todo</span>
              </div>
              <p className="fw-toggle-card-status">
                {status.blockAll ? 'Activado' : 'Desactivado'}
              </p>
              <button
                className={`fw-toggle ${status.blockAll ? 'active' : ''}`}
                onClick={handleToggleBlockAll}
              >
                <span className="fw-toggle-knob" />
              </button>
            </div>
          </div>

          {/* Network info */}
          {networkInfo && (
            <div className="fw-network-card" style={{ marginTop: 20 }}>
              <div className="fw-network-card-title">
                <Wifi size={16} /> Información de Red
              </div>
              <div className="fw-stat-row">
                <span className="fw-stat-label">IP</span>
                <span className="fw-stat-value">{networkInfo.ip || '—'}</span>
              </div>
              <div className="fw-stat-row">
                <span className="fw-stat-label">Router</span>
                <span className="fw-stat-value">{networkInfo.router || '—'}</span>
              </div>
              <div className="fw-stat-row">
                <span className="fw-stat-label">DNS</span>
                <span className="fw-stat-value">
                  {networkInfo.dns && networkInfo.dns.length > 0 ? networkInfo.dns.join(', ') : '—'}
                </span>
              </div>
              <div className="fw-stat-row">
                <span className="fw-stat-label">Wi-Fi SSID</span>
                <span className="fw-stat-value">{networkInfo.ssid || '—'}</span>
              </div>
              <div className="fw-stat-row">
                <span className="fw-stat-label">MAC</span>
                <span className="fw-stat-value">{networkInfo.macAddress || '—'}</span>
              </div>
              <div className="fw-stat-row">
                <span className="fw-stat-label">Interfaz</span>
                <span className="fw-stat-value">{networkInfo.interface || '—'}</span>
              </div>
              <div className="fw-stat-row">
                <span className="fw-stat-label">Subred</span>
                <span className="fw-stat-value">{networkInfo.subnet || '—'}</span>
              </div>
            </div>
          )}
        </>
      )}

      {/* ── RULES ── */}
      {activeSection === 'rules' && status && (
        <>
          <div className="button-row" style={{ marginTop: 16 }}>
            <button className="btn-scan outline" onClick={loadStatus} disabled={loading}>
              {loading ? <span className="spinner" /> : <RefreshCw size={14} />}
              Refrescar Reglas
            </button>
            <span style={{ fontSize: 12, color: 'var(--text-muted)', marginLeft: 'auto' }}>
              {status.apps ? status.apps.length : 0} reglas
            </span>
          </div>

          <div className="status-grid" style={{ marginTop: 12 }}>
            {status.apps && status.apps.length > 0 ? (
              status.apps.map((app, i) => (
                <div
                  key={app.path || i}
                  className={`status-card ${app.allowed ? 'pass' : 'fail'}`}
                  style={{ animationDelay: `${i * 0.05}s` }}
                >
                  <div className="status-indicator pass" style={{ flexShrink: 0 }}>
                    {app.allowed ? <ShieldCheck size={18} /> : <ShieldOff size={18} />}
                  </div>

                  <div className="status-info">
                    <div className="status-name">{app.name || getBasename(app.path)}</div>
                    <div className="status-detail" title={app.path}>
                      {app.path}
                    </div>
                  </div>

                  <span className={`status-badge ${app.allowed ? 'medium' : 'critical'}`}>
                    {app.allowed ? 'Permitida' : 'Bloqueada'}
                  </span>

                  <button
                    className="btn-fix"
                    onClick={() => handleRuleAction(app.path, app.allowed ? 'block' : 'allow')}
                    title={app.allowed ? 'Bloquear' : 'Permitir'}
                  >
                    {app.allowed ? <Lock size={11} /> : <Unlock size={11} />}
                    {app.allowed ? 'Bloquear' : 'Permitir'}
                  </button>

                  <button
                    className="btn-fix"
                    onClick={() => handleRuleAction(app.path, 'remove')}
                    title="Eliminar regla"
                    style={{ marginLeft: 4 }}
                  >
                    <X size={11} />
                  </button>
                </div>
              ))
            ) : (
              <div className="empty-state">
                <Shield className="empty-state-icon" size={48} />
                <p className="empty-state-text">No hay reglas de aplicaciones configuradas</p>
              </div>
            )}
          </div>
        </>
      )}

      {/* ── CONNECTIONS ── */}
      {activeSection === 'connections' && (
        <>
          <div className="button-row" style={{ marginTop: 16, flexWrap: 'wrap' }}>
            <button className="btn-scan outline" onClick={loadConnections}>
              <RefreshCw size={14} />
              Refrescar
            </button>
            <input
              type="text"
              className="fw-filter-input"
              placeholder="Filtrar por app..."
              value={connectionsFilter}
              onChange={e => setConnectionsFilter(e.target.value)}
              style={{
                background: 'var(--card-bg)',
                border: '1px solid var(--border)',
                borderRadius: 8,
                padding: '6px 12px',
                fontSize: 12,
                color: 'var(--text-primary)',
                outline: 'none',
                minWidth: 180,
              }}
            />
            <span style={{ fontSize: 12, color: 'var(--text-muted)', marginLeft: 'auto' }}>
              {filteredConnections.length} conexiones
            </span>
          </div>

          <div className="fw-connections-table" style={{ marginTop: 12, overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr>
                  <th>App</th>
                  <th>PID</th>
                  <th>Proto</th>
                  <th>Local</th>
                  <th>Remoto</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {filteredConnections.length > 0 ? (
                  filteredConnections.map((conn, i) => (
                    <tr key={i} style={{ animationDelay: `${i * 0.02}s` }}>
                      <td style={{ fontWeight: 600, maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {conn.app || '—'}
                      </td>
                      <td style={{ color: 'var(--text-muted)' }}>{conn.pid || '—'}</td>
                      <td>{conn.protocol || '—'}</td>
                      <td style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text-secondary)' }}>
                        {conn.local || '—'}
                      </td>
                      <td style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text-secondary)' }}>
                        {conn.remote || '—'}
                      </td>
                      <td>
                        <span
                          className="status-badge"
                          style={{
                            background: getStateColor(conn.state) + '22',
                            color: getStateColor(conn.state),
                            border: `1px solid ${getStateColor(conn.state)}44`,
                          }}
                        >
                          {conn.state || '—'}
                        </span>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>
                      {connections.length === 0 ? 'Cargando conexiones...' : 'Sin resultados'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* ── PORTS ── */}
      {activeSection === 'ports' && (
        <>
          <div className="button-row" style={{ marginTop: 16 }}>
            <button className="btn-scan outline" onClick={loadPorts}>
              <RefreshCw size={14} />
              Refrescar Puertos
            </button>
            <span style={{ fontSize: 12, color: 'var(--text-muted)', marginLeft: 'auto' }}>
              {ports.length} puertos abiertos
            </span>
          </div>

          {/* Warning ports first */}
          {portsByRisk.warning.length > 0 && (
            <>
              <div className="section-header" style={{ marginTop: 16 }}>
                <AlertTriangle size={14} /> Puertos con riesgo
              </div>
              <div className="status-grid">
                {portsByRisk.warning.map((p, i) => (
                  <div
                    key={`warn-${p.port}-${i}`}
                    className="fw-port-card warning"
                    style={{ animationDelay: `${i * 0.05}s` }}
                  >
                    <div className="fw-port-number">{p.port}</div>
                    <div className="fw-port-info">
                      <div className="fw-port-app">{p.app || 'Desconocido'}</div>
                      <div className="fw-port-details">
                        PID: {p.pid || '—'} · {p.protocol || '—'} · {p.address || '—'}
                      </div>
                    </div>
                    <span className="status-badge" style={{ background: 'rgba(245,158,11,0.15)', color: '#f59e0b', border: '1px solid rgba(245,158,11,0.3)' }}>
                      warning
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* Info ports */}
          {portsByRisk.info.length > 0 && (
            <>
              <div className="section-header" style={{ marginTop: 16 }}>
                <Activity size={14} /> Puertos abiertos
              </div>
              <div className="status-grid">
                {portsByRisk.info.map((p, i) => (
                  <div
                    key={`info-${p.port}-${i}`}
                    className="fw-port-card info"
                    style={{ animationDelay: `${i * 0.05}s` }}
                  >
                    <div className="fw-port-number">{p.port}</div>
                    <div className="fw-port-info">
                      <div className="fw-port-app">{p.app || 'Desconocido'}</div>
                      <div className="fw-port-details">
                        PID: {p.pid || '—'} · {p.protocol || '—'} · {p.address || '—'}
                      </div>
                    </div>
                    <span className="status-badge" style={{ background: 'rgba(59,130,246,0.15)', color: '#3b82f6', border: '1px solid rgba(59,130,246,0.3)' }}>
                      info
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}

          {ports.length === 0 && (
            <div className="empty-state" style={{ marginTop: 24 }}>
              <Radio className="empty-state-icon" size={48} />
              <p className="empty-state-text">No se detectaron puertos abiertos</p>
            </div>
          )}
        </>
      )}

      {/* ── RADAR DE ATAQUES ── */}
      {activeSection === 'radar' && defense && (
        <>
          <div className="fw-network-card" style={{ marginTop: 16, borderColor: defense.active ? 'rgba(239, 68, 68, 0.4)' : 'var(--border-subtle)' }}>
            <div className="fw-network-card-title" style={{ color: defense.active ? 'var(--accent-red)' : 'var(--text-primary)' }}>
              <Radar size={18} className={defense.active ? 'spin-slow' : ''} />
              Defensa Activa (Honeypot)
            </div>
            <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 20 }}>
              Despliega puertos trampa (honeypots) para atraer atacantes. Cualquier intento de conexión será considerado hostil.
            </p>

            <div style={{ display: 'flex', gap: 20, alignItems: 'center' }}>
              <div className={`fw-toggle-card ${defense.active ? 'active' : ''}`} style={{ flex: 1, padding: 16, borderColor: defense.active ? 'rgba(239, 68, 68, 0.5)' : '' }}>
                <div className="fw-toggle-card-header">
                  {defense.active ? <Skull size={20} color="var(--accent-red)" /> : <Crosshair size={20} />}
                  <span>Modo Trampa</span>
                </div>
                <button
                  className={`fw-toggle ${defense.active ? 'active' : ''}`}
                  onClick={toggleDefense}
                  style={{ background: defense.active ? 'var(--accent-red)' : '' }}
                >
                  <span className="fw-toggle-knob" />
                </button>
              </div>

              <div style={{ flex: 2 }}>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: 8 }}>
                  Grado de Respuesta Ofensiva
                </label>
                <select 
                  value={defense.level}
                  onChange={changeDefenseLevel}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: 8,
                    background: 'rgba(255,255,255,0.05)',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--text-primary)',
                    fontSize: 13,
                    outline: 'none'
                  }}
                >
                  <option value={1}>Nivel 1: Pasivo (Bloqueo firewall silencioso)</option>
                  <option value={2}>Nivel 2: Activo (Bloqueo + Alarma + Rastrear Origen)</option>
                  <option value={3}>Nivel 3: Agresivo (Bloqueo + Tarpit + Contra-Escaneo DNS)</option>
                </select>
              </div>
            </div>
          </div>

          <div className="button-row" style={{ marginTop: 24 }}>
            <button className="btn-scan outline" onClick={loadStatus}>
              <RefreshCw size={14} /> Refrescar Radar
            </button>
            {defense.threats.length > 0 && (
              <button className="btn-fix" onClick={clearThreats} style={{ background: 'transparent', color: 'var(--accent-red)', border: '1px solid rgba(239, 68, 68, 0.3)' }}>
                <X size={14} /> Limpiar Historial
              </button>
            )}
            <span style={{ fontSize: 12, color: 'var(--text-muted)', marginLeft: 'auto' }}>
              {defense.threats.length} atacantes neutralizados
            </span>
          </div>

          <div className="status-grid" style={{ marginTop: 12 }}>
            {defense.threats.length > 0 ? (
              defense.threats.map((threat, i) => (
                <div key={i} className="status-card" style={{ animationDelay: `${i * 0.05}s`, background: '#0a0a0a', borderColor: '#003300', padding: 16, flexDirection: 'column', alignItems: 'stretch' }}>
                  
                  {/* Console Header */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #113311', paddingBottom: 8, marginBottom: 12 }}>
                    <div style={{ color: '#00ff00', fontSize: 11, fontFamily: 'monospace', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Skull size={14} /> ACTIVE THREAT TRACE
                    </div>
                    <div style={{ color: '#00aa00', fontSize: 10, fontFamily: 'monospace' }}>
                      {new Date(threat.timestamp).toLocaleTimeString()} | PORT: {threat.port}
                    </div>
                  </div>

                  {/* Console Body */}
                  <div style={{ fontFamily: 'monospace', fontSize: 12, color: '#00ff00', lineHeight: 1.5 }}>
                    <div><span style={{ color: '#008800' }}>&gt;</span> TRACING ORIGIN IP... <span style={{ color: '#fff' }}>[{threat.ip}]</span></div>
                    
                    {threat.geo && (
                      <div className="typewriter-delay-1"><span style={{ color: '#008800' }}>&gt;</span> GEO-LOCATING... <span style={{ color: '#fff' }}>{threat.geo.city || 'UNKNOWN'}, {threat.geo.country || 'UNKNOWN'} (ISP: {threat.geo.isp || 'UNKNOWN'})</span></div>
                    )}
                    
                    {threat.dns && (
                      <div className="typewriter-delay-2"><span style={{ color: '#008800' }}>&gt;</span> REVERSE DNS... <span style={{ color: '#fff' }}>{threat.dns}</span></div>
                    )}

                    <div className="typewriter-delay-3" style={{ marginTop: 8 }}><span style={{ color: '#008800' }}>&gt;</span> EXECUTING COUNTER-MEASURES:</div>
                    <div className="typewriter-delay-3" style={{ paddingLeft: 12, color: '#ffaa00' }}>
                      {threat.actions.map((act, j) => (
                        <div key={j}>[+] {act}</div>
                      ))}
                    </div>

                    {threat.openPorts && threat.openPorts.length > 0 && (
                      <div className="typewriter-delay-4" style={{ marginTop: 8 }}>
                        <span style={{ color: '#008800' }}>&gt;</span> REVERSE PORT SCAN RESULTS: <span style={{ color: '#ff5555' }}>OPEN [{threat.openPorts.join(', ')}]</span>
                      </div>
                    )}
                  </div>

                  {/* Console Footer / Action */}
                  <div className="typewriter-delay-5" style={{ marginTop: 16, paddingTop: 12, borderTop: '1px dashed #113311', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ color: '#ff0000', fontSize: 11, fontFamily: 'monospace' }} className="blink">
                      TARGET ACQUIRED & NEUTRALIZED
                    </div>
                    <button 
                      className="btn-fix" 
                      onClick={() => window.location.href = `mailto:abuse@${threat.geo?.isp ? threat.geo.isp.replace(/ /g, '').toLowerCase() + '.com' : 'isp.com'}?subject=Abuse Report: Port Scanning from ${threat.ip}&body=I am reporting a cyber attack (port scanning/brute force) originating from your network.%0A%0AIP: ${threat.ip}%0ATimestamp: ${new Date(threat.timestamp).toISOString()}%0A%0APlease investigate and terminate this user's connection.`}
                      style={{ background: 'rgba(255, 0, 0, 0.1)', color: '#ff5555', border: '1px solid #ff0000', padding: '6px 12px', fontSize: 11, fontFamily: 'monospace' }}
                    >
                      <Target size={12} style={{ marginRight: 6 }} />
                      GENERAR DENUNCIA ISP
                    </button>
                  </div>
                </div>
              ))
            ) : (
              <div className="empty-state">
                <ShieldCheck className="empty-state-icon" size={48} style={{ color: 'var(--accent-green)' }} />
                <p className="empty-state-text">No hay ataques detectados. Sector seguro.</p>
              </div>
            )}
          </div>
        </>
      )}

      {/* Toast */}
      {toast && (
        <div className={`result-toast ${toast.type}`}>
          {toast.message}
        </div>
      )}
    </div>
  );
}

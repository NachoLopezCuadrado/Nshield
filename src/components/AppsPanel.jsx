import React, { useState } from 'react';
import {
  Search, Trash2, Check, Package, Power, PowerOff,
  AlertTriangle, ToggleLeft, ToggleRight, Loader, X
} from 'lucide-react';

export default function AppsPanel() {
  const [tab, setTab] = useState('apps'); // 'apps' | 'startup'

  // ── Apps State ──
  const [apps, setApps] = useState([]);
  const [scanningApps, setScanningApps] = useState(false);
  const [selectedApps, setSelectedApps] = useState(new Set());
  const [uninstalling, setUninstalling] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  // ── Startup State ──
  const [startupItems, setStartupItems] = useState([]);
  const [scanningStartup, setScanningStartup] = useState(false);
  const [togglingId, setTogglingId] = useState(null);

  // ── Toast ──
  const [toast, setToast] = useState(null);

  // ── Apps Functions ──
  const scanApps = async () => {
    setScanningApps(true);
    setApps([]);
    setSelectedApps(new Set());
    setToast(null);
    try {
      const results = await window.macshield.appsScan();
      setApps(results);
    } catch (e) {
      setToast({ type: 'error', message: `Error: ${e.message}` });
    }
    setScanningApps(false);
  };

  const toggleApp = (appPath) => {
    setSelectedApps(prev => {
      const next = new Set(prev);
      if (next.has(appPath)) next.delete(appPath);
      else next.add(appPath);
      return next;
    });
  };

  const uninstallSelected = async () => {
    if (selectedApps.size === 0) return;
    const names = apps.filter(a => selectedApps.has(a.path)).map(a => a.name).join(', ');
    if (!confirm(`¿Desinstalar ${selectedApps.size} app(s)?\n\n${names}\n\nSe moverán a la Papelera.`)) return;

    setUninstalling(true);
    try {
      const results = await window.macshield.appsUninstall([...selectedApps]);
      const ok = results.filter(r => r.success).length;
      setToast({
        type: 'success',
        message: `✅ ${ok}/${results.length} apps desinstaladas. Revisa la Papelera.`,
      });
      setSelectedApps(new Set());
      setTimeout(scanApps, 1500);
    } catch (e) {
      setToast({ type: 'error', message: `Error: ${e.message}` });
    }
    setUninstalling(false);
  };

  // ── Startup Functions ──
  const scanStartup = async () => {
    setScanningStartup(true);
    setStartupItems([]);
    setToast(null);
    try {
      const results = await window.macshield.startupScan();
      setStartupItems(results);
    } catch (e) {
      setToast({ type: 'error', message: `Error: ${e.message}` });
    }
    setScanningStartup(false);
  };

  const toggleStartupItem = async (item) => {
    setTogglingId(item.id);
    try {
      const result = await window.macshield.startupToggle(item.path, !item.enabled);
      if (result.success) {
        setToast({
          type: 'success',
          message: `✅ ${item.label} ${item.enabled ? 'desactivado' : 'activado'}`,
        });
        setTimeout(scanStartup, 500);
      } else {
        setToast({ type: 'error', message: `Error: ${result.error}` });
      }
    } catch (e) {
      setToast({ type: 'error', message: `Error: ${e.message}` });
    }
    setTogglingId(null);
  };

  const filteredApps = apps.filter(a =>
    a.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const formatSize = (bytes) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  return (
    <div className="panel">
      <div className="panel-header">
        <h1 className="panel-title">📦 Aplicaciones</h1>
        <p className="panel-subtitle">
          Desinstala apps y gestiona los programas que se ejecutan al inicio
        </p>
      </div>

      {/* Tab Switcher */}
      <div className="apps-tabs">
        <button
          className={`apps-tab ${tab === 'apps' ? 'active' : ''}`}
          onClick={() => setTab('apps')}
        >
          <Trash2 size={14} />
          Desinstalar Apps
        </button>
        <button
          className={`apps-tab ${tab === 'startup' ? 'active' : ''}`}
          onClick={() => setTab('startup')}
        >
          <Power size={14} />
          Inicio del Sistema
        </button>
      </div>

      {/* ══════════ APPS TAB ══════════ */}
      {tab === 'apps' && (
        <>
          <div className="button-row">
            <button className="btn-scan blue" onClick={scanApps} disabled={scanningApps}>
              {scanningApps ? <span className="spinner" /> : <Search size={16} />}
              {scanningApps ? 'Escaneando...' : 'Escanear Apps'}
            </button>
            {selectedApps.size > 0 && (
              <button
                className="btn-scan"
                style={{
                  background: 'linear-gradient(135deg, #ef4444, #dc2626)',
                  color: 'white',
                  boxShadow: '0 0 20px rgba(239, 68, 68, 0.2)',
                }}
                onClick={uninstallSelected}
                disabled={uninstalling}
              >
                {uninstalling ? <span className="spinner" /> : <Trash2 size={16} />}
                Desinstalar ({selectedApps.size})
              </button>
            )}
          </div>

          {apps.length > 0 && (
            <>
              <div className="apps-search-bar">
                <Search size={14} color="var(--text-muted)" />
                <input
                  type="text"
                  placeholder="Buscar app..."
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  className="apps-search-input"
                />
                {searchTerm && (
                  <X size={14} color="var(--text-muted)" style={{ cursor: 'pointer' }}
                    onClick={() => setSearchTerm('')} />
                )}
              </div>

              <div className="apps-count">
                {filteredApps.length} apps • Total: {formatSize(apps.reduce((s, a) => s + a.size, 0))}
              </div>

              <div className="cleanup-list">
                {filteredApps.map((app, i) => (
                  <div
                    key={app.path}
                    className={`cleanup-item ${selectedApps.has(app.path) ? 'selected' : ''} ${app.isSystem ? 'system-app' : ''}`}
                    onClick={() => !app.isSystem && toggleApp(app.path)}
                    style={{ animationDelay: `${i * 0.02}s`, cursor: app.isSystem ? 'not-allowed' : 'pointer' }}
                  >
                    <div className="cleanup-checkbox">
                      {selectedApps.has(app.path) && <Check size={14} color="white" />}
                    </div>
                    <div className="cleanup-icon" style={{
                      background: app.isSystem ? 'rgba(100,100,120,0.15)' : 'rgba(0, 229, 255, 0.08)',
                      color: app.isSystem ? 'var(--text-muted)' : 'var(--accent-cyan)',
                    }}>
                      <Package size={18} />
                    </div>
                    <div className="cleanup-info">
                      <div className="cleanup-name">{app.name}</div>
                      <div className="cleanup-path">
                        {app.isSystem ? '🔒 App del sistema' : app.path}
                      </div>
                    </div>
                    <div className="cleanup-size" style={{
                      color: app.size > 500 * 1024 * 1024 ? 'var(--accent-orange)' : 'var(--accent-cyan)',
                    }}>
                      {app.sizeFormatted}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {!scanningApps && apps.length === 0 && (
            <div className="empty-state">
              <Package className="empty-state-icon" size={64} />
              <p className="empty-state-text">
                Pulsa "Escanear Apps" para ver las aplicaciones instaladas
              </p>
            </div>
          )}
        </>
      )}

      {/* ══════════ STARTUP TAB ══════════ */}
      {tab === 'startup' && (
        <>
          <div className="button-row">
            <button className="btn-scan blue" onClick={scanStartup} disabled={scanningStartup}>
              {scanningStartup ? <span className="spinner" /> : <Search size={16} />}
              {scanningStartup ? 'Escaneando...' : 'Escanear Inicio'}
            </button>
          </div>

          {startupItems.length > 0 && (
            <div className="cleanup-list">
              {startupItems.map((item, i) => (
                <div
                  key={item.id}
                  className="startup-item"
                  style={{ animationDelay: `${i * 0.03}s` }}
                >
                  <div className="startup-icon" style={{
                    background: item.enabled ? 'rgba(0, 229, 255, 0.1)' : 'rgba(100,100,120,0.1)',
                    color: item.enabled ? 'var(--accent-cyan)' : 'var(--text-muted)',
                  }}>
                    {item.enabled ? <Power size={16} /> : <PowerOff size={16} />}
                  </div>
                  <div className="startup-info">
                    <div className="startup-label">{item.label}</div>
                    <div className="startup-meta">
                      <span className={`startup-scope ${item.scope}`}>
                        {item.scope}
                      </span>
                      {item.program && <span className="startup-program">{item.program}</span>}
                    </div>
                  </div>
                  <button
                    className={`startup-toggle ${item.enabled ? 'on' : 'off'}`}
                    onClick={() => toggleStartupItem(item)}
                    disabled={togglingId === item.id}
                  >
                    {togglingId === item.id ? (
                      <Loader size={16} className="spinning" />
                    ) : item.enabled ? (
                      <ToggleRight size={24} />
                    ) : (
                      <ToggleLeft size={24} />
                    )}
                  </button>
                </div>
              ))}
            </div>
          )}

          {!scanningStartup && startupItems.length === 0 && (
            <div className="empty-state">
              <Power className="empty-state-icon" size={64} />
              <p className="empty-state-text">
                Pulsa "Escanear Inicio" para ver los programas que arrancan con tu Mac
              </p>
            </div>
          )}
        </>
      )}

      {toast && (
        <div className={`result-toast ${toast.type}`}>
          {toast.message}
        </div>
      )}
    </div>
  );
}

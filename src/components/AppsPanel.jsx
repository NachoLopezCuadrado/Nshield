import React, { useState } from 'react';
import {
  Search, Trash2, Check, Package, Power, PowerOff,
  AlertTriangle, ToggleLeft, ToggleRight, Loader, X,
  Beer, Link2, Unlink, Sparkles
} from 'lucide-react';
import ConfirmModal from './ConfirmModal';

export default function AppsPanel() {
  const [tab, setTab] = useState('apps'); // 'apps' | 'brew' | 'startup'

  // ── Apps State ──
  const [apps, setApps] = useState([]);
  const [scanningApps, setScanningApps] = useState(false);
  const [selectedApps, setSelectedApps] = useState(new Set());
  const [uninstalling, setUninstalling] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  // ── Brew State ──
  const [brewPkgs, setBrewPkgs] = useState([]);
  const [scanningBrew, setScanningBrew] = useState(false);
  const [selectedBrew, setSelectedBrew] = useState(new Set());
  const [uninstallingBrew, setUninstallingBrew] = useState(false);
  const [brewSearch, setBrewSearch] = useState('');
  const [brewFilter, setBrewFilter] = useState('all'); // 'all' | 'leaf' | 'dep' | 'formula' | 'cask'
  const [cleaningBrew, setCleaningBrew] = useState(false);

  // ── Startup State ──
  const [startupItems, setStartupItems] = useState([]);
  const [scanningStartup, setScanningStartup] = useState(false);
  const [togglingId, setTogglingId] = useState(null);

  // ── Toast ──
  const [toast, setToast] = useState(null);

  // ── Confirm Modals ──
  const [confirmApps, setConfirmApps] = useState({ isOpen: false, apps: [] });
  const [confirmBrew, setConfirmBrew] = useState({ isOpen: false, names: [] });

  // ── Apps Functions ──
  const scanApps = async () => {
    setScanningApps(true);
    setApps([]);
    setSelectedApps(new Set());
    setToast(null);
    try {
      const results = await window.macshield.appsScan();
      setApps(results);
      if (results.length === 0) {
        setToast({ type: 'error', message: '⚠️ No se encontraron apps en /Applications' });
      }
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
    const selectedAppObjects = apps.filter(a => selectedApps.has(a.path));
    const appNames = selectedAppObjects.map(a => a.name);
    setConfirmApps({ isOpen: true, apps: appNames });
  };

  const handleConfirmAppsUninstall = async () => {
    setConfirmApps({ isOpen: false, apps: [] });
    setUninstalling(true);
    try {
      const results = await window.macshield.appsUninstall([...selectedApps]);
      const ok = results.filter(r => r.success).length;
      setToast({ type: 'success', message: `✅ ${ok}/${results.length} apps desinstaladas` });
      setSelectedApps(new Set());
      setTimeout(scanApps, 1500);
    } catch (e) {
      setToast({ type: 'error', message: `Error: ${e.message}` });
    }
    setUninstalling(false);
  };

  const handleCancelAppsUninstall = () => {
    setConfirmApps({ isOpen: false, apps: [] });
  };

  // ── Brew Functions ──
  const scanBrew = async () => {
    setScanningBrew(true);
    setBrewPkgs([]);
    setSelectedBrew(new Set());
    setToast(null);
    try {
      const results = await window.macshield.brewScan();
      setBrewPkgs(results);
      const deps = results.filter(p => !p.isLeaf).length;
      const leafs = results.filter(p => p.isLeaf).length;
      if (results.length > 0) {
        setToast({
          type: 'success',
          message: `✅ ${results.length} paquetes (${leafs} principales, ${deps} dependencias)`,
        });
      }
    } catch (e) {
      setToast({ type: 'error', message: `Error: ${e.message}` });
    }
    setScanningBrew(false);
  };

  const toggleBrew = (name) => {
    setSelectedBrew(prev => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const uninstallBrew = async () => {
    if (selectedBrew.size === 0) return;
    const names = [...selectedBrew];
    setConfirmBrew({ isOpen: true, names });
  };

  const handleConfirmBrewUninstall = async () => {
    setConfirmBrew({ isOpen: false, names: [] });
    setUninstallingBrew(true);
    try {
      const results = await window.macshield.brewUninstall([...selectedBrew]);
      const ok = results.filter(r => r.success).length;
      setToast({ type: 'success', message: `✅ ${ok}/${results.length} paquetes desinstalados` });
      setSelectedBrew(new Set());
      setTimeout(scanBrew, 1500);
    } catch (e) {
      setToast({ type: 'error', message: `Error: ${e.message}` });
    }
    setUninstallingBrew(false);
  };

  const handleCancelBrewUninstall = () => {
    setConfirmBrew({ isOpen: false, names: [] });
  };

  const brewCleanup = async () => {
    if (!confirm('¿Optimizar Homebrew?\n\n• Eliminar dependencias huérfanas (autoremove)\n• Limpiar versiones antiguas y caché (cleanup)')) return;
    setCleaningBrew(true);
    setToast(null);
    try {
      const result = await window.macshield.brewCleanup();
      setToast({ type: result.success ? 'success' : 'error', message: result.success ? '✅ ' + result.message : '❌ ' + result.message });
      if (result.success) setTimeout(scanBrew, 2000);
    } catch (e) {
      setToast({ type: 'error', message: `Error: ${e.message}` });
    }
    setCleaningBrew(false);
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

  const filteredBrew = brewPkgs.filter(p => {
    if (brewFilter === 'leaf' && !p.isLeaf) return false;
    if (brewFilter === 'dep' && p.isLeaf) return false;
    if (brewFilter === 'formula' && p.type !== 'formula') return false;
    if (brewFilter === 'cask' && p.type !== 'cask') return false;
    if (brewSearch && !p.name.toLowerCase().includes(brewSearch.toLowerCase())) return false;
    return true;
  });

  const formatSize = (bytes) => {
    if (!bytes || bytes === 0) return '0 B';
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
          Desinstala apps, gestiona Homebrew y controla programas de inicio
        </p>
      </div>

      {/* Tab Switcher */}
      <div className="apps-tabs">
        <button className={`apps-tab ${tab === 'apps' ? 'active' : ''}`} onClick={() => setTab('apps')}>
          <Trash2 size={14} /> Desinstalar Apps
        </button>
        <button className={`apps-tab ${tab === 'brew' ? 'active' : ''}`} onClick={() => setTab('brew')}>
          <Beer size={14} /> Homebrew
        </button>
        <button className={`apps-tab ${tab === 'startup' ? 'active' : ''}`} onClick={() => setTab('startup')}>
          <Power size={14} /> Inicio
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
              <button className="btn-scan" style={{
                background: 'linear-gradient(135deg, #ef4444, #dc2626)',
                color: 'white', boxShadow: '0 0 20px rgba(239,68,68,0.2)',
              }} onClick={uninstallSelected} disabled={uninstalling}>
                {uninstalling ? <span className="spinner" /> : <Trash2 size={16} />}
                Desinstalar ({selectedApps.size})
              </button>
            )}
          </div>

          {apps.length > 0 && (
            <>
              <div className="apps-search-bar">
                <Search size={14} color="var(--text-muted)" />
                <input type="text" placeholder="Buscar app..." value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)} className="apps-search-input" />
                {searchTerm && <X size={14} color="var(--text-muted)" style={{ cursor: 'pointer' }} onClick={() => setSearchTerm('')} />}
              </div>
              <div className="apps-count">
                {filteredApps.length} apps • Total: {formatSize(apps.reduce((s, a) => s + a.size, 0))}
              </div>
              <div className="cleanup-list">
                {filteredApps.map((app, i) => (
                  <div key={app.path}
                    className={`cleanup-item ${selectedApps.has(app.path) ? 'selected' : ''} ${app.isSystem ? 'system-app' : ''}`}
                    onClick={() => !app.isSystem && toggleApp(app.path)}
                    style={{ animationDelay: `${i * 0.02}s`, cursor: app.isSystem ? 'not-allowed' : 'pointer' }}>
                    <div className="cleanup-checkbox">
                      {selectedApps.has(app.path) && <Check size={14} color="white" />}
                    </div>
                    <div className="cleanup-icon" style={{
                      background: app.isSystem ? 'rgba(100,100,120,0.15)' : 'rgba(0,229,255,0.08)',
                      color: app.isSystem ? 'var(--text-muted)' : 'var(--accent-cyan)',
                    }}><Package size={18} /></div>
                    <div className="cleanup-info">
                      <div className="cleanup-name">{app.name}</div>
                      <div className="cleanup-path">{app.isSystem ? '🔒 App del sistema' : app.path}</div>
                    </div>
                    <div className="cleanup-size" style={{
                      color: app.size > 500 * 1024 * 1024 ? 'var(--accent-orange)' : 'var(--accent-cyan)',
                    }}>{app.sizeFormatted}</div>
                  </div>
                ))}
              </div>
            </>
          )}

          {scanningApps && (
            <div className="empty-state">
              <span className="spinner" style={{ width: 32, height: 32, borderWidth: 3 }} />
              <p className="empty-state-text" style={{ marginTop: 16 }}>Escaneando /Applications...</p>
            </div>
          )}

          {!scanningApps && apps.length === 0 && (
            <div className="empty-state">
              <Package className="empty-state-icon" size={64} />
              <p className="empty-state-text">Pulsa "Escanear Apps" para ver las aplicaciones instaladas</p>
            </div>
          )}
        </>
      )}

      {/* ══════════ BREW TAB ══════════ */}
      {tab === 'brew' && (
        <>
          <div className="button-row">
            <button className="btn-scan blue" onClick={scanBrew} disabled={scanningBrew}>
              {scanningBrew ? <span className="spinner" /> : <Beer size={16} />}
              {scanningBrew ? 'Escaneando Homebrew...' : 'Escanear Homebrew'}
            </button>
            {selectedBrew.size > 0 && (
              <button className="btn-scan" style={{
                background: 'linear-gradient(135deg, #ef4444, #dc2626)',
                color: 'white', boxShadow: '0 0 20px rgba(239,68,68,0.2)',
              }} onClick={uninstallBrew} disabled={uninstallingBrew}>
                {uninstallingBrew ? <span className="spinner" /> : <Trash2 size={16} />}
                Desinstalar ({selectedBrew.size})
              </button>
            )}
            <button className="btn-scan" style={{
              background: 'linear-gradient(135deg, #8b5cf6, #7c3aed)',
              color: 'white', boxShadow: '0 0 20px rgba(139,92,246,0.2)',
            }} onClick={brewCleanup} disabled={cleaningBrew || scanningBrew}>
              {cleaningBrew ? <span className="spinner" /> : <Sparkles size={16} />}
              {cleaningBrew ? 'Optimizando...' : 'Optimizar Brew'}
            </button>
          </div>

          {brewPkgs.length > 0 && (
            <>
              <div className="apps-search-bar">
                <Search size={14} color="var(--text-muted)" />
                <input type="text" placeholder="Buscar paquete..." value={brewSearch}
                  onChange={e => setBrewSearch(e.target.value)} className="apps-search-input" />
                {brewSearch && <X size={14} color="var(--text-muted)" style={{ cursor: 'pointer' }} onClick={() => setBrewSearch('')} />}
              </div>

              {/* Brew Filters */}
              <div className="brew-filters">
                {[
                  { id: 'all', label: `Todos (${brewPkgs.length})` },
                  { id: 'leaf', label: `📦 Principales (${brewPkgs.filter(p => p.isLeaf).length})` },
                  { id: 'dep', label: `🔗 Dependencias (${brewPkgs.filter(p => !p.isLeaf).length})` },
                  { id: 'formula', label: `Fórmulas (${brewPkgs.filter(p => p.type === 'formula').length})` },
                  { id: 'cask', label: `Casks (${brewPkgs.filter(p => p.type === 'cask').length})` },
                ].map(f => (
                  <button key={f.id}
                    className={`brew-filter-btn ${brewFilter === f.id ? 'active' : ''}`}
                    onClick={() => setBrewFilter(f.id)}>
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="cleanup-list">
                {filteredBrew.map((pkg, i) => (
                  <div key={pkg.name}
                    className={`cleanup-item ${selectedBrew.has(pkg.name) ? 'selected' : ''} ${!pkg.isLeaf ? 'dep-pkg' : ''}`}
                    onClick={() => toggleBrew(pkg.name)}
                    style={{ animationDelay: `${i * 0.02}s` }}>
                    <div className="cleanup-checkbox">
                      {selectedBrew.has(pkg.name) && <Check size={14} color="white" />}
                    </div>
                    <div className="cleanup-icon" style={{
                      background: !pkg.isLeaf ? 'rgba(245,158,11,0.1)' : pkg.type === 'cask' ? 'rgba(139,92,246,0.1)' : 'rgba(0,229,255,0.08)',
                      color: !pkg.isLeaf ? 'var(--accent-orange)' : pkg.type === 'cask' ? '#a78bfa' : 'var(--accent-cyan)',
                    }}>
                      {!pkg.isLeaf ? <Link2 size={18} /> : pkg.type === 'cask' ? <Package size={18} /> : <Beer size={18} />}
                    </div>
                    <div className="cleanup-info">
                      <div className="cleanup-name">
                        {pkg.name}
                        <span className={`brew-type-badge ${pkg.type}`}>{pkg.type}</span>
                        {!pkg.isLeaf && <span className="brew-type-badge dep">dependencia</span>}
                      </div>
                      <div className="cleanup-path">
                        {!pkg.isLeaf
                          ? 'Dependencia de otro paquete'
                          : pkg.type === 'cask' ? 'Aplicación instalada via Homebrew' : 'Paquete instalado por el usuario'}
                      </div>
                    </div>
                    <div className="cleanup-size" style={{
                      color: !pkg.isLeaf ? 'var(--accent-orange)' : 'var(--accent-cyan)',
                    }}>{pkg.sizeFormatted}</div>
                  </div>
                ))}
              </div>
            </>
          )}

          {scanningBrew && (
            <div className="empty-state">
              <span className="spinner" style={{ width: 32, height: 32, borderWidth: 3 }} />
              <p className="empty-state-text" style={{ marginTop: 16 }}>Analizando dependencias de Homebrew...</p>
            </div>
          )}

          {!scanningBrew && brewPkgs.length === 0 && (
            <div className="empty-state">
              <Beer className="empty-state-icon" size={64} />
              <p className="empty-state-text">Pulsa "Escanear Homebrew" para ver fórmulas y casks instalados</p>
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
                <div key={item.id} className="startup-item" style={{ animationDelay: `${i * 0.03}s` }}>
                  <div className="startup-icon" style={{
                    background: item.enabled ? 'rgba(0,229,255,0.1)' : 'rgba(100,100,120,0.1)',
                    color: item.enabled ? 'var(--accent-cyan)' : 'var(--text-muted)',
                  }}>
                    {item.enabled ? <Power size={16} /> : <PowerOff size={16} />}
                  </div>
                  <div className="startup-info">
                    <div className="startup-label">{item.label}</div>
                    <div className="startup-meta">
                      <span className={`startup-scope ${item.scope}`}>{item.scope}</span>
                      {item.program && <span className="startup-program">{item.program}</span>}
                    </div>
                  </div>
                  <button className={`startup-toggle ${item.enabled ? 'on' : 'off'}`}
                    onClick={() => toggleStartupItem(item)} disabled={togglingId === item.id}>
                    {togglingId === item.id ? <Loader size={16} className="spinning" />
                      : item.enabled ? <ToggleRight size={24} /> : <ToggleLeft size={24} />}
                  </button>
                </div>
              ))}
            </div>
          )}

          {scanningStartup && (
            <div className="empty-state">
              <span className="spinner" style={{ width: 32, height: 32, borderWidth: 3 }} />
              <p className="empty-state-text" style={{ marginTop: 16 }}>Escaneando Launch Agents...</p>
            </div>
          )}

          {!scanningStartup && startupItems.length === 0 && (
            <div className="empty-state">
              <Power className="empty-state-icon" size={64} />
              <p className="empty-state-text">Pulsa "Escanear Inicio" para ver los programas que arrancan con tu Mac</p>
            </div>
          )}
        </>
      )}

      {toast && (
        <div className={`result-toast ${toast.type}`}>
          {toast.message}
        </div>
      )}

      {/* Confirm Modals */}
      <ConfirmModal
        isOpen={confirmApps.isOpen}
        title="Desinstalar aplicaciones"
        message="Se moverán a la Papelera. Esta acción no se puede deshacer."
        items={confirmApps.apps}
        onConfirm={handleConfirmAppsUninstall}
        onCancel={handleCancelAppsUninstall}
        variant="danger"
      />

      <ConfirmModal
        isOpen={confirmBrew.isOpen}
        title="Desinstalar paquetes de Homebrew"
        message="Se desinstalarán los siguientes paquetes. Esta acción no se puede deshacer."
        items={confirmBrew.names}
        onConfirm={handleConfirmBrewUninstall}
        onCancel={handleCancelBrewUninstall}
        variant="danger"
      />
    </div>
  );
}

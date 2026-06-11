import React, { useState, useEffect } from 'react';
import {
  Rocket, RefreshCw, Gauge, Database, Zap,
  MonitorSpeaker, Timer, Layout, Globe, HardDrive,
  Cpu, MemoryStick, Activity, CheckCircle2, Loader
} from 'lucide-react';
import GaugeCircle from './GaugeCircle';
import ConfirmModal from './ConfirmModal';

const actions = [
  {
    id: 'flush-dns',
    name: 'Flush DNS Cache',
    desc: 'Limpia la caché de resolución DNS',
    icon: Globe,
    requiresSudo: true,
  },
  {
    id: 'purge-ram',
    name: 'Liberar RAM',
    desc: 'Purga la memoria inactiva del sistema',
    icon: MemoryStick,
    requiresSudo: true,
  },
  {
    id: 'rebuild-spotlight',
    name: 'Rebuild Spotlight',
    desc: 'Reconstruye el índice de búsqueda',
    icon: Database,
    requiresSudo: true,
  },
  {
    id: 'rebuild-launchservices',
    name: 'Rebuild Launch Services',
    desc: 'Repara asociaciones de archivos rotas',
    icon: RefreshCw,
    requiresSudo: false,
  },
  {
    id: 'speed-dock',
    name: 'Acelerar Dock',
    desc: 'Elimina el delay de auto-hide del Dock',
    icon: Layout,
    requiresSudo: false,
  },
  {
    id: 'speed-animations',
    name: 'Acelerar Animaciones',
    desc: 'Reduce la duración de redimensionar ventanas',
    icon: Zap,
    requiresSudo: false,
  },
  {
    id: 'disable-dashboard',
    name: 'Desactivar Dashboard',
    desc: 'Cierra el Dashboard viejo para ahorrar memoria',
    icon: MonitorSpeaker,
    requiresSudo: false,
  },
];

export default function OptimizerPanel() {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(false);
  const [actionStates, setActionStates] = useState({});
  const [toast, setToast] = useState(null);
  const [confirmAction, setConfirmAction] = useState({ isOpen: false, actionId: null, actionName: '' });

  const loadStats = async () => {
    setLoading(true);
    try {
      const data = await window.macshield.optimizerStats();
      setStats(data);
    } catch (e) {
      console.error(e);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadStats();
  }, []);

  const requestAction = (actionId) => {
    const action = actions.find(a => a.id === actionId);
    if (!action) return;
    setConfirmAction({ isOpen: true, actionId, actionName: action.name });
  };

  const handleConfirmAction = async () => {
    const { actionId } = confirmAction;
    setConfirmAction({ isOpen: false, actionId: null, actionName: '' });
    
    setActionStates(prev => ({ ...prev, [actionId]: 'running' }));
    setToast(null);
    try {
      const result = await window.macshield.optimizerRun(actionId);
      setActionStates(prev => ({ ...prev, [actionId]: result.success ? 'done' : 'error' }));
      setToast({
        type: result.success ? 'success' : 'error',
        message: result.success ? `✅ ${result.message}` : `❌ ${result.message}`,
      });
      // Refresh stats after optimization
      if (result.success) {
        setTimeout(loadStats, 1500);
      }
    } catch (e) {
      setActionStates(prev => ({ ...prev, [actionId]: 'error' }));
      setToast({ type: 'error', message: e.message });
    }
  };

  const handleCancelAction = () => {
    setConfirmAction({ isOpen: false, actionId: null, actionName: '' });
  };

  const formatBytes = (bytes) => {
    if (!bytes) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  const getMemColor = (percent) => {
    if (percent <= 60) return '#10b981';
    if (percent <= 80) return '#f59e0b';
    return '#ef4444';
  };

  const getDiskColor = (percent) => {
    if (percent <= 70) return '#10b981';
    if (percent <= 85) return '#f59e0b';
    return '#ef4444';
  };

  return (
    <div className="panel">
      <div className="panel-header">
        <h1 className="panel-title">🚀 Optimización del Sistema</h1>
        <p className="panel-subtitle">
          Monitoriza el rendimiento y aplica optimizaciones para acelerar tu Mac
        </p>
      </div>

      {stats && (
        <>
          <div className="uptime-bar">
            <Timer size={14} />
            <span><strong>{stats.macos}</strong> — {stats.uptime}</span>
          </div>

          <div className="optimizer-stats-grid">
            {/* CPU */}
            <div className="optimizer-stat-card">
              <GaugeCircle
                value={stats.memPercent}
                max={100}
                size={100}
                strokeWidth={8}
                color={getMemColor(stats.memPercent)}
                glowColor={getMemColor(stats.memPercent) + '40'}
                label="RAM"
              />
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 600 }}>
                  {formatBytes(stats.usedMem)} / {formatBytes(stats.totalMem)}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                  {stats.cpu}
                </div>
              </div>
            </div>

            {/* Disk */}
            <div className="optimizer-stat-card">
              <GaugeCircle
                value={stats.disk.percent}
                max={100}
                size={100}
                strokeWidth={8}
                color={getDiskColor(stats.disk.percent)}
                glowColor={getDiskColor(stats.disk.percent) + '40'}
                label="DISCO"
              />
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 600 }}>
                  {stats.disk.used} / {stats.disk.total}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                  {stats.disk.free} libres
                </div>
              </div>
            </div>

            {/* Processes */}
            <div className="optimizer-stat-card" style={{ justifyContent: 'flex-start' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <Activity size={16} color="var(--accent-purple)" />
                <span style={{ fontSize: 13, fontWeight: 700 }}>Top Procesos</span>
              </div>
              <table className="process-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>Proceso</th>
                    <th>RAM</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.processes.slice(0, 5).map((p, i) => (
                    <tr key={i}>
                      <td style={{
                        maxWidth: 120,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}>
                        {p.name}
                      </td>
                      <td style={{
                        color: p.mem > 5 ? 'var(--accent-orange)' : 'var(--text-secondary)',
                        fontWeight: p.mem > 5 ? 700 : 400,
                      }}>
                        {p.mem.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="button-row" style={{ marginBottom: 8 }}>
            <button className="btn-scan outline" onClick={loadStats} disabled={loading}>
              {loading ? <span className="spinner" /> : <RefreshCw size={14} />}
              Refrescar Stats
            </button>
          </div>
        </>
      )}

      {loading && !stats && (
        <div className="empty-state">
          <span className="spinner" style={{ width: 32, height: 32, borderWidth: 3 }} />
          <p className="empty-state-text" style={{ marginTop: 16 }}>Cargando estadísticas...</p>
        </div>
      )}

      <div className="section-header" style={{ marginTop: 24 }}>
        <Zap size={16} /> Acciones de Optimización
      </div>

      <div className="optimizer-actions">
        {actions.map((action, i) => {
          const Icon = action.icon;
          const state = actionStates[action.id];
          return (
            <div
              key={action.id}
              className={`optimizer-action ${state || ''}`}
              onClick={() => !state || state === 'done' ? requestAction(action.id) : null}
              style={{ animationDelay: `${i * 0.05}s` }}
            >
              <div className="optimizer-action-icon">
                {state === 'running' ? (
                  <span className="spinner" style={{ width: 18, height: 18, borderWidth: 2, borderTopColor: 'var(--accent-purple)' }} />
                ) : state === 'done' ? (
                  <CheckCircle2 size={18} />
                ) : (
                  <Icon size={18} />
                )}
              </div>
              <div className="optimizer-action-info">
                <div className="optimizer-action-name">{action.name}</div>
                <div className="optimizer-action-desc">
                  {state === 'running' ? 'Ejecutando...' : state === 'done' ? '¡Completado!' : action.desc}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {toast && (
        <div className={`result-toast ${toast.type}`} style={{ marginTop: 16 }}>
          {toast.message}
        </div>
      )}

      {/* Confirm Action Modal */}
      <ConfirmModal
        isOpen={confirmAction.isOpen}
        title="Confirmar optimización"
        message={`Ejecutar: ${confirmAction.actionName}`}
        items={[]}
        onConfirm={handleConfirmAction}
        onCancel={handleCancelAction}
        variant="warning"
      />
    </div>
  );
}

# 🛠️ MacShield — Implementation Guide

**Guía técnica para implementar las mejoras propuestas**

---

## 📂 Estructura de Archivos Propuesta

```
src/
├── components/
│   ├── OLD/
│   │   ├── SecurityPanel.jsx (620 líneas → refactored)
│   │   └── ...
│   ├── Dashboard/ (NEW)
│   │   ├── Dashboard.jsx
│   │   ├── AlertsCard.jsx
│   │   ├── QuickStats.jsx
│   │   ├── RecommendedActions.jsx
│   │   └── Timeline.jsx
│   ├── Alerts/ (NEW)
│   │   ├── AlertsPanel.jsx
│   │   ├── AlertItem.jsx
│   │   └── AlertDetail.jsx
│   ├── History/ (NEW)
│   │   ├── History.jsx
│   │   ├── StatsSummary.jsx
│   │   ├── TrendChart.jsx
│   │   └── TimelineEvent.jsx
│   ├── Settings/ (NEW)
│   │   ├── Settings.jsx
│   │   ├── MonitoringSettings.jsx
│   │   ├── ScheduledTasks.jsx
│   │   └── BackupSettings.jsx
│   ├── Security/
│   │   ├── SecurityPanel.jsx (REFACTORED - 200 líneas)
│   │   ├── SecurityMetrics.jsx
│   │   ├── SecurityChecks.jsx
│   │   ├── SecurityActions.jsx
│   │   ├── CheckItem.jsx
│   │   ├── MalwareScanner.jsx
│   │   ├── MalwareResults.jsx
│   │   └── ProgressIndicator.jsx
│   └── ... (otros componentes sin cambios)
│
├── hooks/ (NEW)
│   ├── useSecurityState.js
│   ├── useMalwareState.js
│   ├── useAlertSystem.js
│   ├── useBackupSystem.js
│   └── useMonitoring.js
│
├── utils/
│   ├── formatSize.js
│   ├── calculateScore.js
│   ├── dateFormatter.js (NEW)
│   └── analytics.js (NEW)
│
├── db/ (NEW)
│   ├── init.js
│   ├── schema.sql
│   ├── alerts.db
│   ├── history.db
│   └── backups/ (directory)
│
└── App.jsx (UPDATED)
    └── Agregar rutas para Dashboard, Alerts, History
```

---

## 🔧 Ejemplo #1: Hook `useSecurityState`

```javascript
// src/hooks/useSecurityState.js

import { useState, useCallback, useEffect } from 'react';

const SECURITY_SCAN_DEFAULTS = {
  checks: [],
  scanning: false,
  fixing: null,
  selected: new Set(),
  progress: null,
  error: null,
  lastScanTime: null,
};

export function useSecurityState() {
  const [state, setState] = useState(SECURITY_SCAN_DEFAULTS);

  // Calcular score dinámicamente
  const score = useCallback(() => {
    const { checks } = state;
    if (checks.length === 0) return 0;
    
    const passCount = checks.filter(
      c => c.pass && c.category !== 'info'
    ).length;
    const total = checks.filter(c => c.category !== 'info').length;
    
    return total > 0 ? Math.min(100, Math.round((passCount / total) * 100)) : 0;
  }, [state.checks]);

  const runScan = useCallback(async () => {
    setState(prev => ({ ...prev, scanning: true, error: null }));
    
    try {
      const results = await window.macshield.securityScan();
      
      // Auto-select fixable failures
      const fixable = new Set(
        results
          .filter(c => !c.pass && c.fixable && c.category !== 'info')
          .map(c => c.id)
      );

      setState(prev => ({
        ...prev,
        checks: results,
        selected: fixable,
        lastScanTime: new Date(),
        scanning: false,
      }));
    } catch (error) {
      setState(prev => ({
        ...prev,
        error: error.message,
        scanning: false,
      }));
      throw error;
    }
  }, []);

  const runFix = useCallback(async (checkId) => {
    const check = state.checks.find(c => c.id === checkId);
    if (!check) return;

    setState(prev => ({ ...prev, fixing: checkId }));
    
    try {
      const result = await window.macshield.securityFix(check.fixCmd);
      
      if (result.success) {
        // Re-scan automáticamente
        setTimeout(runScan, 1000);
      } else {
        throw new Error(result.message);
      }
    } catch (error) {
      setState(prev => ({
        ...prev,
        error: error.message,
        fixing: null,
      }));
    } finally {
      setState(prev => ({ ...prev, fixing: null }));
    }
  }, [state.checks, runScan]);

  const runFixSelected = useCallback(async () => {
    const fixable = state.checks.filter(
      c => state.selected.has(c.id) && !c.pass && c.fixable && c.category !== 'info'
    );

    if (fixable.length === 0) return;

    setState(prev => ({ ...prev, fixing: 'batch', error: null }));

    let successCount = 0;
    let errors = [];

    for (const check of fixable) {
      try {
        const result = await window.macshield.securityFix(check.fixCmd);
        if (result.success) {
          successCount++;
        } else {
          errors.push(check.name);
        }
      } catch (e) {
        errors.push(check.name);
      }
    }

    if (errors.length === 0) {
      // Success
      setTimeout(runScan, 1200);
    } else {
      setState(prev => ({
        ...prev,
        error: `${successCount} fixed, ${errors.length} failed: ${errors.join(', ')}`,
      }));
    }

    setState(prev => ({ ...prev, fixing: null }));
  }, [state.checks, state.selected, runScan]);

  const toggleSelect = useCallback((id) => {
    setState(prev => {
      const next = new Set(prev.selected);
      next.has(id) ? next.delete(id) : next.add(id);
      return { ...prev, selected: next };
    });
  }, []);

  const selectAllFixable = useCallback(() => {
    const fixable = state.checks
      .filter(c => !c.pass && c.fixable && c.category !== 'info')
      .map(c => c.id);
    setState(prev => ({ ...prev, selected: new Set(fixable) }));
  }, [state.checks]);

  const deselectAll = useCallback(() => {
    setState(prev => ({ ...prev, selected: new Set() }));
  }, []);

  const clearError = useCallback(() => {
    setState(prev => ({ ...prev, error: null }));
  }, []);

  return {
    // State
    checks: state.checks,
    scanning: state.scanning,
    fixing: state.fixing,
    selected: state.selected,
    progress: state.progress,
    error: state.error,
    lastScanTime: state.lastScanTime,
    
    // Computed
    score: score(),
    passCount: state.checks.filter(c => c.pass && c.category !== 'info').length,
    failCount: state.checks.filter(c => !c.pass && c.category !== 'info').length,
    total: state.checks.filter(c => c.category !== 'info').length,
    fixableCount: state.checks.filter(
      c => !c.pass && c.fixable && c.category !== 'info'
    ).length,
    selectedFixableCount: state.checks.filter(
      c => state.selected.has(c.id) && !c.pass && c.fixable && c.category !== 'info'
    ).length,

    // Actions
    runScan,
    runFix,
    runFixSelected,
    toggleSelect,
    selectAllFixable,
    deselectAll,
    clearError,
  };
}
```

---

## 🎨 Ejemplo #2: Componente `Dashboard.jsx` (Simplificado)

```javascript
// src/components/Dashboard/Dashboard.jsx

import React, { useState, useEffect } from 'react';
import { AlertTriangle, TrendingUp, Zap } from 'lucide-react';
import AlertsCard from './AlertsCard';
import QuickStats from './QuickStats';
import RecommendedActions from './RecommendedActions';
import Timeline from './Timeline';
import GaugeCircle from '../GaugeCircle';

export default function Dashboard() {
  const [stats, setStats] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadDashboard();
    
    // Setup polling cada 60 segundos
    const interval = setInterval(refreshStats, 60000);
    return () => clearInterval(interval);
  }, []);

  const loadDashboard = async () => {
    try {
      // Cargar datos desde múltiples fuentes
      const [statsData, alertsData, historyData] = await Promise.all([
        window.macshield.getDashboardStats?.() || getDefaultStats(),
        window.macshield.getAlerts?.() || [],
        window.macshield.getHistory?.({ limit: 5 }) || [],
      ]);

      setStats(statsData);
      setAlerts(alertsData);
      setHistory(historyData);
    } catch (e) {
      console.error('Failed to load dashboard:', e);
    } finally {
      setLoading(false);
    }
  };

  const refreshStats = async () => {
    try {
      const statsData = await window.macshield.getDashboardStats?.();
      if (statsData) {
        setStats(statsData);
      }
    } catch (e) {
      console.error('Failed to refresh stats:', e);
    }
  };

  if (loading) {
    return (
      <div className="panel">
        <div className="empty-state">
          <div className="spinner" />
          <p className="empty-state-text">Loading dashboard...</p>
        </div>
      </div>
    );
  }

  const getHealthStatus = () => {
    if (!stats) return 'unknown';
    if (stats.securityScore >= 80 && stats.diskPercent < 80) return 'healthy';
    if (stats.securityScore >= 60 || stats.diskPercent < 90) return 'warning';
    return 'critical';
  };

  const healthStatus = getHealthStatus();
  const healthEmoji = {
    healthy: '🟢',
    warning: '🟠',
    critical: '🔴',
  }[healthStatus];

  return (
    <div className="panel">
      <div className="panel-header">
        <h1 className="panel-title">📊 Dashboard</h1>
        <p className="panel-subtitle">
          Real-time overview of your system health
        </p>
      </div>

      {/* Health Status Card */}
      {stats && (
        <div className="dashboard-status-card" data-status={healthStatus}>
          <div className="status-emoji">{healthEmoji}</div>
          <div className="status-text">
            <h2 className="status-title">
              {healthStatus === 'healthy'
                ? 'All Good! Your Mac is Healthy'
                : healthStatus === 'warning'
                ? 'Some Issues Need Attention'
                : 'Critical Issues Found'}
            </h2>
            <p className="status-subtitle">
              {stats.securityScore}/100 Security • {stats.diskPercent}% Disk Used
            </p>
          </div>
        </div>
      )}

      {/* Alerts Summary */}
      {alerts.length > 0 && (
        <AlertsCard
          alerts={alerts}
          onFixAll={() => {
            // TODO: Execute auto-fix
          }}
        />
      )}

      {/* Quick Stats Grid */}
      {stats && <QuickStats stats={stats} />}

      {/* Recommended Actions */}
      <RecommendedActions stats={stats} alerts={alerts} />

      {/* Timeline */}
      {history.length > 0 && <Timeline events={history} />}

      {/* Quick Actions Bar */}
      <div className="dashboard-quick-actions">
        <button className="btn-action blue">
          <span>🔍</span> Scan All
        </button>
        <button className="btn-action green">
          <span>⚡</span> Quick Fix
        </button>
        <button className="btn-action outline">
          <span>📊</span> View Reports
        </button>
      </div>
    </div>
  );
}

// Helper para cargar stats por defecto si IPC no está disponible
function getDefaultStats() {
  return {
    securityScore: 0,
    diskPercent: 0,
    memoryPercent: 0,
    processCount: 0,
    lastScan: null,
  };
}
```

---

## 🚨 Ejemplo #3: Sistema de Alertas (main.js)

```javascript
// main.js - Monitoring Setup

const { ipcMain, Notification } = require('electron');
const Database = require('better-sqlite3');

// Setup DB para alertas
const alertDb = new Database('./db/alerts.db');

// Schema
alertDb.exec(`
  CREATE TABLE IF NOT EXISTS alerts (
    id TEXT PRIMARY KEY,
    type TEXT,
    severity TEXT,
    message TEXT,
    source_data TEXT,
    dismissed BOOLEAN DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS alert_history (
    id TEXT PRIMARY KEY,
    alert_id TEXT,
    action TEXT,
    user_action TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (alert_id) REFERENCES alerts(id)
  );
`);

// ═══════════════════════════════════════════════════════════
// Monitoring Loop
// ═══════════════════════════════════════════════════════════

let monitoringInterval = null;
let lastKnownScore = null;

function startMonitoring() {
  console.log('[Monitor] Starting background monitoring...');
  
  // Ejecutar cada 4 horas (14400000 ms)
  monitoringInterval = setInterval(async () => {
    await runMonitoringCheck();
  }, 4 * 60 * 60 * 1000);

  // También ejecutar al iniciar
  runMonitoringCheck();
}

async function runMonitoringCheck() {
  console.log('[Monitor] Running checks...');

  try {
    // 1. Security Score
    await checkSecurityScore();
    
    // 2. Disk Space
    await checkDiskSpace();
    
    // 3. Memory
    await checkMemory();
    
    // 4. Malware (opcional - puede ser muy lento)
    // await checkMalware();
    
  } catch (e) {
    console.error('[Monitor] Error:', e);
  }
}

async function checkSecurityScore() {
  try {
    const results = await window.macshield.securityScan();
    const passCount = results.filter(c => c.pass && c.category !== 'info').length;
    const total = results.filter(c => c.category !== 'info').length;
    const score = total > 0 ? Math.min(100, Math.round((passCount / total) * 100)) : 0;

    console.log(`[Monitor] Security Score: ${score}/100`);

    // Comparar con valor anterior
    if (lastKnownScore !== null && score < lastKnownScore - 10) {
      // Score bajó significativamente
      createAlert({
        id: `sec_drop_${Date.now()}`,
        type: 'security_score_drop',
        severity: 'warning',
        message: `Your security score dropped from ${lastKnownScore} to ${score}. Open N Shield to fix.`,
        source_data: JSON.stringify({ from: lastKnownScore, to: score }),
      });

      // Enviar notificación nativa
      sendNotification(
        '🚨 Security Alert',
        `Your security score dropped to ${score}/100`,
        { tag: 'security_drop' }
      );
    }

    lastKnownScore = score;
  } catch (e) {
    console.error('[Monitor] Security check failed:', e);
  }
}

async function checkDiskSpace() {
  try {
    // Obtener % de disco usado
    const { exec } = require('child_process');
    const diskPercent = await new Promise((resolve, reject) => {
      exec(
        "diskutil info / | grep 'Percentage Used' | awk '{print $NF}' | sed 's/%//'",
        (error, stdout) => {
          if (error) reject(error);
          resolve(parseInt(stdout.trim()));
        }
      );
    });

    console.log(`[Monitor] Disk: ${diskPercent}%`);

    if (diskPercent >= 90) {
      createAlert({
        id: `disk_crit_${Date.now()}`,
        type: 'disk_full',
        severity: 'critical',
        message: `Critical: Disk is ${diskPercent}% full. Run cleanup now!`,
        source_data: JSON.stringify({ percent: diskPercent }),
      });

      sendNotification(
        '🚨 Critical Disk Space',
        `Only ${100 - diskPercent}% free. Open N Shield to cleanup.`,
        { tag: 'disk_full' }
      );
    } else if (diskPercent >= 85) {
      createAlert({
        id: `disk_warn_${Date.now()}`,
        type: 'disk_warning',
        severity: 'warning',
        message: `Warning: Disk is ${diskPercent}% full.`,
        source_data: JSON.stringify({ percent: diskPercent }),
      });
    }
  } catch (e) {
    console.error('[Monitor] Disk check failed:', e);
  }
}

async function checkMemory() {
  try {
    const { exec } = require('child_process');
    const memPercent = await new Promise((resolve, reject) => {
      exec(
        "ps aux | awk '{sum+=$6} END {print sum}' | xargs -I {} bash -c 'python3 -c \"print(int({}/1024/1024*100/$(sysctl -n hw.memsize)/1024/1024))\"'",
        (error, stdout) => {
          if (error) resolve(0); // Si hay error, asumir 0
          resolve(parseInt(stdout.trim()) || 0);
        }
      );
    });

    console.log(`[Monitor] Memory: ${memPercent}%`);

    if (memPercent > 90) {
      createAlert({
        id: `mem_high_${Date.now()}`,
        type: 'memory_high',
        severity: 'warning',
        message: `Memory is at ${memPercent}%. Consider freeing RAM.`,
        source_data: JSON.stringify({ percent: memPercent }),
      });
    }
  } catch (e) {
    console.error('[Monitor] Memory check failed:', e);
  }
}

function createAlert(alertData) {
  try {
    const stmt = alertDb.prepare(`
      INSERT INTO alerts (id, type, severity, message, source_data)
      VALUES (?, ?, ?, ?, ?)
    `);
    
    stmt.run(
      alertData.id,
      alertData.type,
      alertData.severity,
      alertData.message,
      alertData.source_data
    );

    console.log(`[Monitor] Alert created: ${alertData.type}`);
  } catch (e) {
    console.error('[Monitor] Failed to create alert:', e);
  }
}

function sendNotification(title, body, options = {}) {
  const notification = new Notification({
    title,
    body,
    hasReply: false,
    ...options,
  });

  notification.show();
}

// IPC Handlers

ipcMain.handle('get-alerts', (event) => {
  try {
    const alerts = alertDb.prepare(
      'SELECT * FROM alerts WHERE dismissed = 0 ORDER BY created_at DESC LIMIT 50'
    ).all();
    return alerts;
  } catch (e) {
    console.error('Failed to get alerts:', e);
    return [];
  }
});

ipcMain.handle('dismiss-alert', (event, alertId) => {
  try {
    alertDb.prepare('UPDATE alerts SET dismissed = 1 WHERE id = ?').run(alertId);
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
});

// Start monitoring cuando app está listo
app.on('ready', () => {
  startMonitoring();
  // ... resto de setup
});

// Stop monitoring al cerrar
app.on('before-quit', () => {
  if (monitoringInterval) {
    clearInterval(monitoringInterval);
  }
});
```

---

## 📊 Ejemplo #4: Componente `History.jsx` con Chart.js

```javascript
// src/components/History/History.jsx

import React, { useState, useEffect } from 'react';
import { BarChart, TrendingUp, Download } from 'lucide-react';
import GaugeCircle from '../GaugeCircle';

export default function History() {
  const [stats, setStats] = useState(null);
  const [timeline, setTimeline] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadHistory();
  }, []);

  const loadHistory = async () => {
    try {
      const [statsData, timelineData] = await Promise.all([
        window.macshield.getHistoryStats?.({ days: 30 }),
        window.macshield.getTimeline?.({ limit: 20 }),
      ]);

      setStats(statsData);
      setTimeline(timelineData || []);
    } catch (e) {
      console.error('Failed to load history:', e);
    } finally {
      setLoading(false);
    }
  };

  const exportPDF = async () => {
    try {
      // Llamar al backend para generar PDF
      const pdfPath = await window.macshield.exportHistoryPDF?.();
      if (pdfPath) {
        // Abrir el PDF
        window.macshield.openFile?.(pdfPath);
      }
    } catch (e) {
      console.error('Failed to export PDF:', e);
    }
  };

  if (loading) {
    return (
      <div className="panel">
        <div className="empty-state">
          <div className="spinner" />
          <p>Loading history...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="panel">
      <div className="panel-header">
        <h1 className="panel-title">📊 Reports & History</h1>
        <p className="panel-subtitle">
          Your 30-day system improvement summary
        </p>
      </div>

      {stats && (
        <>
          {/* Summary Stats */}
          <div className="history-summary">
            <div className="summary-card">
              <h3>Security Score</h3>
              <div className="summary-stat">
                <span className="summary-value">
                  {stats.securityScoreStart} → {stats.securityScoreEnd}
                </span>
                <span className="summary-change green">
                  ↑ {stats.securityScoreEnd - stats.securityScoreStart} pts
                </span>
              </div>
            </div>

            <div className="summary-card">
              <h3>Disk Cleaned</h3>
              <div className="summary-stat">
                <span className="summary-value">{stats.totalCleaned}</span>
                <span className="summary-change green">
                  {stats.cleanupSessions} cleanups
                </span>
              </div>
            </div>

            <div className="summary-card">
              <h3>Apps Removed</h3>
              <div className="summary-stat">
                <span className="summary-value">{stats.appsUninstalled}</span>
                <span className="summary-change">
                  {stats.spaceFromApps} freed
                </span>
              </div>
            </div>

            <div className="summary-card">
              <h3>Time Saved</h3>
              <div className="summary-stat">
                <span className="summary-value">{stats.timeSavedHours}h</span>
                <span className="summary-change">
                  ~{stats.timeSavedValue} per cleanup
                </span>
              </div>
            </div>
          </div>

          {/* Export Button */}
          <div className="history-export">
            <button onClick={exportPDF} className="btn-action blue">
              <Download size={16} />
              Export as PDF
            </button>
          </div>

          {/* Timeline */}
          <div className="history-timeline">
            <h3 className="section-header">Timeline</h3>
            {timeline.map((event, i) => (
              <div key={event.id} className="timeline-event">
                <div className="timeline-date">
                  {new Date(event.createdAt).toLocaleDateString('es-ES', {
                    month: 'short',
                    day: 'numeric',
                  })}
                </div>
                <div className="timeline-content">
                  <div className="timeline-icon">
                    {getEventIcon(event.type)}
                  </div>
                  <div className="timeline-text">
                    <h4>{event.title}</h4>
                    <p>{event.description}</p>
                  </div>
                  {event.badge && (
                    <span className="timeline-badge">{event.badge}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function getEventIcon(type) {
  const icons = {
    cleanup: '🧹',
    security: '🛡️',
    app_uninstall: '📦',
    malware_scan: '🦠',
    optimize: '⚡',
  };
  return icons[type] || '📌';
}
```

---

## 🗄️ Esquema de Base de Datos (SQLite)

```sql
-- alerts.db

CREATE TABLE alerts (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  -- Types: 'security_score_drop', 'disk_full', 'memory_high', 'malware_found', etc.
  
  severity TEXT NOT NULL,
  -- 'critical', 'warning', 'info'
  
  message TEXT NOT NULL,
  source_data TEXT,
  -- JSON: { from: 42, to: 32 } para score drop
  
  dismissed BOOLEAN DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE alert_history (
  id TEXT PRIMARY KEY,
  alert_id TEXT NOT NULL,
  action TEXT,
  -- 'auto_fixed', 'user_fixed', 'dismissed', 'snoozed'
  
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (alert_id) REFERENCES alerts(id) ON DELETE CASCADE
);

CREATE INDEX idx_alerts_dismissed ON alerts(dismissed);
CREATE INDEX idx_alerts_created ON alerts(created_at DESC);

-- history.db

CREATE TABLE scan_results (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  -- 'security', 'cleanup', 'malware', 'optimizer'
  
  result_data TEXT NOT NULL,
  -- JSON: { score: 89, issues: [...] }
  
  duration_ms INTEGER,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE actions (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  -- 'security_fix', 'cleanup', 'app_uninstall', 'malware_quarantine'
  
  details TEXT,
  -- JSON: { items: [...], space_freed: 3200000000 }
  
  success BOOLEAN,
  error_message TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE backups (
  id TEXT PRIMARY KEY,
  backup_type TEXT NOT NULL,
  -- 'launch_agent', 'plist_config', 'firewall_rules'
  
  original_content TEXT,
  backup_path TEXT,
  is_restored BOOLEAN DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  restored_at DATETIME
);

CREATE INDEX idx_scan_results_created ON scan_results(created_at DESC);
CREATE INDEX idx_actions_created ON actions(created_at DESC);
CREATE INDEX idx_backups_restored ON backups(is_restored);
```

---

## 🧪 Testing: Casos clave

```javascript
// src/hooks/__tests__/useSecurityState.test.js

import { renderHook, act } from '@testing-library/react';
import { useSecurityState } from '../useSecurityState';

describe('useSecurityState', () => {
  it('should calculate score correctly', () => {
    const { result } = renderHook(() => useSecurityState());

    // Mock: 8 de 10 checks pasan
    act(() => {
      result.current.checks = [
        { id: '1', pass: true, category: 'critical' },
        { id: '2', pass: true, category: 'high' },
        // ... 6 más
      ];
    });

    expect(result.current.score).toBe(80);
  });

  it('should auto-select fixable failures', async () => {
    const { result } = renderHook(() => useSecurityState());

    // Mock securityScan
    window.macshield.securityScan = async () => [
      { id: '1', pass: false, fixable: true, category: 'critical' },
      { id: '2', pass: false, fixable: false, category: 'info' },
    ];

    await act(async () => {
      await result.current.runScan();
    });

    expect(result.current.selected.size).toBe(1);
    expect(result.current.selected.has('1')).toBe(true);
  });

  it('should handle errors gracefully', async () => {
    const { result } = renderHook(() => useSecurityState());

    window.macshield.securityScan = async () => {
      throw new Error('Network error');
    };

    await act(async () => {
      try {
        await result.current.runScan();
      } catch (e) {
        // Expected
      }
    });

    expect(result.current.error).toContain('Network error');
    expect(result.current.scanning).toBe(false);
  });
});
```

---

## 📋 Checklist de Implementación

### Fase 1: Refactor (3-4 días)
- [ ] Crear directorio `src/hooks`
- [ ] Extraer `useSecurityState` hook
- [ ] Refactorizar SecurityPanel en componentes
- [ ] Verificar que no se rompan funcionalidades
- [ ] Tests básicos

### Fase 2: Dashboard & Monitoring (4-5 días)
- [ ] Setup SQLite (alerts.db, history.db)
- [ ] Crear Dashboard.jsx
- [ ] Implementar monitoring loop en main.js
- [ ] Crear AlertsPanel.jsx
- [ ] Integrar macOS Notifications
- [ ] Tests E2E

### Fase 3: Reportes & Timeline (3-4 días)
- [ ] Instalar Chart.js
- [ ] Crear History.jsx
- [ ] Implementar PDF export
- [ ] Crear Timeline component
- [ ] Stats calculation

### Fase 4: Extras (2-3 días)
- [ ] Menubar widget
- [ ] Scheduled tasks UI
- [ ] Backup system
- [ ] Polish & UI refinements

---

**Total Estimado:** 12-16 días de desarrollo (1 dev)


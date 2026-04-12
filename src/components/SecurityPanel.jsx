import React, { useState } from 'react';
import {
  Shield, Search, Wrench, Check,
  CheckCircle2, XCircle, Eye, ShieldCheck
} from 'lucide-react';
import GaugeCircle from './GaugeCircle';

export default function SecurityPanel() {
  const [checks, setChecks] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [fixing, setFixing] = useState(null); // null | 'single-id' | 'batch'
  const [selected, setSelected] = useState(new Set());
  const [toast, setToast] = useState(null);

  const runScan = async () => {
    setScanning(true);
    setChecks([]);
    setToast(null);
    setSelected(new Set());
    try {
      const results = await window.macshield.securityScan();
      setChecks(results);
      // Auto-select all fixable failures
      const fixable = new Set(
        results.filter(c => !c.pass && c.fixable && c.category !== 'info').map(c => c.id)
      );
      setSelected(fixable);
    } catch (e) {
      setToast({ type: 'error', message: `Error al escanear: ${e.message}` });
    }
    setScanning(false);
  };

  // Fix a single item
  const runFix = async (check) => {
    setFixing(check.id);
    try {
      const result = await window.macshield.securityFix(check.fixCmd);
      if (result.success) {
        setToast({ type: 'success', message: `✅ ${check.name} corregido correctamente` });
        setTimeout(runScan, 1000);
      } else {
        setToast({ type: 'error', message: `❌ Error: ${result.message}` });
      }
    } catch (e) {
      setToast({ type: 'error', message: `Error: ${e.message}` });
    }
    setFixing(null);
  };

  // Fix all selected items
  const runFixSelected = async () => {
    const fixableChecks = checks.filter(
      c => selected.has(c.id) && !c.pass && c.fixable && c.category !== 'info'
    );
    if (fixableChecks.length === 0) return;

    setFixing('batch');
    setToast(null);
    let successCount = 0;
    let errors = [];

    for (const check of fixableChecks) {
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
      setToast({
        type: 'success',
        message: `✅ ${successCount} problemas corregidos correctamente`,
      });
    } else {
      setToast({
        type: 'error',
        message: `⚠️ ${successCount} corregidos, ${errors.length} fallidos: ${errors.join(', ')}`,
      });
    }

    setFixing(null);
    setTimeout(runScan, 1200);
  };

  const toggleSelect = (id) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const selectAllFixable = () => {
    const fixable = checks
      .filter(c => !c.pass && c.fixable && c.category !== 'info')
      .map(c => c.id);
    setSelected(new Set(fixable));
  };

  const deselectAll = () => setSelected(new Set());

  const passCount = checks.filter(c => c.pass && c.category !== 'info').length;
  const failCount = checks.filter(c => !c.pass && c.category !== 'info').length;
  const total = checks.filter(c => c.category !== 'info').length;
  const score = total > 0 ? Math.min(100, Math.round((passCount / total) * 100)) : 0;

  const fixableFailures = checks.filter(c => !c.pass && c.fixable && c.category !== 'info');
  const selectedFixableCount = fixableFailures.filter(c => selected.has(c.id)).length;

  const getScoreColor = () => {
    if (score >= 90) return '#10b981';
    if (score >= 70) return '#f59e0b';
    return '#ef4444';
  };

  const categoryOrder = ['critical', 'high', 'medium', 'info'];

  return (
    <div className="panel">
      <div className="panel-header">
        <h1 className="panel-title">🛡️ Auditoría de Seguridad</h1>
        <p className="panel-subtitle">
          Analiza la configuración de seguridad de tu Mac y corrige vulnerabilidades
        </p>
      </div>

      <div className="button-row">
        <button
          className="btn-scan blue"
          onClick={runScan}
          disabled={scanning}
        >
          {scanning ? <span className="spinner" /> : <Search size={16} />}
          {scanning ? 'Escaneando...' : 'Escanear Sistema'}
        </button>

        {fixableFailures.length > 0 && (
          <>
            <button
              className="btn-scan outline"
              onClick={selected.size > 0 ? deselectAll : selectAllFixable}
            >
              {selected.size > 0 ? 'Deseleccionar Todo' : 'Seleccionar Todo'}
            </button>
            <button
              className="btn-scan green"
              onClick={runFixSelected}
              disabled={selectedFixableCount === 0 || fixing === 'batch'}
            >
              {fixing === 'batch' ? (
                <span className="spinner" />
              ) : (
                <Wrench size={16} />
              )}
              {fixing === 'batch'
                ? 'Corrigiendo...'
                : `Fix Seleccionados (${selectedFixableCount})`}
            </button>
          </>
        )}
      </div>

      {checks.length > 0 && (
        <>
          <div className="score-summary" style={{ marginTop: 24 }}>
            <div className="score-gauge">
              <GaugeCircle
                value={score}
                max={100}
                size={120}
                strokeWidth={10}
                color={getScoreColor()}
                glowColor={score >= 90 ? 'rgba(16,185,129,0.3)' : score >= 70 ? 'rgba(245,158,11,0.3)' : 'rgba(239,68,68,0.3)'}
                label="SCORE"
              />
            </div>
            <div className="score-stats">
              <div className="score-stat">
                <span className="score-stat-value green">{passCount}</span>
                <span className="score-stat-label">Pasaron</span>
              </div>
              <div className="score-stat">
                <span className="score-stat-value red">{failCount}</span>
                <span className="score-stat-label">Fallaron</span>
              </div>
              <div className="score-stat">
                <span className="score-stat-value blue">{total}</span>
                <span className="score-stat-label">Total</span>
              </div>
            </div>
          </div>

          {categoryOrder.map(cat => {
            const catChecks = checks.filter(c => c.category === cat);
            if (catChecks.length === 0) return null;

            const catLabel = {
              critical: '🔴 Crítico',
              high: '🟠 Alto',
              medium: '🟡 Medio',
              info: '🔵 Información',
            }[cat];

            return (
              <div key={cat}>
                <div className="section-header">{catLabel}</div>
                <div className="status-grid">
                  {catChecks.map((check, i) => {
                    const isFail = !check.pass && check.category !== 'info';
                    const isFixable = isFail && check.fixable;
                    const isSelected = selected.has(check.id);

                    return (
                      <div
                        key={check.id}
                        className={`status-card ${check.pass ? 'pass' : check.category === 'info' ? 'info' : 'fail'} ${isSelected ? 'selected' : ''}`}
                        style={{ animationDelay: `${i * 0.05}s`, cursor: isFixable ? 'pointer' : 'default' }}
                        onClick={() => isFixable && toggleSelect(check.id)}
                      >
                        {/* Checkbox for fixable failures */}
                        {isFixable && (
                          <div
                            className={`cleanup-checkbox`}
                            style={{ flexShrink: 0 }}
                          >
                            {isSelected && <Check size={14} color="white" />}
                          </div>
                        )}

                        <div className={`status-indicator ${check.pass ? 'pass' : check.category === 'info' ? 'info' : 'fail'}`}>
                          {check.pass ? (
                            <CheckCircle2 size={18} />
                          ) : check.category === 'info' ? (
                            <Eye size={18} />
                          ) : (
                            <XCircle size={18} />
                          )}
                        </div>

                        <div className="status-info">
                          <div className="status-name">{check.name}</div>
                          <div className="status-detail" title={check.detail}>{check.detail}</div>
                        </div>

                        <span className={`status-badge ${check.category}`}>
                          {check.category}
                        </span>

                        {isFixable && (
                          <button
                            className="btn-fix"
                            onClick={(e) => {
                              e.stopPropagation();
                              runFix(check);
                            }}
                            disabled={fixing === check.id || fixing === 'batch'}
                          >
                            {fixing === check.id ? (
                              <span className="spinner" style={{ width: 12, height: 12, borderWidth: 1.5 }} />
                            ) : (
                              <>
                                <Wrench size={11} style={{ display: 'inline', marginRight: 4, verticalAlign: 'middle' }} />
                                Fix
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </>
      )}

      {!scanning && checks.length === 0 && (
        <div className="empty-state">
          <Shield className="empty-state-icon" size={64} />
          <p className="empty-state-text">
            Pulsa "Escanear Sistema" para analizar la seguridad de tu Mac
          </p>
        </div>
      )}

      {toast && (
        <div className={`result-toast ${toast.type}`}>
          {toast.message}
        </div>
      )}
    </div>
  );
}

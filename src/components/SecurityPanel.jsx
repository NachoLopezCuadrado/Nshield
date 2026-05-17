import React, { useState } from 'react';
import {
  Shield, Search, Wrench, Check,
  CheckCircle2, XCircle, Eye, ShieldCheck, AlertTriangle, Bug
} from 'lucide-react';
import GaugeCircle from './GaugeCircle';

export default function SecurityPanel() {
  const [checks, setChecks] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [fixing, setFixing] = useState(null); // null | 'single-id' | 'batch'
  const [selected, setSelected] = useState(new Set());
  const [toast, setToast] = useState(null);
  
  // Malware scan state
  const [malwareScanning, setMalwareScanning] = useState(false);
  const [malwareResults, setMalwareResults] = useState(null);
  const [selectedMalware, setSelectedMalware] = useState(new Set());
  const [quarantining, setQuarantining] = useState(false);
  const [updatingDatabase, setUpdatingDatabase] = useState(false);
  const [databaseLastUpdated, setDatabaseLastUpdated] = useState(null);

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

  const runMalwareScan = async () => {
    setMalwareScanning(true);
    setMalwareResults(null);
    setSelectedMalware(new Set());
    try {
      const results = await window.macshield.malwareScan();
      setMalwareResults(results);
      // Auto-select all threats found
      if (results.threats && results.threats.length > 0) {
        setSelectedMalware(new Set(results.threats.map((_, i) => i)));
      }
      setToast({
        type: results.threats?.length > 0 ? 'warning' : 'success',
        message: results.threats?.length > 0 
          ? `⚠️ Se encontraron ${results.threats.length} amenazas`
          : '✅ Sistema limpio - No se detectaron amenazas'
      });
    } catch (e) {
      setToast({ type: 'error', message: `Error en escaneo de malware: ${e.message}` });
    }
    setMalwareScanning(false);
  };

  const quarantineMalware = async () => {
    if (selectedMalware.size === 0) return;
    setQuarantining(true);
    try {
      const threats = Array.from(selectedMalware)
        .map(i => malwareResults.threats[i])
        .filter(t => t);
      const result = await window.macshield.malwareQuarantine(threats.map(t => t.path));
      setToast({
        type: result.success ? 'success' : 'error',
        message: result.success 
          ? `✅ ${selectedMalware.size} amenazas en cuarentena`
          : `Error: ${result.error}`
      });
      setSelectedMalware(new Set());
      setTimeout(runMalwareScan, 1500);
    } catch (e) {
      setToast({ type: 'error', message: `Error al cuarentenar: ${e.message}` });
    }
    setQuarantining(false);
  };

  const updateMalwareDatabase = async () => {
    setUpdatingDatabase(true);
    setToast(null);
    try {
      const result = await window.macshield.malwareUpdateDatabase();
      if (result.success) {
        setDatabaseLastUpdated(result.timestamp);
        setToast({
          type: 'success',
          message: `✅ Base de virus actualizada: ${result.signaturesCount} firmas cargadas (v${result.version})`
        });
      } else {
        setToast({ type: 'error', message: `❌ Error: ${result.error}` });
      }
    } catch (e) {
      setToast({ type: 'error', message: `Error: ${e.message}` });
    }
    setUpdatingDatabase(false);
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

         <button
           className="btn-scan red"
           onClick={runMalwareScan}
           disabled={malwareScanning}
         >
           {malwareScanning ? <span className="spinner" /> : <AlertTriangle size={16} />}
           {malwareScanning ? 'Escaneando Malware...' : 'Escanear Malware'}
         </button>

         <button
           className="btn-scan blue"
           onClick={updateMalwareDatabase}
           disabled={updatingDatabase}
           title="Descargar y actualizar la base de datos de virus"
         >
           {updatingDatabase ? <span className="spinner" /> : <AlertTriangle size={16} />}
           {updatingDatabase ? 'Actualizando BD...' : 'Actualizar BD Virus'}
         </button>
         
         {databaseLastUpdated && (
           <div className="database-info">
             <span className="info-text">
               BD actualizada: {new Date(databaseLastUpdated).toLocaleString('es-ES')}
             </span>
           </div>
         )}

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

      {malwareResults && (
        <div className="security-results">
          <div className="section-header">🦠 Resultados de Escaneo de Malware</div>
          
          {malwareResults.threats && malwareResults.threats.length > 0 ? (
            <>
              <div className="threat-summary">
                <AlertTriangle size={24} style={{ color: '#ff4444' }} />
                <div>
                  <div className="threat-count">Se encontraron {malwareResults.threats.length} amenaza(s)</div>
                  <div className="threat-info">Selecciona las que deseas cuarentenar</div>
                </div>
              </div>

              {selectedMalware.size > 0 && (
                <button
                  className="btn-scan red"
                  onClick={quarantineMalware}
                  disabled={quarantining}
                  style={{ marginBottom: 16 }}
                >
                  {quarantining ? <span className="spinner" /> : <AlertTriangle size={16} />}
                  {quarantining ? 'Cuarentenando...' : `Cuarentenar ${selectedMalware.size} amenaza(s)`}
                </button>
              )}

              <div className="status-grid">
                {malwareResults.threats.map((threat, i) => (
                  <div 
                    key={i}
                    className={`status-item threat-item ${selectedMalware.has(i) ? 'selected' : ''}`}
                    onClick={() => {
                      setSelectedMalware(prev => {
                        const next = new Set(prev);
                        if (next.has(i)) next.delete(i);
                        else next.add(i);
                        return next;
                      });
                    }}
                  >
                    <div className="status-content">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <input 
                          type="checkbox" 
                          checked={selectedMalware.has(i)} 
                          onChange={() => {}}
                          style={{ cursor: 'pointer' }}
                        />
                        <AlertTriangle size={16} style={{ color: '#ff4444' }} />
                        <div style={{ flex: 1 }}>
                          <div className="status-name">{threat.type}</div>
                          <div className="status-detail">{threat.path}</div>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div style={{ padding: 20, textAlign: 'center', color: '#66cc33' }}>
              <CheckCircle2 size={48} style={{ marginBottom: 12 }} />
              <div style={{ fontSize: 18, fontWeight: 500 }}>Sistema Limpio</div>
              <div style={{ fontSize: 14, marginTop: 8 }}>No se detectaron amenazas de malware</div>
            </div>
          )}
        </div>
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

import React, { useState } from 'react';
import {
  Shield, Search, Wrench, Check,
  CheckCircle2, XCircle, Eye, ShieldCheck, AlertTriangle, Bug,
  ShieldAlert, Database, RefreshCw
} from 'lucide-react';
import GaugeCircle from './GaugeCircle';
import ScanProgress from './ScanProgress';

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
  const [scanProgress, setScanProgress] = useState(null); // { step: string, percent: number }
  
  // Security scan progress states (for non-malware scans)
  const [securityScanProgress, setSecurityScanProgress] = useState(0);
  const [securityScanPhase, setSecurityScanPhase] = useState('');
  const [isSecurityScanning, setIsSecurityScanning] = useState(false);
  const securityScanPhases = ['Verificando Firewall...', 'Analizando permisos...', 'Revisando configuración...'];

  const MALWARE_SCAN_STEPS = [
    'Cargando base de datos de firmas...',
    'Escaneando configuración del sistema...',
    'Analizando LaunchAgents y LaunchDaemons...',
    'Verificando shell configs (.zshrc, .bashrc)...',
    'Escaneando archivos temporales...',
    'Escaneando Application Support...',
    'Escaneando volúmenes externos...',
    'Comprobando resultados...',
  ];

  const DB_UPDATE_STEPS = [
    'Conectando al servidor de firmas...',
    'Descargando base de datos de virus...',
    'Verificando integridad de firmas...',
    'Instalando actualización...',
  ];

  const runScan = async () => {
    setScanning(true);
    setIsSecurityScanning(true);
    setSecurityScanProgress(0);
    setSecurityScanPhase(securityScanPhases[0]);
    setChecks([]);
    setToast(null);
    setSelected(new Set());
    
    // Simular progreso incremental
    let phaseIndex = 0;
    let currentProgress = 0;
    const progressInterval = setInterval(() => {
      currentProgress += Math.random() * 20;
      if (currentProgress >= 70 && phaseIndex < securityScanPhases.length - 1) {
        phaseIndex++;
        setSecurityScanPhase(securityScanPhases[phaseIndex]);
        currentProgress = phaseIndex * 25;
      }
      setSecurityScanProgress(Math.min(currentProgress, 90));
    }, 300);
    
    try {
      const results = await window.macshield.securityScan();
      clearInterval(progressInterval);
      setSecurityScanProgress(100);
      setSecurityScanPhase('Escaneo completado ✓');
      setChecks(results);
      // Auto-select all fixable failures
      const fixable = new Set(
        results.filter(c => !c.pass && c.fixable && c.category !== 'info').map(c => c.id)
      );
      setSelected(fixable);
      setTimeout(() => {
        setIsSecurityScanning(false);
        setSecurityScanProgress(0);
      }, 500);
    } catch (e) {
      clearInterval(progressInterval);
      setToast({ type: 'error', message: `Error al escanear: ${e.message}` });
      setIsSecurityScanning(false);
      setSecurityScanProgress(0);
    }
    setScanning(false);
  };

  const runMalwareScan = async () => {
    setMalwareScanning(true);
    setMalwareResults(null);
    setSelectedMalware(new Set());
    setToast(null);

    // Start progress animation
    let stepIndex = 0;
    setScanProgress({ step: MALWARE_SCAN_STEPS[0], percent: 0 });

    const stepInterval = setInterval(() => {
      stepIndex++;
      if (stepIndex < MALWARE_SCAN_STEPS.length) {
        setScanProgress({
          step: MALWARE_SCAN_STEPS[stepIndex],
          percent: Math.round((stepIndex / MALWARE_SCAN_STEPS.length) * 90),
        });
      }
    }, 550);

    const minDuration = new Promise(r => setTimeout(r, MALWARE_SCAN_STEPS.length * 550 + 500));

    try {
      const [results] = await Promise.all([
        window.macshield.malwareScan(),
        minDuration,
      ]);

      clearInterval(stepInterval);
      setScanProgress({ step: 'Escaneo completado ✓', percent: 100 });

      setMalwareResults(results);
      if (results.threats && results.threats.length > 0) {
        setSelectedMalware(new Set(results.threats.map((_, i) => i)));
      }

      const dbInfo = results.database
        ? ` (BD v${results.database.version}, ${results.database.signaturesCount} firmas)`
        : '';
      const volInfo = results.externalVolumes && results.externalVolumes.length > 0
        ? ` · Volúmenes: ${results.externalVolumes.join(', ')}`
        : '';
      const statsInfo = results.stats
        ? ` · ${results.stats.filesScanned} archivos, ${results.stats.dirsScanned} dirs`
        : '';
      setToast({
        type: results.threats?.length > 0 ? 'warning' : 'success',
        message: results.threats?.length > 0
          ? `⚠️ Se encontraron ${results.threats.length} amenazas${dbInfo}${statsInfo}${volInfo}`
          : `✅ Sistema limpio${dbInfo}${statsInfo}${volInfo}`
      });

      setTimeout(() => setScanProgress(null), 800);
    } catch (e) {
      clearInterval(stepInterval);
      setScanProgress(null);
      setToast({ type: 'error', message: `Error en escaneo de malware: ${e.message}` });
    }
    setMalwareScanning(false);
  };

  const quarantineMalware = async () => {
    if (selectedMalware.size === 0) return;
    setQuarantining(true);
    try {
      const threatItems = Array.from(selectedMalware)
        .map(i => malwareResults.threats[i])
        .filter(t => t);
      const result = await window.macshield.malwareQuarantine(threatItems.map(t => t.path));

      if (result.success) {
        setToast({
          type: 'success',
          message: `✅ ${result.message || `${selectedMalware.size} amenazas en cuarentena`}`
        });
      } else if (result.partial) {
        // Some succeeded, some failed
        const failedItems = result.results.filter(r => !r.success);
        const failedNames = failedItems.map(r => `${r.path.split('/').pop()} (${r.error})`).join(', ');
        setToast({
          type: 'warning',
          message: `⚠️ ${result.message}. Fallidos: ${failedNames}`
        });
      } else {
        // All failed
        const errors = result.results
          ? result.results.filter(r => !r.success).map(r => r.error).join(', ')
          : result.error || 'Error desconocido';
        setToast({
          type: 'error',
          message: `❌ Error al cuarentenar: ${errors}`
        });
      }
      setSelectedMalware(new Set());
      // Re-scan after a delay to update the list
      setTimeout(runMalwareScan, 2000);
    } catch (e) {
      setToast({ type: 'error', message: `❌ Error al cuarentenar: ${e.message}` });
    }
    setQuarantining(false);
  };

  const updateMalwareDatabase = async () => {
    setUpdatingDatabase(true);
    setToast(null);

    // Progress animation
    let stepIndex = 0;
    setScanProgress({ step: DB_UPDATE_STEPS[0], percent: 0 });

    const stepInterval = setInterval(() => {
      stepIndex++;
      if (stepIndex < DB_UPDATE_STEPS.length) {
        setScanProgress({
          step: DB_UPDATE_STEPS[stepIndex],
          percent: Math.round((stepIndex / DB_UPDATE_STEPS.length) * 90),
        });
      }
    }, 700);

    const minDuration = new Promise(r => setTimeout(r, DB_UPDATE_STEPS.length * 700 + 400));

    try {
      const [result] = await Promise.all([
        window.macshield.malwareUpdateDatabase(),
        minDuration,
      ]);

      clearInterval(stepInterval);

      if (result.success) {
        setScanProgress({ step: 'Actualización completada ✓', percent: 100 });
        setDatabaseLastUpdated(result.timestamp);
        setToast({
          type: 'success',
          message: `✅ Base de virus actualizada: ${result.signaturesCount} firmas cargadas (v${result.version})`
        });
      } else {
        setScanProgress(null);
        setToast({ type: 'error', message: `❌ Error: ${result.error}` });
      }

      setTimeout(() => setScanProgress(null), 800);
    } catch (e) {
      clearInterval(stepInterval);
      setScanProgress(null);
      setToast({ type: 'error', message: `Error: ${e.message}` });
    }
    setUpdatingDatabase(false);
  };

  // Fix a single item
  const runFix = async (check) => {
    setFixing(check.id);
    try {
      const result = await window.macshield.securityFix(check.id);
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

    // One call for all fixes → a single password prompt at most
    try {
      const batch = await window.macshield.securityFix(fixableChecks.map(c => c.id));
      for (const check of fixableChecks) {
        if (batch.results && batch.results[check.id] && batch.results[check.id].success) successCount++;
        else errors.push(check.name);
      }
    } catch (e) {
      errors = fixableChecks.map(c => c.name);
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
           {malwareScanning ? <span className="spinner" /> : <ShieldAlert size={16} />}
           {malwareScanning ? 'Escaneando Malware...' : 'Escanear Malware'}
         </button>

         <button
           className="btn-scan purple"
           onClick={updateMalwareDatabase}
           disabled={updatingDatabase}
           title="Descargar y actualizar la base de datos de virus"
         >
           {updatingDatabase ? <span className="spinner" /> : <Database size={16} />}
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

      {scanProgress && (
        <div className="scan-progress-card">
          <div className="scan-progress-header">
            <span className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} />
            <span className="scan-progress-step">{scanProgress.step}</span>
            <span className="scan-progress-percent">{scanProgress.percent}%</span>
          </div>
          <div className="progress-bar-wrapper" style={{ marginTop: 10 }}>
            <div
              className="progress-bar-fill"
              style={{ width: `${scanProgress.percent}%` }}
            />
          </div>
        </div>
      )}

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
        <div style={{ marginTop: 8 }}>
          <div className="section-header">🦠 Resultados de Escaneo de Malware</div>
          
          {malwareResults.threats && malwareResults.threats.length > 0 ? (
            <>
              <div className="malware-summary-bar">
                <div className="malware-summary-icon">
                  <ShieldAlert size={22} />
                </div>
                <div className="malware-summary-text">
                  <div className="malware-summary-count">
                    Se encontraron {malwareResults.threats.length} amenaza(s)
                  </div>
                  <div className="malware-summary-hint">Selecciona las que deseas cuarentenar</div>
                </div>
                {selectedMalware.size > 0 && (
                  <button
                    className="btn-scan red"
                    onClick={quarantineMalware}
                    disabled={quarantining}
                  >
                    {quarantining ? <span className="spinner" /> : <ShieldAlert size={16} />}
                    {quarantining ? 'Cuarentenando...' : `Cuarentenar ${selectedMalware.size} amenaza(s)`}
                  </button>
                )}
              </div>

              <div className="status-grid">
                {malwareResults.threats.map((threat, i) => {
                  const isSelected = selectedMalware.has(i);
                  return (
                    <div 
                      key={i}
                      className={`status-card fail ${isSelected ? 'selected' : ''}`}
                      style={{ cursor: 'pointer', animationDelay: `${i * 0.05}s` }}
                      onClick={() => {
                        setSelectedMalware(prev => {
                          const next = new Set(prev);
                          if (next.has(i)) next.delete(i);
                          else next.add(i);
                          return next;
                        });
                      }}
                    >
                      <div
                        className="cleanup-checkbox"
                        style={{ flexShrink: 0 }}
                      >
                        {isSelected && <Check size={14} color="white" />}
                      </div>

                      <div className={`status-indicator fail`}>
                        <AlertTriangle size={18} />
                      </div>

                      <div className="status-info">
                        <div className="status-name">{threat.name}</div>
                        <div className="status-detail" title={threat.path}>
                          {threat.detail || threat.path}
                        </div>
                      </div>

                      <span className={`status-badge ${threat.severity || 'high'}`}>
                        {threat.severity || 'high'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="malware-clean-state">
              <div className="malware-clean-icon">
                <CheckCircle2 size={48} />
              </div>
              <div className="malware-clean-title">Sistema Limpio</div>
              <div className="malware-clean-subtitle">No se detectaron amenazas de malware</div>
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

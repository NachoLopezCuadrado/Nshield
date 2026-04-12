import React, { useState } from 'react';
import {
  Search, Trash2, Check, Archive, FileText,
  Beer, Code, Package, Container, Download,
  FileX, Mail, Sparkles
} from 'lucide-react';

const iconMap = {
  archive: Archive,
  'file-text': FileText,
  beer: Beer,
  code: Code,
  package: Package,
  container: Container,
  'trash-2': Trash2,
  download: Download,
  'file-x': FileX,
  mail: Mail,
};

export default function CleanupPanel() {
  const [categories, setCategories] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [toast, setToast] = useState(null);
  const [cleanedBytes, setCleanedBytes] = useState(0);

  const runScan = async () => {
    setScanning(true);
    setCategories([]);
    setToast(null);
    setCleanedBytes(0);
    try {
      const results = await window.macshield.cleanupScan();
      setCategories(results);
    } catch (e) {
      setToast({ type: 'error', message: `Error al escanear: ${e.message}` });
    }
    setScanning(false);
  };

  const toggleCategory = (id) => {
    setCategories(prev =>
      prev.map(cat =>
        cat.id === id ? { ...cat, selected: !cat.selected } : cat
      )
    );
  };

  const selectAll = () => {
    setCategories(prev => prev.map(cat => ({ ...cat, selected: true })));
  };

  const runCleanup = async () => {
    const selected = categories.filter(c => c.selected);
    if (selected.length === 0) return;

    setCleaning(true);
    setProgress(0);
    setToast(null);

    const selectedIds = selected.map(c => c.id);
    const totalBytes = selected.reduce((sum, c) => sum + c.size, 0);

    try {
      const results = await window.macshield.cleanupClean(selectedIds);

      // Animate progress
      let prog = 0;
      const interval = setInterval(() => {
        prog += 5;
        setProgress(Math.min(prog, 100));
        if (prog >= 100) {
          clearInterval(interval);
        }
      }, 50);

      const successCount = results.filter(r => r.success).length;
      const failedNames = results.filter(r => !r.success).map(r => r.id);
      setCleanedBytes(totalBytes);

      if (failedNames.length === 0) {
        setToast({
          type: 'success',
          message: `✅ ¡${formatSize(totalBytes)} liberados! (${successCount} categorías limpiadas). Las apps abiertas pueden recrear algo de caché.`,
        });
      } else {
        setToast({
          type: 'success',
          message: `⚠️ ${successCount}/${selectedIds.length} limpiados (${formatSize(totalBytes)}). Fallidos: ${failedNames.join(', ')}`,
        });
      }

      // Re-scan after a longer delay to let macOS finish
      setTimeout(runScan, 3500);
    } catch (e) {
      setToast({ type: 'error', message: `Error: ${e.message}` });
    }
    setCleaning(false);
  };

  const formatSize = (bytes) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  const selectedTotal = categories
    .filter(c => c.selected)
    .reduce((sum, c) => sum + c.size, 0);

  const totalDiskUsage = categories.reduce((sum, c) => sum + c.size, 0);

  return (
    <div className="panel">
      <div className="panel-header">
        <h1 className="panel-title">🧹 Limpieza del Sistema</h1>
        <p className="panel-subtitle">
          Encuentra y elimina archivos innecesarios para liberar espacio en disco
        </p>
      </div>

      <div className="button-row">
        <button
          className="btn-scan green"
          onClick={runScan}
          disabled={scanning}
        >
          {scanning ? <span className="spinner" /> : <Search size={16} />}
          {scanning ? 'Escaneando...' : 'Escanear Disco'}
        </button>
        {categories.length > 0 && (
          <>
            <button className="btn-scan outline" onClick={selectAll}>
              Seleccionar Todo
            </button>
            <button
              className="btn-scan green"
              onClick={runCleanup}
              disabled={cleaning || selectedTotal === 0}
            >
              {cleaning ? <span className="spinner" /> : <Trash2 size={16} />}
              {cleaning ? 'Limpiando...' : `Limpiar (${formatSize(selectedTotal)})`}
            </button>
          </>
        )}
      </div>

      {categories.length > 0 && (
        <>
          <div className="cleanup-summary" style={{ marginTop: 20 }}>
            <div className="cleanup-total">
              <span className="cleanup-total-label">Espacio recuperable (seleccionado)</span>
              <span className="cleanup-total-value">{formatSize(selectedTotal)}</span>
            </div>
            <div className="cleanup-total" style={{ textAlign: 'right' }}>
              <span className="cleanup-total-label">Total encontrado</span>
              <span className="cleanup-total-value" style={{ color: 'var(--text-secondary)' }}>
                {formatSize(totalDiskUsage)}
              </span>
            </div>
          </div>

          {cleaning && (
            <div className="progress-bar-wrapper">
              <div className="progress-bar-fill" style={{ width: `${progress}%` }} />
            </div>
          )}

          <div className="cleanup-list">
            {categories.map((cat, i) => {
              const Icon = iconMap[cat.icon] || Archive;
              return (
                <div
                  key={cat.id}
                  className={`cleanup-item ${cat.selected ? 'selected' : ''}`}
                  onClick={() => toggleCategory(cat.id)}
                  style={{ animationDelay: `${i * 0.05}s` }}
                >
                  <div className="cleanup-checkbox">
                    {cat.selected && <Check size={14} color="white" />}
                  </div>
                  <div className="cleanup-icon">
                    <Icon size={18} />
                  </div>
                  <div className="cleanup-info">
                    <div className="cleanup-name">{cat.name}</div>
                    <div className="cleanup-path">{cat.path}</div>
                  </div>
                  <div className="cleanup-size">{cat.sizeFormatted}</div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {!scanning && categories.length === 0 && (
        <div className="empty-state">
          <Sparkles className="empty-state-icon" size={64} />
          <p className="empty-state-text">
            Pulsa "Escanear Disco" para encontrar archivos que puedes eliminar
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

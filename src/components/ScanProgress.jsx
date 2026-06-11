import React, { useEffect, useState } from 'react';

export default function ScanProgress({ isScanning, phase, progress = 0, label = 'Escaneando' }) {
  const [displayProgress, setDisplayProgress] = useState(progress);

  // Smooth progress animation
  useEffect(() => {
    if (!isScanning) {
      setDisplayProgress(100);
      return;
    }
    setDisplayProgress(progress);
  }, [progress, isScanning]);

  if (!isScanning && progress === 0) {
    return null;
  }

  return (
    <div className="scan-progress-container">
      <div className="scan-progress-header">
        {isScanning && <span className="spinner-small" />}
        <div className="scan-progress-text">
          <span className="scan-progress-label">{phase || label}</span>
          <span className="scan-progress-percent">{Math.round(displayProgress)}%</span>
        </div>
      </div>
      <div className="scan-progress-bar">
        <div 
          className={`scan-progress-fill ${isScanning ? 'animating' : 'complete'}`}
          style={{ width: `${displayProgress}%` }}
        />
      </div>
    </div>
  );
}

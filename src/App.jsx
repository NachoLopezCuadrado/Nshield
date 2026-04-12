import React, { useState } from 'react';
import Sidebar from './components/Sidebar';
import SecurityPanel from './components/SecurityPanel';
import CleanupPanel from './components/CleanupPanel';
import OptimizerPanel from './components/OptimizerPanel';
import AppsPanel from './components/AppsPanel';

export default function App() {
  const [activePanel, setActivePanel] = useState('security');

  return (
    <div className="app-layout">
      <div className="titlebar-drag" />
      <Sidebar activePanel={activePanel} onNavigate={setActivePanel} />
      <main className="main-content" data-panel={activePanel}>
        {activePanel === 'security' && <SecurityPanel />}
        {activePanel === 'cleanup' && <CleanupPanel />}
        {activePanel === 'apps' && <AppsPanel />}
        {activePanel === 'optimizer' && <OptimizerPanel />}
      </main>
    </div>
  );
}

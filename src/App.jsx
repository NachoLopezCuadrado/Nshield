import React, { useState } from 'react';
import { ToastProvider } from './context/ToastContext';
import Sidebar from './components/Sidebar';
import SecurityPanel from './components/SecurityPanel';
import CleanupPanel from './components/CleanupPanel';
import OptimizerPanel from './components/OptimizerPanel';
import AppsPanel from './components/AppsPanel';
import FirewallPanel from './components/FirewallPanel';
import PerfectPanel from './components/PerfectPanel';
import EgressPanel from './components/EgressPanel';

function AppContent() {
  const [activePanel, setActivePanel] = useState('perfect');

  return (
    <div className="app-layout">
      <div className="titlebar-drag" />
      <Sidebar activePanel={activePanel} onNavigate={setActivePanel} />
      <main className="main-content" data-panel={activePanel}>
        {activePanel === 'perfect' && <PerfectPanel onNavigate={setActivePanel} />}
        {activePanel === 'security' && <SecurityPanel />}
        {activePanel === 'cleanup' && <CleanupPanel />}
        {activePanel === 'apps' && <AppsPanel />}
        {activePanel === 'firewall' && <FirewallPanel />}
        {activePanel === 'egress' && <EgressPanel />}
        {activePanel === 'optimizer' && <OptimizerPanel />}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AppContent />
    </ToastProvider>
  );
}

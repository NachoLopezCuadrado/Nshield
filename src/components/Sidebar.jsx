import React from 'react';
import { Shield, Trash2, Rocket, Cpu, Package, Flame, WandSparkles, Radar } from 'lucide-react';

const navItems = [
  { id: 'perfect', label: 'Dejar perfecto', icon: WandSparkles },
  { id: 'security', label: 'Seguridad', icon: Shield },
  { id: 'cleanup', label: 'Limpieza', icon: Trash2 },
  { id: 'apps', label: 'Aplicaciones', icon: Package },
  { id: 'firewall', label: 'Firewall', icon: Flame },
  { id: 'egress', label: 'Envíos de datos', icon: Radar },
  { id: 'optimizer', label: 'Optimización', icon: Rocket },
];

import logo from '../assets/logo.png';

export default function Sidebar({ activePanel, onNavigate }) {
  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <img src={logo} alt="N Shield" className="sidebar-brand-logo" />
        <div className="sidebar-brand-text">
          <span className="sidebar-brand-name">N Shield</span>
          <span className="sidebar-brand-version">v1.0.0</span>
        </div>
      </div>

      <nav className="sidebar-nav">
        {navItems.map(item => {
          const Icon = item.icon;
          return (
            <div
              key={item.id}
              className={`nav-item ${activePanel === item.id ? 'active' : ''}`}
              data-panel={item.id}
              onClick={() => onNavigate(item.id)}
            >
              <Icon className="nav-icon" size={20} />
              <span className="nav-label">{item.label}</span>
            </div>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        <span className="sidebar-footer-text">
          <Cpu size={12} style={{ display: 'inline', marginRight: 4, verticalAlign: 'middle' }} />
          macOS • Apple Silicon
        </span>
        <span className="sidebar-footer-text">
          Hecho con ❤️ por Nacho
        </span>
      </div>
    </aside>
  );
}

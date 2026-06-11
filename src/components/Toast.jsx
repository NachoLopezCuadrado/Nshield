import React, { useEffect } from 'react';

const iconMap = {
  success: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  ),
  error: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  ),
  warning: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3.05h16.94a2 2 0 0 0 1.71-3.05L13.71 3.86a2 2 0 0 0-3.42 0z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  ),
  info: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="16" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12.01" y2="8" />
    </svg>
  ),
};

const colorMap = {
  success: 'var(--accent-green)',
  error: 'var(--accent-red)',
  warning: 'var(--accent-orange)',
  info: 'var(--accent-cyan)',
};

function Toast({ id, type = 'info', message, duration = 4000, onRemove }) {
  useEffect(() => {
    if (duration === 0) return;
    const timer = setTimeout(() => {
      onRemove(id);
    }, duration);
    return () => clearTimeout(timer);
  }, [id, duration, onRemove]);

  const toastStyle = {
    position: 'fixed',
    bottom: '20px',
    right: '20px',
    minWidth: '280px',
    maxWidth: '400px',
    padding: '14px 16px',
    borderRadius: 'var(--radius-sm)',
    backgroundColor: 'var(--bg-card)',
    border: `1px solid ${colorMap[type]}`,
    boxShadow: `0 0 12px ${colorMap[type]}20, 0 4px 12px rgba(0,0,0,0.3)`,
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    animation: 'toastSlideIn 0.3s ease-out forwards',
    color: 'var(--text-primary)',
    fontSize: '13px',
    fontFamily: 'var(--font)',
    zIndex: 10000,
  };

  const iconStyle = {
    flexShrink: 0,
    color: colorMap[type],
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  };

  const messageStyle = {
    flex: 1,
    lineHeight: '1.4',
  };

  return (
    <>
      <style>{`
        @keyframes toastSlideIn {
          from {
            opacity: 0;
            transform: translateX(380px);
          }
          to {
            opacity: 1;
            transform: translateX(0);
          }
        }
        @keyframes toastFadeOut {
          from {
            opacity: 1;
            transform: translateX(0);
          }
          to {
            opacity: 0;
            transform: translateX(380px);
          }
        }
      `}</style>
      <div style={toastStyle}>
        <div style={iconStyle}>{iconMap[type]}</div>
        <div style={messageStyle}>{message}</div>
      </div>
    </>
  );
}

export function ToastContainer({ toasts, onRemove }) {
  return (
    <div style={{ position: 'fixed', bottom: 0, right: 0, zIndex: 9999 }}>
      {toasts.map((toast) => (
        <Toast
          key={toast.id}
          id={toast.id}
          type={toast.type}
          message={toast.message}
          duration={toast.duration}
          onRemove={onRemove}
        />
      ))}
    </div>
  );
}

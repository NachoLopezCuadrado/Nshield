import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';

export default function ConfirmModal({ 
  isOpen, 
  title, 
  message, 
  items = [], 
  onConfirm, 
  onCancel, 
  variant = 'danger',
  children = null,
  confirmDisabled = false,
  confirmText = 'Confirmar',
}) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setMounted(true);
    }
  }, [isOpen]);

  if (!mounted) return null;

  const isDanger = variant === 'danger';
  const borderColor = isDanger ? '#ef4444' : '#f59e0b';
  const buttonColor = isDanger ? '#ef4444' : '#f59e0b';
  const glowColor = isDanger ? 'rgba(239, 68, 68, 0.2)' : 'rgba(245, 158, 11, 0.2)';

  const overlayStyle = {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    background: 'rgba(0, 0, 0, 0.6)',
    backdropFilter: 'blur(4px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10000,
    opacity: isOpen ? 1 : 0,
    visibility: isOpen ? 'visible' : 'hidden',
    transition: 'opacity 0.3s ease, visibility 0.3s ease',
  };

  const modalStyle = {
    background: 'linear-gradient(135deg, #0a0a10 0%, #141820 100%)',
    border: `2px solid ${borderColor}`,
    borderRadius: '12px',
    boxShadow: `0 0 40px ${glowColor}, 0 4px 24px rgba(0, 0, 0, 0.7)`,
    maxWidth: '500px',
    width: '90%',
    maxHeight: '80vh',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    animation: isOpen ? 'confirmFadeScale 0.3s ease' : 'none',
  };

  const headerStyle = {
    padding: '24px 24px 16px',
    borderBottom: `1px solid rgba(0, 229, 255, 0.1)`,
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  };

  const titleStyle = {
    fontSize: '18px',
    fontWeight: 700,
    color: '#e0f0ff',
    margin: 0,
  };

  const contentStyle = {
    padding: '24px',
    flex: 1,
    overflow: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
  };

  const messageStyle = {
    fontSize: '14px',
    color: '#8899aa',
    lineHeight: '1.5',
    margin: 0,
  };

  const itemsContainerStyle = {
    background: 'rgba(0, 229, 255, 0.05)',
    border: `1px solid rgba(0, 229, 255, 0.1)`,
    borderRadius: '8px',
    padding: '12px',
    maxHeight: '200px',
    overflowY: 'auto',
    display: items.length > 0 ? 'block' : 'none',
  };

  const itemStyle = {
    fontSize: '13px',
    color: '#e0f0ff',
    padding: '8px 12px',
    margin: '4px 0',
    background: 'rgba(0, 0, 0, 0.3)',
    borderRadius: '6px',
    borderLeft: `3px solid ${borderColor}`,
    wordBreak: 'break-word',
  };

  const closeButtonStyle = {
    background: 'transparent',
    border: 'none',
    color: '#8899aa',
    cursor: 'pointer',
    padding: '4px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: '6px',
    transition: 'all 0.2s ease',
  };

  const footerStyle = {
    padding: '16px 24px 24px',
    borderTop: `1px solid rgba(0, 229, 255, 0.1)`,
    display: 'flex',
    gap: '12px',
    justifyContent: 'flex-end',
  };

  const buttonBaseStyle = {
    padding: '10px 24px',
    borderRadius: '8px',
    fontSize: '13px',
    fontWeight: 600,
    border: 'none',
    cursor: 'pointer',
    transition: 'all 0.2s ease',
    fontFamily: 'var(--font)',
  };

  const cancelButtonStyle = {
    ...buttonBaseStyle,
    background: 'rgba(100, 100, 120, 0.2)',
    color: '#8899aa',
    border: `1px solid rgba(100, 100, 120, 0.3)`,
  };

  const confirmButtonStyle = {
    ...buttonBaseStyle,
    background: borderColor,
    color: '#fff',
    boxShadow: `0 0 20px ${glowColor}`,
    opacity: confirmDisabled ? 0.4 : 1,
    cursor: confirmDisabled ? 'not-allowed' : 'pointer',
  };

  const handleClose = () => {
    if (onCancel) onCancel();
  };

  const handleConfirm = () => {
    if (onConfirm && !confirmDisabled) onConfirm();
  };

  const handleBackdropClick = (e) => {
    if (e.target === e.currentTarget) {
      handleClose();
    }
  };

  return (
    <>
      <style>{`
        @keyframes confirmFadeScale {
          from {
            opacity: 0;
            transform: scale(0.95);
          }
          to {
            opacity: 1;
            transform: scale(1);
          }
        }
      `}</style>
      <div style={overlayStyle} onClick={handleBackdropClick}>
        <div style={modalStyle}>
          {/* Header */}
          <div style={headerStyle}>
            <h2 style={titleStyle}>{title}</h2>
            <button
              style={closeButtonStyle}
              onClick={handleClose}
              onMouseEnter={(e) => {
                e.target.style.background = 'rgba(100, 100, 120, 0.2)';
                e.target.style.color = '#e0f0ff';
              }}
              onMouseLeave={(e) => {
                e.target.style.background = 'transparent';
                e.target.style.color = '#8899aa';
              }}
            >
              <X size={18} />
            </button>
          </div>

          {/* Content */}
          <div style={contentStyle}>
            {message && <p style={messageStyle}>{message}</p>}
            
            {items.length > 0 && (
              <div style={itemsContainerStyle}>
                {items.map((item, idx) => (
                  <div key={idx} style={itemStyle}>
                    {item}
                  </div>
                ))}
              </div>
            )}
            {children}
          </div>

          {/* Footer */}
          <div style={footerStyle}>
            <button
              style={cancelButtonStyle}
              onClick={handleClose}
              onMouseEnter={(e) => {
                e.target.style.background = 'rgba(100, 100, 120, 0.3)';
              }}
              onMouseLeave={(e) => {
                e.target.style.background = 'rgba(100, 100, 120, 0.2)';
              }}
            >
              Cancelar
            </button>
            <button
              style={confirmButtonStyle}
              onClick={handleConfirm}
              disabled={confirmDisabled}
              onMouseEnter={(e) => {
                if (confirmDisabled) return;
                e.target.style.opacity = '0.9';
                e.target.style.transform = 'translateY(-1px)';
              }}
              onMouseLeave={(e) => {
                if (confirmDisabled) return;
                e.target.style.opacity = '1';
                e.target.style.transform = 'translateY(0)';
              }}
            >
              {confirmText}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

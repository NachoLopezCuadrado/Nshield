import React from 'react';

export default function GaugeCircle({
  value = 0,
  max = 100,
  size = 140,
  strokeWidth = 10,
  color = '#3b82f6',
  glowColor = 'rgba(59, 130, 246, 0.3)',
  label = '',
  suffix = '%',
}) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const percent = Math.min(value / max, 1);
  const dashOffset = circumference * (1 - percent);

  return (
    <div className="gauge-wrapper" style={{ width: size, height: size, position: 'relative' }}>
      <svg
        className="gauge-svg"
        width={size}
        height={size}
        style={{ '--gauge-glow': glowColor }}
      >
        <circle
          className="gauge-bg"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={strokeWidth}
        />
        <circle
          className="gauge-fill"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={strokeWidth}
          stroke={color}
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <div
        className="gauge-center-text"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: size,
          height: size,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <span className="gauge-value" style={{ color, fontSize: size * 0.26 }}>
          {Math.round(value)}{suffix}
        </span>
        {label && <span className="gauge-label">{label}</span>}
      </div>
    </div>
  );
}

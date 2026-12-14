import React from 'react';

export const PiHoleLogo: React.FC<{ className?: string }> = ({ className = 'w-7 h-7' }) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Stylized Pi-hole Vortex emblem with ESP32 circuit ring */}
    <path
      d="M32 6C32 6 38 11 38 17C38 20.5 35.5 23 32 23C28.5 23 26 20.5 26 17C26 11 32 6 32 6Z"
      fill="#16A34A"
    />
    <path
      d="M44 10C44 10 43 17 39 20C36.5 21.8 33.5 21.5 32 20C32.5 16 36 11.5 44 10Z"
      fill="#22C55E"
    />
    <circle cx="32" cy="39" r="19" fill="#96060C" />
    <path
      d="M32 24C40.28 24 47 30.72 47 39C47 44.2 44.35 48.78 40.3 51.45C42.2 47.4 41.2 42.3 37.8 39.2C36.2 37.8 34.2 37 32 37C35.8 34.4 36.2 28.8 32 24Z"
      fill="#DC2626"
    />
    <path
      d="M32 54C23.72 54 17 47.28 17 39C17 33.8 19.65 29.22 23.7 26.55C21.8 30.6 22.8 35.7 26.2 38.8C27.8 40.2 29.8 41 32 41C28.2 43.6 27.8 49.2 32 54Z"
      fill="#F87171"
      fillOpacity="0.45"
    />
    <circle cx="32" cy="39" r="5.5" fill="#1A2226" />
  </svg>
);

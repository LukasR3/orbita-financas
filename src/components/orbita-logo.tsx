"use client";
import { useId } from "react";

export function OrbitaLogo({
  size = 34,
  className = "",
}: {
  size?: number;
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const planetGrad = `orbita-pg-${uid}`;
  const planetAura = `orbita-pa-${uid}`;
  const planetRim = `orbita-pr-${uid}`;
  const planetClip = `orbita-pc-${uid}`;
  const backRing = `orbita-br-${uid}`;
  const frontRing = `orbita-fr-${uid}`;
  const satGlow = `orbita-sg-${uid}`;
  const satGrad = `orbita-s-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`orbita-logo ${className}`.trim()}
    >
      <defs>
        <radialGradient id={planetAura} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#4ad49a" stopOpacity="0.28" />
          <stop offset="68%" stopColor="#4ad49a" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#4ad49a" stopOpacity="0" />
        </radialGradient>

        <radialGradient id={planetGrad} cx="32%" cy="26%" r="76%">
          <stop offset="0%" stopColor="#c7ffe6" />
          <stop offset="34%" stopColor="#4ad49a" />
          <stop offset="72%" stopColor="#207d65" />
          <stop offset="100%" stopColor="#122430" />
        </radialGradient>

        <linearGradient id={planetRim} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.58" />
          <stop offset="48%" stopColor="#7ff0c2" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#0f0c18" stopOpacity="0.1" />
        </linearGradient>

        <linearGradient id={backRing} x1="0%" y1="50%" x2="100%" y2="50%">
          <stop offset="0%" stopColor="#6a46c2" />
          <stop offset="55%" stopColor="#a884f5" />
          <stop offset="100%" stopColor="#dfd0ff" />
        </linearGradient>

        <linearGradient id={frontRing} x1="0%" y1="40%" x2="100%" y2="60%">
          <stop offset="0%" stopColor="#8b5cf6" />
          <stop offset="50%" stopColor="#c4adff" />
          <stop offset="100%" stopColor="#f4eeff" />
        </linearGradient>

        <radialGradient id={satGlow} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#e2d1ff" stopOpacity="0.55" />
          <stop offset="60%" stopColor="#b89af2" stopOpacity="0.14" />
          <stop offset="100%" stopColor="#b89af2" stopOpacity="0" />
        </radialGradient>

        <radialGradient id={satGrad} cx="32%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="45%" stopColor="#dfd0ff" />
          <stop offset="100%" stopColor="#9466f5" />
        </radialGradient>

        <clipPath id={planetClip}>
          <circle cx="22.5" cy="25.5" r="10.5" />
        </clipPath>
      </defs>

      <circle cx="22.5" cy="25.5" r="14.5" fill={`url(#${planetAura})`} />

      <g transform="rotate(-28 22.5 25.5)">
        <path
          d="M 2 25.5 A 20.5 7.4 0 0 1 43 25.5"
          stroke={`url(#${backRing})`}
          strokeWidth="2.8"
          strokeLinecap="round"
          opacity="0.78"
        />
      </g>

      <circle cx="22.5" cy="25.5" r="10.5" fill={`url(#${planetGrad})`} />
      <circle
        cx="22.5"
        cy="25.5"
        r="10.05"
        stroke={`url(#${planetRim})`}
        strokeWidth="0.9"
      />

      <g clipPath={`url(#${planetClip})`}>
        <g transform="rotate(-28 22.5 25.5)">
          <path
            d="M 2 26.8 A 20.5 7.4 0 0 0 43 26.8"
            stroke="#09070e"
            strokeWidth="4.6"
            opacity="0.46"
          />
        </g>
      </g>

      <g transform="rotate(-28 22.5 25.5)">
        <path
          d="M 2 25.5 A 20.5 7.4 0 0 0 43 25.5"
          stroke={`url(#${frontRing})`}
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        <path
          d="M 4.5 25.1 A 18 6.4 0 0 0 40.5 25.1"
          stroke="#ffffff"
          strokeWidth="0.85"
          strokeLinecap="round"
          opacity="0.52"
        />

        <circle cx="39.29" cy="21.26" r="6.2" fill={`url(#${satGlow})`} />
        <circle cx="39.29" cy="21.26" r="4.5" fill="#0b0a0e" opacity="0.88" />
        <circle cx="39.29" cy="21.26" r="3.1" fill={`url(#${satGrad})`} />
      </g>
    </svg>
  );
}

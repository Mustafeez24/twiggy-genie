import React from 'react';

export function Mark() {
  return (
    <svg viewBox="0 0 52 52" className="mark" fill="none" aria-hidden="true">
      <path d="M6 32C6 18 13 12 25 12S45 20 45 32V34H6Z" fill="#fa5529" />
      <rect x="2" y="36" width="47" height="6" rx="3" fill="#fa5529" />
      <circle cx="25" cy="10" r="4.2" fill="#fa5529" />
      <path d="M17 24v2m16-2v2m-11 2q3 4 6 0" stroke="white" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M43 2Q44 10 51 10Q44 11 43 18Q42 11 35 10Q42 9 43 2" fill="#fca723" />
    </svg>
  );
}

export function Bag() {
  return (
    <svg className="bag-art" viewBox="0 0 160 130" fill="none" aria-hidden="true">
      <ellipse cx="82" cy="113" rx="52" ry="6" fill="#f6e3d5" />
      <g
        transform="rotate(-7 78 68)"
        strokeLinecap="round"
        strokeLinejoin="round"
        stroke="#ae542d"
        strokeWidth="2.2"
      >
        <path d="M62 45V30a16 16 0 0 1 32 0v14" strokeWidth="4" />
        <path fill="#ffc491" d="M45 40h70l9 67-20 6H39Z" />
        <path fill="#ff995d" d="M104 113l1-73h10l9 67Z" />
        <path d="M113 48v49l-7 12m7-12 10 9" strokeWidth="1.5" />
        <path fill="#ffe3c3" d="M44 39h61l-1 74H37Z" />
        <path d="M55 50V33a16 16 0 0 1 32 0v17" strokeWidth="4.5" />
        <path d="M55 50V33a16 16 0 0 1 32 0v17" stroke="#fff3de" strokeWidth="1.3" />
        <path d="M57 72v5m27-5v5m-18 3q5 7 10 0" stroke="#7b3820" strokeWidth="3.5" />
        <path d="M50 81h6m29 0h6" stroke="#ff946b" strokeWidth="3.5" />
      </g>
      <path
        d="M24 44q1 10 9 10-8 1-9 10-1-9-9-10 8-1 9-10m109-24q2 10 10 11-9 1-10 11-1-10-10-11 9-1 10-11"
        fill="#ffb34f"
      />
      <path d="M24 84l-7 4m118-18 6-4m-8 14 8 2" stroke="#f17444" strokeLinecap="round" strokeWidth="3" />
    </svg>
  );
}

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

function Leaves({ x, y, angle = 0 }: { x: number; y: number; angle?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle})`}>
      <path fill="#276c41" d="M0 0Q-16-5-13-14Q-4-15 0 0Q0-18 8-20Q16-8 0 0Q11-10 17-5Q14 3 0 0" />
      <path d="M0 0L7-14M0 0l-10-11" stroke="#aad14d" strokeWidth="1.7" fill="none" />
    </g>
  );
}

function Dosa() {
  return (
    <>
      <ellipse cx="106" cy="87" rx="86" ry="39" fill="#b05c22" opacity=".18" />
      <ellipse cx="106" cy="79" rx="87" ry="40" fill="#d3bba2" stroke="#62381b" strokeWidth="2" />
      <ellipse cx="106" cy="75" rx="87" ry="40" fill="#fffaf0" stroke="#62381b" strokeWidth="2" />
      <path d="M28 74Q92 27 181 69Q167 109 65 103Z" fill="#547f35" />
      <path d="M33 76 173 71M75 75l20 26M104 75l20 24M132 72l13 20" stroke="#9ab745" strokeWidth="2" />
      <g transform="rotate(-17 99 60)">
        <path
          d="M43 44L159 34C186 28 193 71 170 77L48 84Z"
          fill="#d1741b"
          stroke="#7e380d"
          strokeWidth="2"
        />
        <path d="M43 44L159 34Q174 32 180 52L59 63Z" fill="#ffbc43" />
        <path d="M52 46L160 37Q169 35 175 45L58 53Z" fill="#ffdd79" />
        <path
          d="M71 74 159 65M96 59l54-6m-61-6 29-3"
          stroke="#ffae28"
          strokeWidth="4"
          strokeLinecap="round"
        />
        {Array.from({ length: 35 }, (_, i) => (
          <ellipse
            key={i}
            cx={67 + ((i * 23) % 103)}
            cy={47 + ((i * 13) % 28) - (i % 5)}
            rx={(i % 3) + 0.7}
            ry="1.1"
            fill="#aa4c09"
            opacity=".6"
          />
        ))}
        <ellipse cx="46" cy="64" rx="19" ry="21" fill="#ffcb50" stroke="#80431d" strokeWidth="2" />
        <ellipse cx="46" cy="65" rx="14" ry="16" fill="#793711" />
        <path d="M33 70Q32 59 39 63Q45 52 50 63Q61 62 58 72Q49 85 37 76Z" fill="#ffbe24" />
        <path d="M36 70l5-6 6 6 6-4" fill="none" stroke="#83a61e" strokeWidth="4" />
      </g>
      {['#e44c1d', '#faf1d3', '#8bad46'].map((color, i) => (
        <g key={color} transform={`translate(${105 + i * 34} ${100 - i * 7})`}>
          <path d="M-17 0Q-15 28 15 12L17 0Z" fill="#ceaf8d" stroke="#67462b" strokeWidth="1.7" />
          <ellipse rx="18" ry="10" fill="#fff" stroke="#67462b" strokeWidth="1.7" />
          <ellipse cy="1" rx="14.5" ry="7" fill={color} />
          <path d="M-8-1l7 4 6-6" stroke="#477833" strokeWidth="3" fill="none" />
          <circle cx="6" cy="3" r="1.5" fill="#532a18" />
        </g>
      ))}
      <Leaves x={80} y={94} angle={-60} />
    </>
  );
}

function Bowl({ noodles }: { noodles: boolean }) {
  return (
    <>
      <ellipse cx="106" cy="119" rx="63" ry="6.5" fill="#8c5022" opacity=".19" />
      <ellipse cx="106" cy="62" rx="74" ry="29" stroke="#492910" strokeWidth="2" fill="#fff9df" />
      <ellipse cx="106" cy="65" rx="69" ry="26" fill={noodles ? '#da751c' : '#b94218'} />
      {noodles ? (
        <g>
          <path d="M114 68L173 7M125 73l65-56" stroke="#633419" strokeWidth="5.5" strokeLinecap="round" />
          {Array.from({ length: 19 }, (_, i) => (
            <path
              key={i}
              d={`M${44 + i * 3} ${69 - (i % 6) * 4}q18 -30 32 -12t28 -2q15 -17 24 10t14 6`}
              fill="none"
              stroke={['#ffda5f', '#ae4f0b', '#ffab22', '#ffdf87'][i % 4]}
              strokeWidth={4 - (i % 2)}
              strokeLinecap="round"
            />
          ))}
          <path
            d="M64 62l9-14m36 15 20-12m9 23 21-14M85 70 73 58"
            stroke="#e93e19"
            strokeWidth="6"
            strokeLinecap="round"
          />
        </g>
      ) : (
        <>
          {[
            [49, 59],
            [74, 46],
            [108, 45],
            [143, 49],
            [77, 67],
            [115, 62],
            [144, 70],
          ].map(([x, y], i) => (
            <g key={i} transform={`translate(${x} ${y}) rotate(${i % 2 ? 12 : -14})`}>
              <path d="M-11-9h25V9L5 15h-20V-5Z" fill="#c34915" stroke="#89330d" strokeWidth="1.8" />
              <path fill="#ff9335" d="M-14-5H6v18h-20Z" />
              <path fill="#ffcd69" d="M-15-6l7-6h23L6-5Z" />
              <path d="M-9 1l4 2m7 4-4 1" stroke="#eb5824" strokeWidth="3" />
            </g>
          ))}
          <path
            d="M44 56q7-18 17-10L50 62m40-3q5-25 14-18L99 58m37 6 9-17 9 14"
            fill="#619628"
            stroke="#335923"
            strokeWidth="2"
          />
        </>
      )}
      <Leaves x={91} y={46} angle={-25} />
      <Leaves x={133} y={69} angle={60} />
      {Array.from({ length: 18 }, (_, i) => (
        <path
          key={i}
          d={`M${55 + ((i * 37) % 106)} ${51 + ((i * 5) % 27)}l5 2`}
          stroke={i % 2 ? '#2c7434' : '#fdf2b6'}
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      ))}
      <path
        d="M32 63Q101 106 180 63C172 135 42 137 32 63Z"
        fill={noodles ? '#f5eee1' : '#fa6132'}
        stroke="#56321d"
        strokeWidth="2"
      />
      <path d="M48 84Q105 116 165 84Q131 139 66 106Z" fill={noodles ? '#e8d2b5' : '#d94421'} />
      <path
        d="M34 68Q105 111 179 68"
        fill="none"
        stroke={noodles ? '#318988' : '#ffc656'}
        strokeWidth="5"
      />
      <path
        d="M90 99h31M77 95h5m46 0h7"
        stroke={noodles ? '#459693' : '#ffd08b'}
        strokeWidth="3"
        strokeLinecap="round"
      />
    </>
  );
}

export function DishArt({ kind }: { kind: 'dosa' | 'noodles' | 'paneer' }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 214 135" className="dish-art">
      <path d="M24 30q0 8 8 9-8 1-8 9-1-8-9-9 8-1 9-9m163 54q0 7 8 8-7 1-8 9-1-7-8-9 8-1 8-8" fill="#fff" />
      {kind === 'dosa' ? <Dosa /> : <Bowl noodles={kind === 'noodles'} />}
    </svg>
  );
}

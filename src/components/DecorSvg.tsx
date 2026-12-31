// El yapımı sıcak dekor SVG öğeleri ve raf ışık dizisi.
// Ağır filtre kullanılmaz. Parlama yalnızca gradyan ve opaklıkla yapılır.
import { useEffect, useId, useRef, useState } from 'react';
import type { DecorType } from '../types/library';

export interface DecorMeta {
  type: DecorType;
  name: string;
  description: string;
  widthPx: number;
  heightPx: number;
}

export const DECOR_CATALOG: readonly DecorMeta[] = [
  { type: 'cat-stack', name: 'Kedi ve kitap yığını', description: 'Üç eski cilt ve üstlerinde oturan zencefil kedi.', widthPx: 104, heightPx: 124 },
  { type: 'turkish-tea', name: 'İnce belli çay', description: 'Tabakta duran sıcak Türk çayı.', widthPx: 54, heightPx: 78 },
  { type: 'turntable', name: 'Pikap', description: 'Dokununca yağmur sesini açar veya kapatır.', widthPx: 108, heightPx: 82 },
  { type: 'candle', name: 'Mum', description: 'Pirinç tabakta titrek alevli mum.', widthPx: 58, heightPx: 94 },
  { type: 'tulip-pot', name: 'Lale saksısı', description: 'Seramik saksıda pembe laleler.', widthPx: 66, heightPx: 100 },
  { type: 'terrarium', name: 'Cam fanus', description: 'İçinde yosun ve minik sukulentler olan cam fanus.', widthPx: 74, heightPx: 104 },
  { type: 'hourglass', name: 'Kum saati', description: 'Pirinç çerçeveli altın kum saati.', widthPx: 50, heightPx: 92 },
  { type: 'lantern-hanging', name: 'Asma fener', description: 'Raf altına asılan ferforje fener.', widthPx: 58, heightPx: 106 },
  { type: 'lantern-floor', name: 'Yer feneri', description: 'Ahşap kaideli pirinç fener.', widthPx: 58, heightPx: 108 },
  { type: 'typewriter', name: 'Daktilo', description: 'Adaçayı yeşili eski daktilo.', widthPx: 108, heightPx: 88 },
  { type: 'daisy-vase', name: 'Papatya vazosu', description: 'Cam vazoda beyaz papatyalar.', widthPx: 68, heightPx: 108 },
];

export function getDecorMeta(type: DecorType): DecorMeta {
  return DECOR_CATALOG.find((entry) => entry.type === type) ?? DECOR_CATALOG[0]!;
}

/* ——— Raf ışık dizisi ——— */

const FAIRY_SCALLOPS = 3;
const FAIRY_BULBS_PER_SCALLOP = 5;
const FAIRY_WIRE_TOP = 4;
const FAIRY_SAG = 30;

interface FairyBulb {
  xPct: number;
  topPx: number;
  index: number;
}

const FAIRY_BULBS: readonly FairyBulb[] = (() => {
  const bulbs: FairyBulb[] = [];
  let index = 0;
  for (let scallop = 0; scallop < FAIRY_SCALLOPS; scallop += 1) {
    for (let j = 0; j < FAIRY_BULBS_PER_SCALLOP; j += 1) {
      const t = (j + 0.5) / FAIRY_BULBS_PER_SCALLOP;
      const wireY = FAIRY_WIRE_TOP + FAIRY_SAG * 4 * t * (1 - t);
      bulbs.push({ xPct: ((scallop + t) / FAIRY_SCALLOPS) * 100, topPx: wireY + 3, index });
      index += 1;
    }
  }
  return bulbs;
})();

const FAIRY_WIRE_PATHS: readonly string[] = (() => {
  const paths: string[] = [];
  for (let scallop = 0; scallop < FAIRY_SCALLOPS; scallop += 1) {
    const x0 = scallop * 100;
    const x1 = (scallop + 1) * 100;
    const controlY = FAIRY_WIRE_TOP + FAIRY_SAG * 2;
    paths.push(`M ${x0} ${FAIRY_WIRE_TOP} Q ${x0 + 50} ${controlY} ${x1} ${FAIRY_WIRE_TOP}`);
  }
  return paths;
})();

export function FairyLights({ evening, className = '' }: { evening: boolean; className?: string }) {
  return (
    <div className={`pointer-events-none absolute inset-x-0 top-0 h-[52px] select-none ${className}`} aria-hidden="true">
      <div
        className="absolute inset-x-0 top-0 h-[88px] transition-opacity duration-700"
        style={{
          opacity: evening ? 1 : 0,
          background:
            'radial-gradient(62% 100% at 50% 0%, rgba(255,182,92,0.24) 0%, rgba(255,182,92,0.09) 46%, transparent 76%)',
        }}
      />
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 300 52" preserveAspectRatio="none" aria-hidden="true">
        {FAIRY_WIRE_PATHS.map((d, index) => (
          <path
            key={index}
            d={d}
            fill="none"
            stroke={evening ? '#7a5c36' : '#4b5364'}
            strokeWidth="1.3"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      {[0, 1, 2, 3].map((pin) => (
        <span
          key={pin}
          className="absolute top-[1px] size-[4px] -translate-x-1/2 rounded-full"
          style={{
            left: `${(pin / FAIRY_SCALLOPS) * 100}%`,
            backgroundColor: evening ? '#d8a75c' : '#7e8798',
          }}
        />
      ))}
      {FAIRY_BULBS.map((bulb) => (
        <span
          key={bulb.index}
          className={`fairy-bulb absolute ${evening ? 'fairy-light' : ''}`}
          style={{
            left: `${bulb.xPct}%`,
            top: `${bulb.topPx}px`,
            width: 6,
            height: 10,
            marginLeft: -3,
            borderRadius: '45% 45% 50% 50% / 36% 36% 64% 64%',
            background: evening
              ? 'radial-gradient(circle at 50% 36%, #fff6dc 0%, #ffd38c 46%, #f2a447 100%)'
              : 'radial-gradient(circle at 50% 36%, rgba(255,255,255,0.92), rgba(214,219,226,0.6) 58%, rgba(140,150,164,0.5))',
            boxShadow: evening
              ? '0 0 8px 2px rgba(255,190,110,0.78), 0 0 22px 8px rgba(255,170,80,0.32)'
              : 'none',
            opacity: evening ? 1 : 0.72,
            animationDuration: `${2.9 + (bulb.index % 5) * 0.42}s`,
            animationDelay: `${(bulb.index % 7) * 0.34}s`,
          }}
        />
      ))}
    </div>
  );
}

/* ——— Dekor öğeleri ——— */

interface ArtProps {
  evening: boolean;
  uid: string;
  lit: boolean;
  rainPlaying: boolean;
}

function CatStackArt({ evening, uid, lit }: ArtProps) {
  const eye = evening ? '#ffd98a' : '#3a2a1e';
  return (
    <>
      <defs>
        <linearGradient id={`${uid}-fur`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#E7A25C" />
          <stop offset="100%" stopColor="#C47A3C" />
        </linearGradient>
        <linearGradient id={`${uid}-b1`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#7E3A3A" />
          <stop offset="100%" stopColor="#5E2428" />
        </linearGradient>
        <linearGradient id={`${uid}-b2`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#376B5A" />
          <stop offset="100%" stopColor="#254B40" />
        </linearGradient>
        <linearGradient id={`${uid}-b3`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#CF9648" />
          <stop offset="100%" stopColor="#A87430" />
        </linearGradient>
      </defs>
      {/* Kitap yığını */}
      <rect x="6" y="108" width="92" height="12" rx="2.5" fill={`url(#${uid}-b1)`} />
      <rect x="6" y="108" width="5" height="12" rx="1.5" fill="#3E171A" />
      <line x1="18" y1="111" x2="88" y2="111" stroke="#D6A756" strokeWidth="1" opacity="0.75" />
      <line x1="18" y1="117" x2="72" y2="117" stroke="#D6A756" strokeWidth="0.8" opacity="0.5" />
      <rect x="13" y="95" width="82" height="12" rx="2.5" fill={`url(#${uid}-b2)`} />
      <rect x="13" y="95" width="5" height="12" rx="1.5" fill="#173229" />
      <line x1="25" y1="99" x2="86" y2="99" stroke="#E0C28A" strokeWidth="0.9" opacity="0.7" />
      <rect x="9" y="82" width="88" height="12" rx="2.5" fill={`url(#${uid}-b3)`} />
      <rect x="9" y="82" width="5" height="12" rx="1.5" fill="#7E5520" />
      <line x1="21" y1="86" x2="62" y2="86" stroke="#3A2A1E" strokeWidth="0.9" opacity="0.7" />
      <line x1="21" y1="90" x2="48" y2="90" stroke="#3A2A1E" strokeWidth="0.8" opacity="0.5" />
      {/* Kuyruk */}
      <g className="cat-tail">
        <path
          d="M66 77 C84 79 94 68 88 55 C86 50 80 50 79 55"
          fill="none"
          stroke={`url(#${uid}-fur)`}
          strokeWidth="6.5"
          strokeLinecap="round"
        />
        <path d="M86 55 C85 51 81 50 79 53" fill="none" stroke="#F0C48E" strokeWidth="2" strokeLinecap="round" />
      </g>
      {/* Gövde */}
      <path d="M35 82 C33 66 38 54 52 54 C66 54 71 66 69 82 Z" fill={`url(#${uid}-fur)`} />
      <ellipse cx="52" cy="72" rx="8" ry="9" fill="#F6D7AE" opacity="0.85" />
      <path d="M37 66 C40 64 44 65 46 68" fill="none" stroke="#A85F2A" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M67 66 C64 64 60 65 58 68" fill="none" stroke="#A85F2A" strokeWidth="1.6" strokeLinecap="round" />
      {/* Kulaklar */}
      <path d="M39 38 L41 22 L51 32 Z" fill="#D98B4A" />
      <path d="M42 35 L43 27 L48 32 Z" fill="#E9A9A0" />
      <path d="M65 38 L63 22 L53 32 Z" fill="#D98B4A" />
      <path d="M62 35 L61 27 L56 32 Z" fill="#E9A9A0" />
      {/* Kafa */}
      <ellipse cx="52" cy="42" rx="14.5" ry="13" fill={`url(#${uid}-fur)`} />
      <path d="M46 31 L48 35 M52 29 L52 34 M58 31 L56 35" stroke="#A85F2A" strokeWidth="1.5" strokeLinecap="round" fill="none" />
      <ellipse cx="46" cy="42" rx="2.1" ry="2.5" fill={eye} />
      <ellipse cx="58" cy="42" rx="2.1" ry="2.5" fill={eye} />
      <circle cx="45.4" cy="41.4" r="0.7" fill="#fff" opacity="0.85" />
      <circle cx="57.4" cy="41.4" r="0.7" fill="#fff" opacity="0.85" />
      <path d="M50 46.5 L54 46.5 L52 48.6 Z" fill="#D9797A" />
      <path d="M52 48.8 C52 50.4 50.2 50.8 49.2 49.8 M52 48.8 C52 50.4 53.8 50.8 54.8 49.8" fill="none" stroke="#7A4A2A" strokeWidth="1" strokeLinecap="round" />
      <path d="M43 47 L34 46 M43 49 L35 50.5 M61 47 L70 46 M61 49 L69 50.5" stroke="#F6E4CB" strokeWidth="0.9" strokeLinecap="round" opacity="0.85" />
      {/* Ön patiler */}
      <ellipse cx="44" cy="80.5" rx="5" ry="2.6" fill="#F0C48E" />
      <ellipse cx="60" cy="80.5" rx="5" ry="2.6" fill="#F0C48E" />
      {lit ? <circle cx="52" cy="60" r="26" fill="#FFB45E" opacity="0.05" /> : null}
    </>
  );
}

function TurkishTeaArt({ evening, uid }: ArtProps) {
  const steamColor = evening ? '#ffe6bd' : '#ffffff';
  return (
    <>
      <defs>
        <linearGradient id={`${uid}-tea`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#D9661F" />
          <stop offset="55%" stopColor="#B8451A" />
          <stop offset="100%" stopColor="#8E2F12" />
        </linearGradient>
        <linearGradient id={`${uid}-glass`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.32" />
          <stop offset="45%" stopColor="#ffffff" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0.22" />
        </linearGradient>
        <linearGradient id={`${uid}-saucer`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F5EFE3" />
          <stop offset="100%" stopColor="#CFC3AD" />
        </linearGradient>
      </defs>
      {/* Buhar */}
      <g fill="none" stroke={steamColor} strokeWidth="1.7" strokeLinecap="round" opacity="0.6">
        <path className="steam-wisp" d="M21 16 C18 12 23 9 21 4" style={{ animationDelay: '0s' }} />
        <path className="steam-wisp" d="M27 14 C24 10 29 6 27 1" style={{ animationDelay: '1.1s' }} />
        <path className="steam-wisp" d="M33 16 C30 12 35 9 33 4" style={{ animationDelay: '2.2s' }} />
      </g>
      {/* Tabak */}
      <ellipse cx="27" cy="67" rx="23" ry="6.5" fill={`url(#${uid}-saucer)`} />
      <ellipse cx="27" cy="66" rx="16" ry="4" fill="#E4DAC6" />
      <ellipse cx="27" cy="66.5" rx="10.5" ry="2.4" fill="#B7A88E" opacity="0.6" />
      <path d="M5 67 C9 72 45 72 49 67" fill="none" stroke="#B5A78E" strokeWidth="1" />
      {/* İnce belli bardak */}
      <path
        d="M15 22 C15 30 19.5 33 21 39 C18.5 45 16 51 18.5 58 C20.5 62.5 33.5 62.5 35.5 58 C38 51 35.5 45 33 39 C34.5 33 39 30 39 22 Z"
        fill={`url(#${uid}-tea)`}
        stroke="#ffffff"
        strokeOpacity="0.55"
        strokeWidth="1.1"
      />
      <path
        d="M15 22 C15 30 19.5 33 21 39 C18.5 45 16 51 18.5 58 C20.5 62.5 33.5 62.5 35.5 58 C38 51 35.5 45 33 39 C34.5 33 39 30 39 22 Z"
        fill={`url(#${uid}-glass)`}
      />
      <ellipse cx="27" cy="22" rx="12" ry="3.2" fill="#E07B30" stroke="#FFF3DE" strokeOpacity="0.6" strokeWidth="1" />
      <ellipse cx="27" cy="22.4" rx="8.5" ry="1.9" fill="#9E3D16" opacity="0.65" />
      <path d="M18.5 24 C18.5 30 22 34 23 39" fill="none" stroke="#ffffff" strokeOpacity="0.5" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="27" cy="56" r="1.6" fill="#F4B36A" opacity="0.65" />
      <rect x="20" y="61.5" width="14" height="2.2" rx="1.1" fill="#F5EFE3" opacity="0.85" />
    </>
  );
}

function TurntableArt({ evening, uid, rainPlaying }: ArtProps) {
  const ledOn = rainPlaying;
  return (
    <>
      <defs>
        <linearGradient id={`${uid}-wood`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#7A4B2A" />
          <stop offset="50%" stopColor="#5C361E" />
          <stop offset="100%" stopColor="#402413" />
        </linearGradient>
        <linearGradient id={`${uid}-platter`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#3D4148" />
          <stop offset="100%" stopColor="#23262B" />
        </linearGradient>
        <linearGradient id={`${uid}-lid`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#8B5A34" />
          <stop offset="100%" stopColor="#60391F" />
        </linearGradient>
      </defs>
      {/* Ahşap gövde */}
      <rect x="4" y="46" width="100" height="30" rx="6" fill={`url(#${uid}-wood)`} />
      <rect x="4" y="46" width="100" height="4" rx="2" fill="#A06B3E" opacity="0.55" />
      <rect x="10" y="52" width="40" height="16" rx="2.5" fill="#2E1A0D" opacity="0.55" />
      <path d="M14 56 H46 M14 60 H40 M14 64 H44" stroke="#8B5A34" strokeWidth="1" opacity="0.65" strokeLinecap="round" />
      <circle cx="62" cy="61" r="3.4" fill="#D8A75C" />
      <circle cx="62" cy="61" r="1.4" fill="#5C361E" />
      <circle cx="73" cy="61" r="3.4" fill="#D8A75C" />
      <circle cx="73" cy="61" r="1.4" fill="#5C361E" />
      <circle cx="91" cy="57" r="2.8" fill={ledOn ? '#FFC46B' : '#3A3128'} stroke="#D8A75C" strokeWidth="0.8" />
      {ledOn ? <circle cx="91" cy="57" r="6" fill="#FFB45E" opacity="0.3" /> : null}
      <rect x="9" y="76" width="12" height="4" rx="1.5" fill="#2B180C" />
      <rect x="87" y="76" width="12" height="4" rx="1.5" fill="#2B180C" />
      {/* Plak tabla */}
      <ellipse cx="44" cy="45" rx="34" ry="11" fill={`url(#${uid}-platter)`} />
      <ellipse cx="44" cy="43.5" rx="34" ry="11" fill="#33373D" />
      <ellipse cx="44" cy="43" rx="29" ry="9" fill="#18191C" />
      <ellipse cx="44" cy="43" rx="24" ry="7.4" fill="none" stroke="#34363C" strokeWidth="0.8" />
      <ellipse cx="44" cy="43" rx="19" ry="5.8" fill="none" stroke="#2E3035" strokeWidth="0.8" />
      {/* Dönen plak etiketi */}
      <g
        className={`vinyl-disc ${rainPlaying ? '' : 'is-paused'}`}
        style={{ transformBox: 'view-box', transformOrigin: '44px 43px' }}
      >
        <ellipse cx="44" cy="43" rx="9.5" ry="3" fill="#C69246" />
        <ellipse cx="44" cy="43" rx="9.5" ry="3" fill="none" stroke="#8B5A34" strokeWidth="0.6" />
        <ellipse cx="44" cy="43" rx="3" ry="1" fill="#2B2118" />
        <line x1="44" y1="40" x2="44" y2="41.4" stroke="#7A4B2A" strokeWidth="1.3" />
        <circle cx="48.5" cy="42.4" r="0.8" fill="#F4E3C2" opacity="0.8" />
      </g>
      {/* Tonearm */}
      <g
        style={{
          transformBox: 'view-box',
          transformOrigin: '90px 27px',
          transform: rainPlaying ? 'rotate(20deg)' : 'rotate(0deg)',
          transition: 'transform 520ms cubic-bezier(0.3, 0.8, 0.3, 1)',
        }}
      >
        <line x1="90" y1="27" x2="68" y2="38" stroke="#D8A75C" strokeWidth="2.6" strokeLinecap="round" />
        <rect x="62" y="36" width="9" height="5.5" rx="1.6" fill="#E6BE7C" transform="rotate(24 66 38)" />
        <line x1="64" y1="41" x2="62" y2="44" stroke="#F4E3C2" strokeWidth="1.1" strokeLinecap="round" />
      </g>
      <circle cx="90" cy="27" r="5.4" fill="#D8A75C" />
      <circle cx="90" cy="27" r="2.4" fill="#5C361E" />
      <circle cx="90" cy="27" r="5.4" fill="none" stroke="#7A4B2A" strokeWidth="0.8" />
      {/* Kaldırılmış kapak */}
      <path d="M12 40 C26 32 62 32 78 40 L78 34 C62 26 26 26 12 34 Z" fill={`url(#${uid}-lid)`} opacity="0.92" />
      <path d="M12 34 C26 26 62 26 78 34" fill="none" stroke="#B98455" strokeWidth="1" opacity="0.6" />
      {evening ? <ellipse cx="44" cy="40" rx="40" ry="20" fill="#FFB45E" opacity="0.06" /> : null}
    </>
  );
}

function CandleArt({ evening, uid, lit }: ArtProps) {
  return (
    <>
      <defs>
        <linearGradient id={`${uid}-wax`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#D9C7A2" />
          <stop offset="35%" stopColor="#F7EBD0" />
          <stop offset="100%" stopColor="#C7B28A" />
        </linearGradient>
        <linearGradient id={`${uid}-brass`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F0CC8A" />
          <stop offset="55%" stopColor="#C69246" />
          <stop offset="100%" stopColor="#8A5E26" />
        </linearGradient>
        <radialGradient id={`${uid}-halo`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFC46B" stopOpacity="0.62" />
          <stop offset="45%" stopColor="#FF9E45" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#FF9E45" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${uid}-flame`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFF3C4" />
          <stop offset="55%" stopColor="#FFC24F" />
          <stop offset="100%" stopColor="#F07A1E" />
        </linearGradient>
      </defs>
      {/* Sıcak hale */}
      <g
        className={lit ? 'candle-halo' : undefined}
        style={{ transformBox: 'view-box', transformOrigin: '29px 28px', opacity: lit ? 1 : 0, transition: 'opacity 600ms ease' }}
      >
        <circle cx="29" cy="28" r="27" fill={`url(#${uid}-halo)`} />
      </g>
      {/* Alev */}
      <g
        className={lit ? 'candle-flame' : undefined}
        style={{ transformBox: 'view-box', transformOrigin: '29px 38px', opacity: lit ? 1 : 0, transition: 'opacity 350ms ease' }}
      >
        <path d="M29 15 C35.5 22.5 34.5 31.5 29 37.5 C23.5 31.5 22.5 22.5 29 15 Z" fill={`url(#${uid}-flame)`} />
        <path d="M29 23 C31.8 26.8 31.4 31.2 29 34.2 C26.6 31.2 26.2 26.8 29 23 Z" fill="#FFF9E3" opacity="0.92" />
      </g>
      {/* Fitil */}
      <path d="M29 43 C29 40.5 28.3 39.5 29 37.6" fill="none" stroke="#3B2A1C" strokeWidth="1.3" strokeLinecap="round" />
      {lit && evening ? <circle cx="29" cy="29" r="17" fill="#FFB45E" opacity="0.12" /> : null}
      {/* Mum gövdesi */}
      <path d="M19 44 C19 41 22 40 29 40 C36 40 39 41 39 44 L39 82 C39 85 19 85 19 82 Z" fill={`url(#${uid}-wax)`} />
      <path d="M19 45 C21.5 47 23 47.5 24.5 45 C25.5 50 24 53 24 55" fill="none" stroke="#E2D2AF" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M19 44 C22 41.5 36 41.5 39 44" fill="none" stroke="#FFF8E8" strokeWidth="1" opacity="0.8" />
      <path d="M34 46 L34.6 58" stroke="#FFF8E8" strokeWidth="1.8" strokeLinecap="round" opacity="0.6" />
      {/* Pirinç tabak */}
      <ellipse cx="29" cy="85.5" rx="23" ry="5.6" fill={`url(#${uid}-brass)`} />
      <ellipse cx="29" cy="84.6" rx="15" ry="3.4" fill="#8A5E26" opacity="0.55" />
      <path d="M6 85.5 C10 90.5 48 90.5 52 85.5" fill="none" stroke="#8A5E26" strokeWidth="1.2" />
      <ellipse cx="29" cy="84" rx="8.5" ry="2" fill="#5C3D1A" opacity="0.45" />
    </>
  );
}

function TulipPotArt({ evening, uid }: ArtProps) {
  return (
    <>
      <defs>
        <linearGradient id={`${uid}-pot`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#A94F32" />
          <stop offset="40%" stopColor="#D07A54" />
          <stop offset="100%" stopColor="#9A452B" />
        </linearGradient>
        <linearGradient id={`${uid}-petal`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F499B4" />
          <stop offset="100%" stopColor="#D45C84" />
        </linearGradient>
        <linearGradient id={`${uid}-petal-dark`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#E3789D" />
          <stop offset="100%" stopColor="#B13F68" />
        </linearGradient>
      </defs>
      {/* Saksı */}
      <path d="M17 76 H49 L45 95 C41 98.5 25 98.5 21 95 Z" fill={`url(#${uid}-pot)`} />
      <rect x="14" y="71.5" width="38" height="7" rx="3" fill="#D9835D" />
      <rect x="14" y="71.5" width="38" height="2.4" rx="1.2" fill="#F0A47F" opacity="0.7" />
      <ellipse cx="33" cy="72.5" rx="15" ry="2.4" fill="#4A3222" />
      <path d="M22 82 H44 L42 93 H24 Z" fill="#7C3520" opacity="0.22" />
      {/* Yapraklar */}
      <path d="M31 72 C25 64 19 62 15 63 C18 69 23 73 31 73 Z" fill="#4F7F4B" />
      <path d="M35 72 C41 63 48 62 52 64 C49 70 43 73 35 73 Z" fill="#5E9256" />
      <path d="M33 72 C30 62 27 56 24 52 C29 54 33 61 34 72 Z" fill="#3F6B3E" />
      {/* Saplar */}
      <g fill="none" stroke="#4F7F4B" strokeWidth="2.1" strokeLinecap="round">
        <path d="M29 72 C26 58 22 48 19 40" />
        <path d="M33 72 C33 54 33 38 33 27" />
        <path d="M37 72 C40 58 45 49 47 41" />
      </g>
      {/* Laleler */}
      <g className="tulip-sway">
        <g>
          <path d="M12 38 C11 30 15 26 19 30 C23 26 27 30 26 38 C24 45 14 45 12 38 Z" fill={`url(#${uid}-petal)`} />
          <path d="M16 39 C16 33 19 31 19 31 C19 31 22 33 22 39 C21 43 17 43 16 39 Z" fill={`url(#${uid}-petal-dark)`} opacity="0.75" />
        </g>
        <g>
          <path d="M26 25 C25 17 29 13 33 17 C37 13 41 17 40 25 C38 32 28 32 26 25 Z" fill={`url(#${uid}-petal)`} />
          <path d="M30 26 C30 20 33 18 33 18 C33 18 36 20 36 26 C35 30 31 30 30 26 Z" fill={`url(#${uid}-petal-dark)`} opacity="0.75" />
        </g>
        <g>
          <path d="M40 39 C39 31 43 27 47 31 C51 27 55 31 54 39 C52 46 42 46 40 39 Z" fill={`url(#${uid}-petal)`} />
          <path d="M44 40 C44 34 47 32 47 32 C47 32 50 34 50 40 C49 44 45 44 44 40 Z" fill={`url(#${uid}-petal-dark)`} opacity="0.75" />
        </g>
      </g>
      {evening ? <ellipse cx="33" cy="64" rx="26" ry="20" fill="#FFB45E" opacity="0.05" /> : null}
    </>
  );
}

function TerrariumArt({ evening, uid }: ArtProps) {
  return (
    <>
      <defs>
        <linearGradient id={`${uid}-dome`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.3" />
          <stop offset="45%" stopColor="#BFE0DA" stopOpacity="0.1" />
          <stop offset="100%" stopColor="#8FBFB6" stopOpacity="0.22" />
        </linearGradient>
        <linearGradient id={`${uid}-base`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#7C5030" />
          <stop offset="100%" stopColor="#57351E" />
        </linearGradient>
        <linearGradient id={`${uid}-moss`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#6E9E62" />
          <stop offset="100%" stopColor="#3F6B45" />
        </linearGradient>
      </defs>
      {/* İç bitkiler */}
      <path d="M13 86 C18 74 26 70 37 74 C48 68 56 74 61 86 Z" fill={`url(#${uid}-moss)`} />
      <path d="M22 84 C18 78 16 74 14 72 C18 74 22 78 24 84 Z" fill="#82B072" />
      <path d="M52 84 C56 77 58 74 61 72 C58 76 55 80 53 85 Z" fill="#82B072" />
      {/* Sukulent 1 */}
      <g>
        <ellipse cx="28" cy="74" rx="3" ry="8" fill="#7FB08A" transform="rotate(-18 28 78)" />
        <ellipse cx="28" cy="74" rx="3" ry="8" fill="#5C9270" transform="rotate(18 28 78)" />
        <ellipse cx="28" cy="76" rx="2.6" ry="7" fill="#8FC09A" />
        <ellipse cx="28" cy="74" rx="2.6" ry="7" fill="#6BA37C" transform="rotate(48 28 80)" />
        <ellipse cx="28" cy="74" rx="2.6" ry="7" fill="#6BA37C" transform="rotate(-48 28 80)" />
      </g>
      {/* Sukulent 2 */}
      <g>
        <ellipse cx="47" cy="77" rx="2.4" ry="6" fill="#6BA37C" transform="rotate(-22 47 81)" />
        <ellipse cx="47" cy="77" rx="2.4" ry="6" fill="#82B072" transform="rotate(22 47 81)" />
        <ellipse cx="47" cy="79" rx="2.2" ry="5.5" fill="#9ACCA0" />
      </g>
      {/* Küçük taşlar */}
      <ellipse cx="36" cy="85" rx="3" ry="1.6" fill="#C9BFAE" />
      <ellipse cx="41" cy="86.5" rx="2.2" ry="1.2" fill="#A99C88" />
      {/* Cam fanus */}
      <path
        d="M10 86 C10 50 22 24 37 24 C52 24 64 50 64 86 Z"
        fill={`url(#${uid}-dome)`}
        stroke="#C8E4DE"
        strokeOpacity="0.72"
        strokeWidth="1.6"
      />
      <path d="M19 62 C20 46 26 34 35 29" fill="none" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="2" strokeLinecap="round" />
      <path d="M56 72 C55 62 53 54 50 47" fill="none" stroke="#ffffff" strokeOpacity="0.25" strokeWidth="1.4" strokeLinecap="round" />
      {/* Tepe topuzu */}
      <circle cx="37" cy="24" r="4.2" fill="#D8A75C" />
      <circle cx="37" cy="24" r="4.2" fill="none" stroke="#8A5E26" strokeWidth="0.8" />
      <rect x="34" y="27" width="6" height="3" rx="1.2" fill="#B5833C" />
      {/* Ahşap kaide */}
      <path d="M9 86 H65 C65 92.5 60 96 55 96 H19 C14 96 9 92.5 9 86 Z" fill={`url(#${uid}-base)`} />
      <rect x="7" y="84.5" width="60" height="4" rx="2" fill="#8B5D38" />
      <path d="M7 85.6 H67" stroke="#B98A5E" strokeWidth="0.9" opacity="0.65" />
      {evening ? <ellipse cx="37" cy="62" rx="30" ry="34" fill="#FFB45E" opacity="0.045" /> : null}
    </>
  );
}

function HourglassArt({ evening, uid }: ArtProps) {
  return (
    <>
      <defs>
        <linearGradient id={`${uid}-brass`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#9A6C2E" />
          <stop offset="40%" stopColor="#F0CC8A" />
          <stop offset="100%" stopColor="#A8762F" />
        </linearGradient>
        <linearGradient id={`${uid}-sand`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F4CE85" />
          <stop offset="100%" stopColor="#C9923F" />
        </linearGradient>
      </defs>
      {/* Pirinç direkler */}
      <rect x="9.5" y="12" width="2.4" height="68" rx="1.2" fill={`url(#${uid}-brass)`} />
      <rect x="38.1" y="12" width="2.4" height="68" rx="1.2" fill={`url(#${uid}-brass)`} />
      {/* Üst cam hazne */}
      <path
        d="M14 13 C14 27 22.5 33 23 45 L27 45 C27.5 33 36 27 36 13 Z"
        fill="#ffffff"
        fillOpacity="0.14"
        stroke="#E4D6B8"
        strokeOpacity="0.85"
        strokeWidth="1.1"
      />
      {/* Üst kum */}
      <path d="M17.5 27 C20 30 23 32 24 35 L26 35 C27 32 30 30 32.5 27 Z" fill={`url(#${uid}-sand)`} opacity="0.92" />
      <path d="M21 36 C23 38 24 40 24 43 L26 43 C26 40 27 38 29 36 Z" fill="#E9BB6B" opacity="0.8" />
      {/* Alt cam hazne */}
      <path
        d="M14 79 C14 65 22.5 59 23 47 L27 47 C27.5 59 36 65 36 79 Z"
        fill="#ffffff"
        fillOpacity="0.14"
        stroke="#E4D6B8"
        strokeOpacity="0.85"
        strokeWidth="1.1"
      />
      {/* Alt kum tepesi */}
      <path d="M17 79 C20 72 24.5 70 25.6 64 L25.6 56 H26.4 L26.4 64 C27.5 70 32 72 35 79 Z" fill={`url(#${uid}-sand)`} opacity="0.94" />
      {/* Akan kum */}
      <rect x="24.4" y="43" width="1.2" height="22" rx="0.6" fill="#F4CE85" />
      {/* Cam parlaması */}
      <path d="M18 17 C18.5 24 21 29 22.2 33" fill="none" stroke="#ffffff" strokeOpacity="0.5" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M18 75 C18.5 68 20.5 64 22 60" fill="none" stroke="#ffffff" strokeOpacity="0.35" strokeWidth="1.2" strokeLinecap="round" />
      {/* Pirinç kapaklar */}
      <rect x="7" y="6" width="36" height="7" rx="2.6" fill={`url(#${uid}-brass)`} />
      <rect x="7" y="79" width="36" height="7" rx="2.6" fill={`url(#${uid}-brass)`} />
      <rect x="7" y="6" width="36" height="2" rx="1" fill="#FFF2D2" opacity="0.55" />
      <rect x="7" y="79" width="36" height="2" rx="1" fill="#FFF2D2" opacity="0.55" />
      <circle cx="9" cy="88" r="2.6" fill="#B5833C" />
      <circle cx="41" cy="88" r="2.6" fill="#B5833C" />
      {evening ? <ellipse cx="25" cy="46" rx="20" ry="30" fill="#FFB45E" opacity="0.05" /> : null}
    </>
  );
}

function HangingLanternArt({ evening, uid, lit }: ArtProps) {
  const glow = lit && evening;
  return (
    <>
      <defs>
        <radialGradient id={`${uid}-halo`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFC46B" stopOpacity="0.55" />
          <stop offset="55%" stopColor="#FF9E45" stopOpacity="0.2" />
          <stop offset="100%" stopColor="#FF9E45" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${uid}-iron`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#20242B" />
          <stop offset="45%" stopColor="#454C58" />
          <stop offset="100%" stopColor="#1C2026" />
        </linearGradient>
        <radialGradient id={`${uid}-glass`} cx="50%" cy="52%" r="60%">
          <stop offset="0%" stopColor={glow ? '#FFF0C8' : '#D7E1E8'} stopOpacity={glow ? 0.95 : 0.22} />
          <stop offset="55%" stopColor={glow ? '#FFB95C' : '#9FB1BF'} stopOpacity={glow ? 0.72 : 0.16} />
          <stop offset="100%" stopColor={glow ? '#D9822B' : '#6F8191'} stopOpacity={glow ? 0.5 : 0.12} />
        </radialGradient>
      </defs>
      {/* Işık halesi */}
      <circle
        cx="29"
        cy="52"
        r="34"
        fill={`url(#${uid}-halo)`}
        style={{ opacity: glow ? 1 : 0, transition: 'opacity 600ms ease' }}
      />
      <g style={{ opacity: glow ? 1 : 0, transition: 'opacity 600ms ease' }}>
        <path d="M29 78 L4 104 H54 Z" fill="#FFB45E" opacity="0.07" />
      </g>
      {/* Zincir ve kanca */}
      <line x1="29" y1="1" x2="29" y2="14" stroke="#3B424D" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="29" cy="4" r="3.4" fill="none" stroke="#D8A75C" strokeWidth="1.6" />
      {/* Çatı */}
      <path d="M13 28 L29 12 L45 28 Z" fill={`url(#${uid}-iron)`} />
      <path d="M13 28 L29 12 L45 28" fill="none" stroke="#10141A" strokeWidth="1.2" />
      <rect x="11" y="27" width="36" height="4.5" rx="2" fill="#2C323C" />
      <rect x="11" y="27" width="36" height="1.4" rx="0.7" fill="#7C8798" opacity="0.55" />
      <circle cx="29" cy="12" r="2.6" fill="#D8A75C" />
      {/* Cam gövde */}
      <rect x="15" y="31.5" width="28" height="46" rx="2" fill={`url(#${uid}-glass)`} />
      {/* İç alev */}
      <g style={{ opacity: glow ? 1 : 0, transition: 'opacity 500ms ease' }}>
        <ellipse cx="29" cy="55" rx="6.5" ry="10" fill="#FFE29A" opacity="0.9" />
        <ellipse cx="29" cy="56" rx="3" ry="5.5" fill="#FFF9E6" />
      </g>
      {!glow ? (
        <g opacity="0.6">
          <rect x="24" y="58" width="10" height="12" rx="2" fill="#E9DFC9" opacity="0.55" />
          <line x1="29" y1="58" x2="29" y2="55" stroke="#3B2A1C" strokeWidth="1.2" strokeLinecap="round" />
        </g>
      ) : null}
      {/* Ferforje çerçeve */}
      <rect x="15" y="31.5" width="28" height="46" rx="2" fill="none" stroke="#2B313B" strokeWidth="3" />
      <line x1="22.5" y1="32" x2="22.5" y2="77" stroke="#2B313B" strokeWidth="1.8" />
      <line x1="35.5" y1="32" x2="35.5" y2="77" stroke="#2B313B" strokeWidth="1.8" />
      <line x1="16" y1="38" x2="42" y2="38" stroke="#2B313B" strokeWidth="1.4" opacity="0.8" />
      {/* Taban */}
      <rect x="12" y="76.5" width="34" height="8" rx="2.4" fill={`url(#${uid}-iron)`} />
      <rect x="12" y="76.5" width="34" height="1.6" rx="0.8" fill="#D8A75C" opacity="0.7" />
      <path d="M20 84.5 L29 91 L38 84.5 Z" fill="#2B313B" />
      <circle cx="29" cy="91.5" r="2.2" fill="#D8A75C" />
    </>
  );
}

function FloorLanternArt({ evening, uid, lit }: ArtProps) {
  const glow = lit && evening;
  return (
    <>
      <defs>
        <radialGradient id={`${uid}-halo`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFC46B" stopOpacity="0.55" />
          <stop offset="55%" stopColor="#FF9E45" stopOpacity="0.2" />
          <stop offset="100%" stopColor="#FF9E45" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${uid}-iron`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#20242B" />
          <stop offset="45%" stopColor="#454C58" />
          <stop offset="100%" stopColor="#1C2026" />
        </linearGradient>
        <radialGradient id={`${uid}-glass`} cx="50%" cy="52%" r="60%">
          <stop offset="0%" stopColor={glow ? '#FFF0C8' : '#D7E1E8'} stopOpacity={glow ? 0.95 : 0.22} />
          <stop offset="55%" stopColor={glow ? '#FFB95C' : '#9FB1BF'} stopOpacity={glow ? 0.72 : 0.16} />
          <stop offset="100%" stopColor={glow ? '#D9822B' : '#6F8191'} stopOpacity={glow ? 0.5 : 0.12} />
        </radialGradient>
        <linearGradient id={`${uid}-wood`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#5C361E" />
          <stop offset="50%" stopColor="#8B5A34" />
          <stop offset="100%" stopColor="#4A2C18" />
        </linearGradient>
      </defs>
      <circle
        cx="29"
        cy="54"
        r="36"
        fill={`url(#${uid}-halo)`}
        style={{ opacity: glow ? 1 : 0, transition: 'opacity 600ms ease' }}
      />
      <g style={{ opacity: glow ? 1 : 0, transition: 'opacity 600ms ease' }}>
        <ellipse cx="29" cy="94" rx="26" ry="9" fill="#FFB45E" opacity="0.1" />
      </g>
      {/* Taşıma halkası */}
      <path d="M22 19 C22 8 36 8 36 19" fill="none" stroke="#C69246" strokeWidth="2.2" strokeLinecap="round" />
      {/* Çatı */}
      <path d="M14 30 L29 16 L44 30 Z" fill={`url(#${uid}-iron)`} />
      <rect x="12" y="29" width="34" height="4.5" rx="2" fill="#2C323C" />
      <rect x="12" y="29" width="34" height="1.4" rx="0.7" fill="#7C8798" opacity="0.55" />
      <circle cx="29" cy="16" r="2.4" fill="#D8A75C" />
      {/* Cam gövde */}
      <rect x="16" y="33.5" width="26" height="46" rx="2" fill={`url(#${uid}-glass)`} />
      <g style={{ opacity: glow ? 1 : 0, transition: 'opacity 500ms ease' }}>
        <ellipse cx="29" cy="57" rx="6.5" ry="10" fill="#FFE29A" opacity="0.9" />
        <ellipse cx="29" cy="58" rx="3" ry="5.5" fill="#FFF9E6" />
      </g>
      {!glow ? (
        <g opacity="0.6">
          <rect x="24.5" y="60" width="9" height="11" rx="2" fill="#E9DFC9" opacity="0.55" />
          <line x1="29" y1="60" x2="29" y2="57" stroke="#3B2A1C" strokeWidth="1.2" strokeLinecap="round" />
        </g>
      ) : null}
      {/* Çerçeve */}
      <rect x="16" y="33.5" width="26" height="46" rx="2" fill="none" stroke="#2B313B" strokeWidth="3" />
      <line x1="29" y1="34" x2="29" y2="79" stroke="#2B313B" strokeWidth="1.5" opacity="0.85" />
      <line x1="17" y1="42" x2="41" y2="42" stroke="#2B313B" strokeWidth="1.3" opacity="0.8" />
      <line x1="17" y1="71" x2="41" y2="71" stroke="#2B313B" strokeWidth="1.3" opacity="0.8" />
      {/* Ahşap kaide */}
      <rect x="12" y="79" width="34" height="5" rx="1.8" fill="#2B313B" />
      <path d="M13 84 H45 L48 96 H10 Z" fill={`url(#${uid}-wood)`} />
      <rect x="13" y="84" width="32" height="1.6" fill="#C08A52" opacity="0.55" />
      <rect x="9" y="96" width="40" height="5" rx="2" fill="#3A2312" />
      <rect x="12" y="101" width="8" height="4" rx="1.4" fill="#24160B" />
      <rect x="38" y="101" width="8" height="4" rx="1.4" fill="#24160B" />
    </>
  );
}

function TypewriterArt({ evening, uid }: ArtProps) {
  return (
    <>
      <defs>
        <linearGradient id={`${uid}-body`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#8FAD96" />
          <stop offset="55%" stopColor="#6B8A73" />
          <stop offset="100%" stopColor="#4E6A58" />
        </linearGradient>
        <linearGradient id={`${uid}-top`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#A3C0A8" />
          <stop offset="100%" stopColor="#79987F" />
        </linearGradient>
        <linearGradient id={`${uid}-paper`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFDF6" />
          <stop offset="100%" stopColor="#EFE7D6" />
        </linearGradient>
      </defs>
      {/* Kâğıt */}
      <g transform="rotate(-2 66 20)">
        <rect x="45" y="2" width="42" height="36" rx="1.6" fill={`url(#${uid}-paper)`} stroke="#D6C9B2" strokeWidth="0.8" />
        <path d="M51 10 H80 M51 15 H76 M51 20 H81 M51 25 H70 M51 30 H77" stroke="#B9AB94" strokeWidth="1" strokeLinecap="round" />
      </g>
      {/* Silindir */}
      <rect x="42" y="22" width="46" height="9" rx="4.5" fill="#3A4049" />
      <rect x="42" y="23" width="46" height="2.2" rx="1.1" fill="#7D8794" opacity="0.55" />
      <circle cx="42" cy="26.5" r="4.6" fill="#2B3038" />
      <circle cx="88" cy="26.5" r="4.6" fill="#2B3038" />
      <circle cx="42" cy="26.5" r="1.8" fill="#D8A75C" />
      <circle cx="88" cy="26.5" r="1.8" fill="#D8A75C" />
      {/* Şerit makaraları */}
      <circle cx="27" cy="43" r="5.2" fill="#2B3038" />
      <circle cx="27" cy="43" r="1.9" fill="#D8A75C" />
      <circle cx="81" cy="43" r="5.2" fill="#2B3038" />
      <circle cx="81" cy="43" r="1.9" fill="#D8A75C" />
      {/* Üst gövde */}
      <path d="M22 47 L30 34 H78 L86 47 Z" fill={`url(#${uid}-top)`} />
      <path d="M39 40 H69 L75 47 H33 Z" fill="#33473B" opacity="0.75" />
      <path d="M46 39 L42 29 M52 39 L50 29 M58 39 L58 29 M64 39 L66 29" stroke="#D8D2C2" strokeWidth="1.1" strokeLinecap="round" opacity="0.8" />
      {/* Ana gövde */}
      <path d="M8 47 H100 C102.5 47 104 49 104 51.5 V72 C104 75 102 77 99 77 H9 C6 77 4 75 4 72 V51.5 C4 49 5.5 47 8 47 Z" fill={`url(#${uid}-body)`} />
      <path d="M4 52 H104" stroke="#C7DCCB" strokeWidth="1.1" opacity="0.5" />
      <rect x="4" y="73" width="100" height="4" rx="2" fill="#3B5344" opacity="0.75" />
      {/* Tuşlar */}
      {[0, 1, 2].map((row) => (
        <g key={row}>
          {Array.from({ length: row === 0 ? 9 : row === 1 ? 8 : 7 }, (_, col) => {
            const count = row === 0 ? 9 : row === 1 ? 8 : 7;
            const startX = 52 - ((count - 1) * 9.4) / 2 + (row === 2 ? 0 : 0);
            const cx = startX + col * 9.4;
            const cy = 55.5 + row * 5.4;
            return (
              <g key={col}>
                <circle cx={cx} cy={cy + 1.4} r="3.5" fill="#2E4136" opacity="0.65" />
                <circle cx={cx} cy={cy} r="3.4" fill="#F4EFE1" stroke="#3F5648" strokeWidth="0.8" />
              </g>
            );
          })}
        </g>
      ))}
      <rect x="34" y="69" width="36" height="3.6" rx="1.8" fill="#EFE6D4" />
      <path d="M10 58 H17 M10 63 H17 M89 58 H96 M89 63 H96" stroke="#D8E4D8" strokeWidth="1" opacity="0.45" strokeLinecap="round" />
      {evening ? <path d="M6 48 H102" stroke="#FFD799" strokeWidth="1.4" opacity="0.35" /> : null}
    </>
  );
}

function DaisyVaseArt({ evening, uid }: ArtProps) {
  const daisy = (cx: number, cy: number, r: number, petals: number, rotate: number) => {
    const items = [];
    for (let i = 0; i < petals; i += 1) {
      const angle = rotate + (360 / petals) * i;
      items.push(
        <ellipse
          key={i}
          cx={cx}
          cy={cy - r * 0.62}
          rx={r * 0.26}
          ry={r * 0.52}
          fill="#FCF8EE"
          stroke="#E3D8C4"
          strokeWidth="0.5"
          transform={`rotate(${angle} ${cx} ${cy})`}
        />,
      );
    }
    return (
      <g key={`${cx}-${cy}`}>
        {items}
        <circle cx={cx} cy={cy} r={r * 0.3} fill="#E7B84A" />
        <circle cx={cx - r * 0.08} cy={cy - r * 0.08} r={r * 0.12} fill="#F7DA8E" opacity="0.8" />
      </g>
    );
  };
  return (
    <>
      <defs>
        <linearGradient id={`${uid}-vase`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.36" />
          <stop offset="42%" stopColor="#CFE6EE" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#9FC6D4" stopOpacity="0.28" />
        </linearGradient>
        <linearGradient id={`${uid}-water`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#BFE0EA" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#8FC1D2" stopOpacity="0.42" />
        </linearGradient>
      </defs>
      {/* Saplar ve yapraklar */}
      <g fill="none" stroke="#5B8A55" strokeWidth="1.9" strokeLinecap="round">
        <path d="M30 82 C24 64 15 46 15 30" />
        <path d="M32 82 C28 60 26 38 28 18" />
        <path d="M34 82 C36 60 40 36 41 14" />
        <path d="M36 82 C44 64 52 48 54 31" />
        <path d="M33 82 C32 68 35 52 38 40" />
      </g>
      <path d="M27 66 C21 62 17 62 14 64 C18 68 22 69 27 68 Z" fill="#6B9C62" />
      <path d="M38 68 C44 63 48 62 51 64 C48 69 43 70 38 70 Z" fill="#5B8A55" />
      <path d="M29 52 C24 48 21 47 18 49 C21 53 25 54 29 54 Z" fill="#7BAE70" />
      {/* Papatyalar */}
      {daisy(15, 29, 9.5, 10, 8)}
      {daisy(28, 17, 11, 12, 0)}
      {daisy(41, 13, 10, 11, 14)}
      {daisy(54, 30, 9.5, 10, 4)}
      {daisy(38, 39, 8.5, 9, 10)}
      {/* Cam vazo */}
      <path
        d="M25 54 H43 C47 64 51 74 47 90 C45 99 23 99 21 90 C17 74 21 64 25 54 Z"
        fill={`url(#${uid}-vase)`}
        stroke="#DCEEF3"
        strokeOpacity="0.68"
        strokeWidth="1.5"
      />
      <path d="M23 80 C28 83 40 83 45 80 L44 89 C41 96 27 96 24 89 Z" fill={`url(#${uid}-water)`} />
      <ellipse cx="34" cy="54.5" rx="9" ry="2.6" fill="#E1F0F4" fillOpacity="0.4" stroke="#E6F4F7" strokeOpacity="0.7" strokeWidth="1" />
      <path d="M26 60 C24 68 22 76 24 84" fill="none" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="2" strokeLinecap="round" />
      <path d="M46 68 C48 76 48 84 46 88" fill="none" stroke="#ffffff" strokeOpacity="0.25" strokeWidth="1.4" strokeLinecap="round" />
      {evening ? <ellipse cx="34" cy="52" rx="30" ry="34" fill="#FFB45E" opacity="0.05" /> : null}
    </>
  );
}

function renderDecorArt(type: DecorType, props: ArtProps) {
  switch (type) {
    case 'cat-stack':
      return <CatStackArt {...props} />;
    case 'turkish-tea':
      return <TurkishTeaArt {...props} />;
    case 'turntable':
      return <TurntableArt {...props} />;
    case 'candle':
      return <CandleArt {...props} />;
    case 'tulip-pot':
      return <TulipPotArt {...props} />;
    case 'terrarium':
      return <TerrariumArt {...props} />;
    case 'hourglass':
      return <HourglassArt {...props} />;
    case 'lantern-hanging':
      return <HangingLanternArt {...props} />;
    case 'lantern-floor':
      return <FloorLanternArt {...props} />;
    case 'typewriter':
      return <TypewriterArt {...props} />;
    case 'daisy-vase':
      return <DaisyVaseArt {...props} />;
  }
}

export interface DecorItemViewProps {
  type: DecorType;
  evening: boolean;
  lit?: boolean;
  rainPlaying?: boolean;
  onToggleRain?: () => void;
  onToggleLit?: () => void;
  interactive?: boolean;
  className?: string;
}

export function DecorItemView({
  type,
  evening,
  lit,
  rainPlaying = false,
  onToggleRain,
  onToggleLit,
  interactive = true,
  className = '',
}: DecorItemViewProps) {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9]/g, '');
  const meta = getDecorMeta(type);
  const [wiggling, setWiggling] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    },
    [],
  );

  const candleLit = lit !== undefined ? lit : evening;
  const lanternLit = lit !== undefined ? lit : true;
  const artLit = type === 'candle' ? candleLit : type === 'lantern-hanging' || type === 'lantern-floor' ? lanternLit : evening;
  const actionable = type === 'cat-stack' || type === 'turntable' || type === 'candle';

  const handleClick = () => {
    if (type === 'cat-stack') {
      setWiggling(false);
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      // Sınıfı yeniden başlatmak için bir sonraki karede ekle.
      requestAnimationFrame(() => {
        setWiggling(true);
        timerRef.current = setTimeout(() => setWiggling(false), 680);
      });
    } else if (type === 'turntable') {
      onToggleRain?.();
    } else if (type === 'candle') {
      onToggleLit?.();
    }
  };

  const label =
    type === 'turntable'
      ? rainPlaying
        ? 'Plağı durdur ve yağmur sesini kapat'
        : 'Plağı çevir ve yağmur sesini aç'
      : type === 'candle'
        ? candleLit
          ? 'Mumu söndür'
          : 'Mumu yak'
        : type === 'cat-stack'
          ? 'Kediye dokun, kuyruğunu sallasın'
          : meta.name;

  const svg = (
    <svg
      viewBox={`0 0 ${meta.widthPx} ${meta.heightPx}`}
      className="block h-full w-full overflow-visible"
      aria-hidden="true"
      focusable="false"
    >
      {renderDecorArt(type, { evening, uid, lit: artLit, rainPlaying })}
    </svg>
  );

  if (interactive && actionable) {
    return (
      <button
        type="button"
        onClick={handleClick}
        aria-label={label}
        aria-pressed={type === 'turntable' ? rainPlaying : type === 'candle' ? candleLit : undefined}
        data-decor-type={type}
        className={`relative block shrink-0 cursor-pointer rounded-md transition-transform duration-200 hover:-translate-y-0.5 active:scale-95 ${wiggling ? 'is-wiggling' : ''} ${className}`}
        style={{ width: meta.widthPx, height: meta.heightPx }}
      >
        {svg}
      </button>
    );
  }

  return (
    <div
      data-decor-type={type}
      className={`relative block shrink-0 ${className}`}
      style={{ width: meta.widthPx, height: meta.heightPx }}
      aria-hidden={interactive ? undefined : 'true'}
    >
      {svg}
    </div>
  );
}

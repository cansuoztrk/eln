import type { ReactNode, SVGProps } from "react";

/**
 * Oyunun simgeleri: hepsi burada, elle çizilmiş SVG yolları (harici simge paketi yok).
 * 24×24 ızgara, çizgi kalınlığı 1.8, uçlar yuvarlak.
 */
const PATHS = {
  cursor: <path d="M5 3.5l13 6.2-5.6 1.7L10 17l-5-13.5z" />,
  build: (
    <>
      <path d="M3.5 20.5h17" />
      <path d="M6 20.5V10l6-4.5 6 4.5v10.5" />
      <path d="M10 20.5v-5h4v5" />
      <path d="M9 11.2h.01M15 11.2h.01" />
    </>
  ),
  road: (
    <>
      <path d="M7.5 3.5L4 20.5" />
      <path d="M16.5 3.5l3.5 17" />
      <path d="M12 4v3M12 10.5v3M12 17v3" />
    </>
  ),
  bulldoze: (
    <>
      <path d="M4 7h16" />
      <path d="M9.5 7V4.5h5V7" />
      <path d="M6 7l1 13h10l1-13" />
      <path d="M10 11v5.5M14 11v5.5" />
    </>
  ),
  terrain: (
    <>
      <path d="M2.5 19.5l6.5-11 4 6.5 2.5-3.5 6 8" />
      <path d="M2.5 19.5h19" />
      <path d="M7.6 11l1.4 1.6 1.5-1.4" />
    </>
  ),
  islands: (
    <>
      <path d="M2.5 17c2 0 2-1.3 4-1.3s2 1.3 4 1.3 2-1.3 4-1.3 2 1.3 4 1.3 2-1.3 3-1.3" />
      <path d="M2.5 20.5c2 0 2-1.3 4-1.3s2 1.3 4 1.3 2-1.3 4-1.3 2 1.3 4 1.3 2-1.3 3-1.3" />
      <path d="M6 13.5c1.6-3 4.3-4.4 6-4.4s4.4 1.4 6 4.4" />
      <path d="M12 9.1V4.5M12 4.5c-1.6-.9-3.3-.6-4.4.6M12 4.5c1.6-.9 3.3-.6 4.4.6" />
    </>
  ),
  save: (
    <>
      <path d="M5 3.5h11l3.5 3.5v13.5H5z" />
      <path d="M8 3.5v5h7v-5" />
      <path d="M8 20.5v-6h8v6" />
    </>
  ),
  menu: <path d="M4 6.5h16M4 12h16M4 17.5h16" />,
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.4 9.4a2.7 2.7 0 015.2.9c0 1.8-2.6 2.3-2.6 4" />
      <path d="M12 17.2h.01" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6L6 18" />,
  rotateLeft: (
    <>
      <path d="M4.5 9.5A8 8 0 1112 20" />
      <path d="M4.5 4.5v5h5" />
    </>
  ),
  rotateRight: (
    <>
      <path d="M19.5 9.5A8 8 0 1012 20" />
      <path d="M19.5 4.5v5h-5" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  home: (
    <>
      <path d="M3.5 11L12 4l8.5 7" />
      <path d="M6 9.5v10h12v-10" />
    </>
  ),
  map: (
    <>
      <path d="M3.5 6l5.5-2.5 6 2.5 5.5-2.5v14.5L15 20.5 9 18l-5.5 2.5z" />
      <path d="M9 3.5V18M15 6v14.5" />
    </>
  ),
  overview: (
    <>
      <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
    </>
  ),
  coins: (
    <>
      <ellipse cx="10" cy="7" rx="6" ry="2.8" />
      <path d="M4 7v4.5c0 1.6 2.7 2.8 6 2.8s6-1.2 6-2.8V7" />
      <path d="M8.5 16.6c.5.1 1 .2 1.5.2 3.3 0 6-1.2 6-2.8" />
      <path d="M16 10.6c2.3.4 4 1.4 4 2.6v4.5c0 1.6-2.7 2.8-6 2.8-1.8 0-3.4-.4-4.5-1" />
    </>
  ),
  city: (
    <>
      <path d="M3.5 20.5h17" />
      <path d="M5 20.5V11h5v9.5" />
      <path d="M10 20.5V5h6v15.5" />
      <path d="M16 20.5v-7h3.5v7" />
      <path d="M12.5 8.5h1M12.5 11.5h1M12.5 14.5h1M7 14h1" />
    </>
  ),
  upgrade: (
    <>
      <path d="M12 19.5V6" />
      <path d="M6.5 11.5L12 6l5.5 5.5" />
      <path d="M5 3.5h14" />
    </>
  ),
  trash: (
    <>
      <path d="M4.5 6.5h15M10 6.5V4h4v2.5M6.5 6.5l1 14h9l1-14" />
    </>
  ),
  focus: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 13.5a7.6 7.6 0 000-3l2-1.6-2-3.4-2.4.9a7.7 7.7 0 00-2.6-1.5L14 2.5h-4l-.4 2.4A7.7 7.7 0 007 6.4l-2.4-.9-2 3.4 2 1.6a7.6 7.6 0 000 3l-2 1.6 2 3.4 2.4-.9c.8.7 1.6 1.2 2.6 1.5l.4 2.4h4l.4-2.4c1-.3 1.8-.8 2.6-1.5l2.4.9 2-3.4z" />
    </>
  ),
  play: <path d="M7 4.5v15l12-7.5z" />,
  folder: <path d="M3.5 6.5v12.5h17v-10H11L9 6.5z" />,
  download: (
    <>
      <path d="M12 4v11M7 10.5l5 5 5-5" />
      <path d="M4.5 19.5h15" />
    </>
  ),
  upload: (
    <>
      <path d="M12 15.5v-11M7 9l5-5 5 5" />
      <path d="M4.5 19.5h15" />
    </>
  ),
  dice: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01" />
    </>
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
      <path d="M15.5 8.5V5.5a1.5 1.5 0 00-1.5-1.5H5.5A1.5 1.5 0 004 5.5V14a1.5 1.5 0 001.5 1.5h3" />
    </>
  ),
  exit: (
    <>
      <path d="M14 4.5h5.5v15H14" />
      <path d="M10.5 8l-4 4 4 4M6.5 12H16" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8 10.5V7.5a4 4 0 018 0v3" />
    </>
  ),
  unlock: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8 10.5V7.5a4 4 0 017.6-1.7" />
    </>
  ),
  road2: (
    <>
      <path d="M4 12h16" />
      <path d="M4 7h16M4 17h16" strokeDasharray="2.5 3" />
    </>
  ),
  tree: (
    <>
      <path d="M12 21v-5" />
      <path d="M12 3.5l6 8.5h-3.5l4 4.5H5.5l4-4.5H6z" />
    </>
  ),
  edit: (
    <>
      <path d="M4 20h4l11-11-4-4L4 16z" />
      <path d="M13.5 6.5l4 4" />
    </>
  ),
  grid: (
    <>
      <path d="M4 4h16v16H4z" />
      <path d="M4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16" />
    </>
  ),
  pause: <path d="M8.5 5v14M15.5 5v14" />,
  bolt: <path d="M13.5 3L5.5 13.5h6L10.5 21l8-10.5h-6z" />,
  drop: <path d="M12 3.5c-3.2 4.3-6 7.6-6 10.9a6 6 0 0012 0c0-3.3-2.8-6.6-6-10.9z" />,
  people: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 19.5c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" />
      <circle cx="17" cy="9" r="2.4" />
      <path d="M15.6 14.4c2.6-.4 4.4 1.3 4.9 4.6" />
    </>
  ),
  smile: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M8.3 14c.9 1.4 2.2 2.1 3.7 2.1s2.8-.7 3.7-2.1" />
      <path d="M9.2 9.6h.01M14.8 9.6h.01" />
    </>
  ),
  chart: (
    <>
      <path d="M4 4v16h16" />
      <path d="M8 16v-4M12 16V8.5M16 16v-6" />
    </>
  ),
  layers: (
    <>
      <path d="M12 3.8l8.5 4.6L12 13 3.5 8.4z" />
      <path d="M3.5 12.4L12 17l8.5-4.6" />
      <path d="M3.5 16.2L12 20.8l8.5-4.6" />
    </>
  ),
  pylon: (
    <>
      <path d="M12 3v18" />
      <path d="M8 21l4-18 4 18" />
      <path d="M5.5 7.5h13M7 12h10" />
      <path d="M5.5 7.5v1.5M18.5 7.5v1.5" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  briefcase: (
    <>
      <path d="M4 8h16v11H4z" />
      <path d="M9 8V5.5h6V8" />
      <path d="M4 13h16" />
    </>
  ),
  heart: <path d="M12 19.5s-7-4.3-7-9.3A3.8 3.8 0 0112 8a3.8 3.8 0 017 2.2c0 5-7 9.3-7 9.3z" />,
  shield: <path d="M12 3.5l7 2.8v5.4c0 4.3-3 7.4-7 8.8-4-1.4-7-4.5-7-8.8V6.3z" />,
  flame: <path d="M12 21c3.6 0 6-2.4 6-5.7 0-3.6-2.8-5.6-3.6-9.8-1.9 1.4-3 3.4-3.1 5.3C10.4 9.5 9.6 8.6 9 7.8 7.6 9.6 6 11.9 6 15.3 6 18.6 8.4 21 12 21z" />,
  school: (
    <>
      <path d="M3 9l9-4.5L21 9l-9 4.5z" />
      <path d="M7 11v4.5c1.2 1.3 3 2 5 2s3.8-.7 5-2V11" />
      <path d="M21 9v5" />
    </>
  ),
  alert: (
    <>
      <path d="M12 4l9 15.5H3z" />
      <path d="M12 10v4M12 17h.01" />
    </>
  ),
  arrowUp: <path d="M12 19V5M6 11l6-6 6 6" />,
  arrowDown: <path d="M12 5v14M6 13l6 6 6-6" />,
  percent: (
    <>
      <path d="M18.5 5.5l-13 13" />
      <circle cx="7" cy="7" r="2.3" />
      <circle cx="17" cy="17" r="2.3" />
    </>
  ),
  tank: (
    <>
      <path d="M7 5.5h10v7a5 3 0 01-10 0z" />
      <path d="M9 15.5L8 21M15 15.5l1 5.5M12 16v5" />
    </>
  ),
  calendar: (
    <>
      <path d="M4 6h16v14H4z" />
      <path d="M4 10.5h16M8.5 3.5V7M15.5 3.5V7" />
    </>
  ),
  bus: (
    <>
      <rect x="5" y="3.5" width="14" height="13.5" rx="2.2" />
      <path d="M5 11h14M8 17v2.5M16 17v2.5M8.5 14h.01M15.5 14h.01" />
    </>
  ),
  ferry: (
    <>
      <path d="M3.5 15l2.2 4h12.6l2.2-4z" />
      <path d="M7 15v-4h10v4M10.5 11V7.5h3V11" />
    </>
  ),
  route: (
    <>
      <circle cx="6" cy="17.5" r="2.2" />
      <circle cx="18" cy="5.5" r="2.2" />
      <path d="M8.2 17.5H14a3 3 0 000-6h-4a3 3 0 010-6h5.8" />
    </>
  ),
  car: (
    <>
      <path d="M5 15.5v-3.2l1.8-4.6a1.5 1.5 0 011.4-.9h7.6a1.5 1.5 0 011.4.9l1.8 4.6v3.2z" />
      <path d="M5 12.3h14M7 15.5V18M17 15.5V18" />
    </>
  ),
  bridge: (
    <>
      <path d="M3 13.5h18" />
      <path d="M4 13.5c3.5 0 4.5-5 8-5s4.5 5 8 5" />
      <path d="M7 13.5v5M17 13.5v5M12 8.5v5" />
    </>
  ),
  tram: (
    <>
      <path d="M9 3.5h6M12 3.5V6" />
      <rect x="5.5" y="6" width="13" height="11" rx="2.5" />
      <path d="M5.5 11.5h13M9 17l-1.5 3M15 17l1.5 3M9 14.5h.01M15 14.5h.01" />
    </>
  ),
  metro: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M7.8 15.5V8.5l4.2 4.8 4.2-4.8v7" />
    </>
  ),
  train: (
    <>
      <path d="M7 3.5h10a2 2 0 012 2V15a2 2 0 01-2 2H7a2 2 0 01-2-2V5.5a2 2 0 012-2z" />
      <path d="M5 10h14M9 13.5h.01M15 13.5h.01M8 17l-2 3.5M16 17l2 3.5M9.5 20h5" />
    </>
  ),
  hsr: (
    <>
      <path d="M12 3.5c-4 0-6.5 3.6-6.5 8.2V15a2 2 0 002 2h9a2 2 0 002-2v-3.3c0-4.6-2.5-8.2-6.5-8.2z" />
      <path d="M7.4 10.6c1.5-.8 3-1.2 4.6-1.2s3.1.4 4.6 1.2M9 14h.01M15 14h.01M8 17l-2 3.5M16 17l2 3.5" />
    </>
  ),
  plane: <path d="M12 3c.9 0 1.5.8 1.5 2v4.5l7 4v2l-7-2V18l2 1.5V21L12 20l-3.5 1v-1.5l2-1.5v-4.5l-7 2v-2l7-4V5c0-1.2.6-2 1.5-2z" />,
  // Sürükleme tutamağı: iki sütun üç nokta (sıfır uzunluklu yuvarlak uçlu çizgiler).
  grip: <path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" strokeWidth={3.2} />,
  // Yönü çevir: karşılıklı iki ok.
  swap: <path d="M5 8h13M15 5l3 3-3 3M19 16H6M9 13l-3 3 3 3" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20, ...rest }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {PATHS[name]}
    </svg>
  );
}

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

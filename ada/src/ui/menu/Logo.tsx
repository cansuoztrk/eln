import { useId } from "react";

/**
 * ADA amblemi: gün batımı gökyüzü, iki tepeli ada, palmiye, kıyıda bir ev ve dalgalar.
 * Tamamı SVG yollarıyla çizilir; görsel dosyası yoktur.
 */
export function LogoMark({ size = 120, title = "ADA" }: { size?: number; title?: string }) {
  const uid = useId().replace(/:/g, "");
  const sky = `sky-${uid}`;
  const hill = `hill-${uid}`;
  const sea = `sea-${uid}`;
  const clip = `clip-${uid}`;
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label={title}>
      <defs>
        <linearGradient id={sky} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffd9a1" />
          <stop offset="0.38" stopColor="#8fdcf0" />
          <stop offset="1" stopColor="#2aa7b8" />
        </linearGradient>
        <linearGradient id={hill} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#a9e27c" />
          <stop offset="1" stopColor="#3f9b3d" />
        </linearGradient>
        <linearGradient id={sea} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1f8fb0" />
          <stop offset="1" stopColor="#0b3f66" />
        </linearGradient>
        <clipPath id={clip}>
          <circle cx="60" cy="60" r="54" />
        </clipPath>
      </defs>
      <circle cx="60" cy="60" r="54" fill={`url(#${sky})`} />
      <g clipPath={`url(#${clip})`}>
        <circle cx="80" cy="42" r="12" fill="#ffcf6e" />
        <circle cx="80" cy="42" r="17" fill="#ffcf6e" opacity="0.25" />
        <path d="M-2 80 C14 64 30 55 46 63 C57 50 73 44 90 57 C101 65 112 70 122 72 V122 H-2Z" fill={`url(#${hill})`} />
        <path d="M18 73 C26 66 34 63 42 66" stroke="#d9f5b0" strokeWidth="2" fill="none" strokeLinecap="round" opacity="0.7" />
        <path d="M84 57 h11 v-8 l-5.5 -4.6 -5.5 4.6z" fill="#fff4e3" />
        <path d="M82.6 49.6 l6.9 -6 6.9 6" stroke="#e0674a" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M88.6 57 v-3.6 h2 v3.6" fill="#7a5235" />
        <path d="M43 66 C45 54 45.5 45 48.5 35" stroke="#7a5235" strokeWidth="3.2" fill="none" strokeLinecap="round" />
        <g stroke="#2f8f3a" strokeWidth="3.4" fill="none" strokeLinecap="round">
          <path d="M48.5 35 c-6 -4.5 -13.5 -3.5 -18 1.8" />
          <path d="M48.5 35 c6 -5 14 -4.4 18.2 0.8" />
          <path d="M48.5 35 c-2.6 -6 -8.2 -9.2 -14.2 -9" />
          <path d="M48.5 35 c3 -6.2 9.4 -9.2 15.2 -8" />
        </g>
        <path d="M-2 80 H122 V122 H-2Z" fill={`url(#${sea})`} />
        <path d="M6 89 q7 -4.5 14 0 t14 0 t14 0 t14 0 t14 0 t14 0 t14 0 t14 0" stroke="#c9f6ff" strokeWidth="2.6" fill="none" strokeLinecap="round" opacity="0.85" />
        <path d="M-1 100 q7 -4.5 14 0 t14 0 t14 0 t14 0 t14 0 t14 0 t14 0 t14 0 t14 0" stroke="#c9f6ff" strokeWidth="2.4" fill="none" strokeLinecap="round" opacity="0.45" />
      </g>
      <circle cx="60" cy="60" r="54" fill="none" stroke="rgba(255,255,255,0.6)" strokeWidth="2.5" />
    </svg>
  );
}

/** "ADA" yazısı: yuvarlak uçlu tek çizgi harfler. */
export function Wordmark({ height = 64 }: { height?: number }) {
  const uid = useId().replace(/:/g, "");
  const grad = `wm-${uid}`;
  return (
    <svg height={height} viewBox="0 0 190 70" role="img" aria-label="ADA">
      <defs>
        <linearGradient id={grad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#9ff3d2" />
        </linearGradient>
      </defs>
      <g stroke={`url(#${grad})`} strokeWidth="11" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7 64 L31 6 L55 64" />
        <path d="M18 42 H44" />
        <path d="M74 6 V64 H90 C110 64 124 50 124 35 C124 20 110 6 90 6 Z" />
        <path d="M135 64 L159 6 L183 64" />
        <path d="M146 42 H172" />
      </g>
    </svg>
  );
}

export function Logo() {
  return (
    <div className="logo">
      <LogoMark size={128} />
      <Wordmark height={70} />
      <div className="logo-sub">Yaşayan Takımadalar</div>
    </div>
  );
}

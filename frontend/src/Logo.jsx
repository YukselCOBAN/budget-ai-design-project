// Kese logosu: K harfi; altın renkli kol yükselen bir çizgiyi andırır
export default function Logo({ size = 34 }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="#13315C" />
      <path d="M10 7V25" stroke="#FFFFFF" strokeWidth="3.2" strokeLinecap="square" />
      <path d="M13.2 16L21.5 7" stroke="#C9A227" strokeWidth="3.2" />
      <path d="M15.6 14.2L22 25" stroke="#FFFFFF" strokeWidth="3.2" />
    </svg>
  );
}

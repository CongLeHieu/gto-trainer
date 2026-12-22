/** Brand mark (B-75 "Nước Chuẩn"): a poker chip whose rim notches ring a check mark. Decorative next to the name. */
export function BrandLogo({ size = 24 }: { size?: number }) {
  return (
    <svg className="brand-logo" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <circle cx="32" cy="32" r="25" fill="none" stroke="var(--brand)" strokeWidth="8" strokeDasharray="9.8 3.3" />
      <circle cx="32" cy="32" r="17" fill="var(--brand)" />
      <path d="M24.5 32.5l5.5 5.5 10-11" fill="none" stroke="var(--bg)" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

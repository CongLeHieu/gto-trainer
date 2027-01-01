/**
 * Brand mark of Inlay (look "men lam Bát Tràng"): a porcelain chip painted with nine cobalt lotus petals around a spade.
 * Same art as public/favicon.svg (tests/ux1.test.ts). Decorative next to the name.
 */
export function BrandLogo({ size = 30 }: { size?: number }) {
  return (
    <svg className="brand-logo" width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <circle cx="50" cy="50" r="48" fill="var(--panel)" stroke="var(--brand)" strokeWidth="3"/>
      <path d="M50 20Q50.6 10.1 65.4 7.7Q75.2 19.1 69.3 27" fill="none" stroke="var(--brand)" strokeWidth="3"/>
      <path d="M56.5 19.4Q55.3 12.4 64.2 11Q70.1 17.8 64.7 22.4Z" fill="var(--brand)"/>
      <path d="M69.3 27Q76.1 19.8 89 27.5Q89.2 42.5 79.5 44.8" fill="none" stroke="var(--brand)" strokeWidth="3"/>
      <path d="M74.6 30.7Q78.2 24.6 86 29.2Q86.1 38.3 79 38.3Z" fill="var(--brand)"/>
      <path d="M79.5 44.8Q89.4 43.6 94.3 57.8Q84.8 69.5 76 65" fill="none" stroke="var(--brand)" strokeWidth="3"/>
      <path d="M81.3 51.1Q88 48.7 90.9 57.2Q85.2 64.2 79.7 59.7Z" fill="var(--brand)"/>
      <path d="M76 65Q84.3 70.4 78.9 84.5Q64.2 87.3 60.3 78.2" fill="none" stroke="var(--brand)" strokeWidth="3"/>
      <path d="M73.2 70.9Q79.9 73.4 76.7 81.8Q67.8 83.6 66.6 76.5Z" fill="var(--brand)"/>
      <path d="M60.3 78.2Q63.1 87.7 50 95Q36.9 87.7 39.7 78.2" fill="none" stroke="var(--brand)" strokeWidth="3"/>
      <path d="M54.4 81Q57.9 87.2 50 91.5Q42.1 87.2 45.6 81Z" fill="var(--brand)"/>
      <path d="M39.7 78.2Q35.8 87.3 21.1 84.5Q15.7 70.4 24 65" fill="none" stroke="var(--brand)" strokeWidth="3"/>
      <path d="M33.4 76.5Q32.2 83.6 23.3 81.8Q20.1 73.4 26.8 70.9Z" fill="var(--brand)"/>
      <path d="M24 65Q15.2 69.5 5.7 57.8Q10.6 43.6 20.5 44.8" fill="none" stroke="var(--brand)" strokeWidth="3"/>
      <path d="M20.3 59.7Q14.8 64.2 9.1 57.2Q12 48.7 18.7 51.1Z" fill="var(--brand)"/>
      <path d="M20.5 44.8Q10.8 42.5 11 27.5Q23.9 19.8 30.7 27" fill="none" stroke="var(--brand)" strokeWidth="3"/>
      <path d="M21 38.3Q13.9 38.3 14 29.2Q21.8 24.6 25.4 30.7Z" fill="var(--brand)"/>
      <path d="M30.7 27Q24.8 19.1 34.6 7.7Q49.4 10.1 50 20" fill="none" stroke="var(--brand)" strokeWidth="3"/>
      <path d="M35.3 22.4Q29.9 17.8 35.8 11Q44.7 12.4 43.5 19.4Z" fill="var(--brand)"/>
      <path d="M50 27C44 37 31 43 31 54a10 10 0 0 0 17 7l-4 12h12l-4-12a10 10 0 0 0 17-7C69 43 56 37 50 27Z" fill="var(--brand)"/>
    </svg>
  );
}

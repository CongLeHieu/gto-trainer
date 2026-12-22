/**
 * Brand mark (B-75 "Nước Chuẩn", look "Sơn mài khảm vỏ trứng"): a lacquer-black chip whose rim is an eggshell
 * inlay mosaic, with a gold-leaf centre and a check mark. Colours from the brand tokens; same art as
 * public/favicon.svg. Decorative next to the name.
 */
export function BrandLogo({ size = 26 }: { size?: number }) {
  return (
    <svg className="brand-logo" width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <circle cx="50" cy="50" r="48" fill="var(--bg)" />
      <circle cx="50" cy="50" r="46" fill="none" stroke="var(--lacquer)" strokeWidth="2" />
      <polygon points="76.9,50.8 90.1,51.1 89.0,59.5 87.5,64.2 75.1,59.7 75.5,56.2" fill="var(--brand)" opacity="0.78" />
      <polygon points="74.6,61.1 87.1,65.6 82.5,73.1 79.3,77.6 70.1,68.0 72.5,66.0" fill="var(--brand)" opacity="1" />
      <polygon points="68.8,69.9 76.0,79.2 70.3,83.8 66.0,85.6 61.1,75.1 63.7,72.9" fill="var(--brand)" opacity="1" />
      <polygon points="59.2,74.3 64.9,87.2 59.4,88.4 51.2,90.0 51.5,76.0 56.2,75.2" fill="var(--brand)" opacity="0.78" />
      <polygon points="49.2,76.9 48.4,90.7 42.0,89.9 35.6,88.0 40.2,75.0 44.7,76.3" fill="var(--brand)" opacity="1" />
      <polygon points="39.1,74.2 32.4,87.0 25.3,83.2 21.9,79.8 32.0,69.5 34.5,70.9" fill="var(--brand)" opacity="1" />
      <polygon points="30.7,68.2 21.7,77.0 16.3,71.2 14.3,66.1 25.8,61.1 26.7,64.7" fill="var(--brand)" opacity="0.78" />
      <polygon points="24.1,59.8 13.2,62.9 12.0,58.7 11.0,51.2 22.3,50.0 23.2,56.1" fill="var(--brand)" opacity="1" />
      <polygon points="23.9,49.2 9.7,49.3 11.6,41.2 12.4,35.7 25.5,41.0 23.6,44.0" fill="var(--brand)" opacity="1" />
      <polygon points="24.9,38.7 13.8,34.8 17.6,29.5 21.4,23.1 30.3,30.8 27.3,35.6" fill="var(--brand)" opacity="0.78" />
      <polygon points="31.4,30.3 23.1,20.6 27.2,18.1 33.6,13.6 39.1,25.2 34.7,28.6" fill="var(--brand)" opacity="1" />
      <polygon points="40.5,24.9 37.1,12.8 41.3,10.9 48.8,10.6 48.9,23.2 44.0,23.1" fill="var(--brand)" opacity="1" />
      <polygon points="50.8,23.6 51.5,10.2 59.0,12.1 64.1,12.8 60.1,25.6 55.9,24.8" fill="var(--brand)" opacity="0.78" />
      <polygon points="60.9,25.8 66.2,12.8 71.5,16.6 77.8,20.5 67.7,30.3 64.4,27.6" fill="var(--brand)" opacity="1" />
      <polygon points="69.3,31.8 79.2,22.4 83.9,26.7 86.7,33.5 74.1,39.1 72.0,34.9" fill="var(--brand)" opacity="1" />
      <polygon points="75.9,40.2 87.1,36.9 88.9,40.8 89.3,48.8 77.7,48.8 76.4,43.8" fill="var(--brand)" opacity="0.78" />
      <circle cx="50" cy="50" r="19" fill="var(--gold-leaf)" />
      <circle cx="50" cy="50" r="19" fill="none" stroke="var(--bg)" strokeWidth="1" strokeDasharray="2 5" opacity=".5" />
      <path d="M42 50.5l5.5 5.5 11-12" fill="none" stroke="var(--bg)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';

/** Vercel Web Analytics + Speed Insights. Only mounted on Vercel deployments (see main.tsx),
 *  so local preview / CI never request /_vercel/* scripts (which would 404 there). */
export default function VercelInsights() {
  return (
    <>
      <Analytics />
      <SpeedInsights />
    </>
  );
}

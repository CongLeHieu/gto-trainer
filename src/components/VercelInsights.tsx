import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';

// Never send the URL hash/query: Supabase magic links put auth tokens in the hash.
const stripUrl = <T extends { url: string }>(e: T): T => ({ ...e, url: e.url.split('#')[0].split('?')[0] });

/** Vercel Web Analytics + Speed Insights. Only mounted on production builds deployed by Vercel (see main.tsx),
 *  so local preview / CI never request /_vercel/* scripts. */
export default function VercelInsights() {
  return (
    <>
      <Analytics beforeSend={stripUrl} />
      <SpeedInsights beforeSend={stripUrl} />
    </>
  );
}

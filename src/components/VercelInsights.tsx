import { SpeedInsights } from '@vercel/speed-insights/react';

// Never send the URL hash/query: Supabase magic links put auth tokens in the hash.
const stripUrl = <T extends { url: string }>(e: T): T => ({ ...e, url: e.url.split('#')[0].split('?')[0] });

/** Vercel Speed Insights. Only mounted on production builds deployed by Vercel (see main.tsx),
 *  so local preview / CI never request /_vercel/* scripts.
 *  Web Analytics (`@vercel/analytics`) is not mounted yet: it must first be enabled in
 *  Vercel → Project → Analytics, otherwise /_vercel/insights/script.js returns 404. */
export default function VercelInsights() {
  return <SpeedInsights beforeSend={stripUrl} />;
}

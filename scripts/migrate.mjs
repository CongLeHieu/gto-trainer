// Applies supabase/schema.sql (idempotent) during the Vercel build.
// - production: applies the schema; a failure fails the build, so a deploy never ships ahead of its DB.
// - preview/development: only checks connectivity (previews share the production database).
// - anywhere without a DB URL (local, CI): skipped.
import { readFileSync } from 'node:fs';
import pg from 'pg';

const env = process.env.VERCEL_ENV;
const url = process.env.POSTGRES_URL_NON_POOLING || process.env.POSTGRES_URL;
if (!env || !url) {
  console.log('[migrate] skipped (not a Vercel build or no database URL)');
  process.exit(0);
}
const client = new pg.Client({ connectionString: url.replace(/[?&]sslmode=[^&]*/, ''), ssl: { rejectUnauthorized: false } });
try {
  await client.connect();
  if (env === 'production') {
    await client.query(readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'));
    console.log('[migrate] schema applied to production database');
  } else {
    await client.query('select 1');
    console.log(`[migrate] ${env}: database reachable, schema NOT applied (previews share the production DB)`);
  }
} catch (e) {
  console.error('[migrate] failed:', e.message);
  process.exit(1);
} finally {
  await client.end().catch(() => {});
}

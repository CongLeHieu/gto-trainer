// QA B-44a verify (copy of b44a-tester-explore.cjs, villain select found by role-label prefix; follows the missing-node button).
// QA B-44a tester: drive the Preflop Study batch-2 nodes (Gặp 3-bet / 3-bet shove / 4-bet / 4-bet shove / 5-bet shove)
// at several tables / stacks / seats. Usage: node qa/scripts/b44a-tester-explore.cjs [baseUrl] [tables=2,6,8,9] [stacks=15,25,40,60]
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4173/';
const TABLES = (process.argv[3] || '2,6,8,9').split(',').map(Number);
const STACKS = (process.argv[4] || '15,25,40,60').split(',');
const KINDS = ['Gặp 3-bet', 'Gặp 3-bet shove', 'Gặp 4-bet', 'Gặp 4-bet shove', 'Gặp 5-bet shove'];
const errors = [];
const out = [];
const log = (s) => { out.push(s); console.log(s); };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.waitForSelector('nav button');

  const setTable = async (t) => {
    await page.locator('button.settings-btn').click();
    const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
    await d.locator('label.field', { hasText: 'Số ghế mỗi bàn' }).locator('select').selectOption(String(t));
    await d.getByRole('button', { name: 'Lưu' }).click();
    await d.waitFor({ state: 'detached' });
  };
  const gotoPf = async () => {
    await page.locator('nav button', { hasText: 'Study' }).first().click();
    await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
  };
  const idle = async () => {
    await page.waitForTimeout(120);
    await page.waitForFunction(() => !document.querySelector('.pfs-spot [role=status]') && (document.querySelector('.pf-missing')
      || (document.querySelector('.pfs-results') && !document.querySelector('.pfs-results .warn'))), null, { timeout: 180000 });
  };
  const txt = async (sel) => (await page.locator(sel).count()) ? (await page.locator(sel).first().textContent()).trim() : '';
  const state = async () => {
    const s = {
      title: await txt('h3.pf-title'), src: await txt('.pfs-results .pf-source'), legend: await txt('.pf-legend'), sum: await txt('.pf-summary'),
      rare: await txt('.st-rare'), missing: await txt('.pf-missing'), heroNote: await txt('.pf-hero-note'), cells: await page.locator('.pf-grid .pf-cell').count(),
      away: await page.locator('.pf-grid .pf-cell.pf-away').count(), awayBars: await page.locator('.pf-grid .pf-cell.pf-away .pf-bars > span').count(),
      noflatLater: await txt('.pf-noflat-later'), missBtn: await txt('.pf-missing button'),
    };
    return s;
  };
  const selOpts = async (label) => (await page.getByLabel(label, { exact: true }).count())
    ? page.getByLabel(label, { exact: true }).locator('option').allTextContents() : null;

  for (const t of TABLES) {
    await setTable(t);
    await gotoPf();
    await page.waitForSelector('.pf-grid, .pf-missing', { timeout: 60000 });
    for (const S of STACKS) {
      await page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: S, exact: true }).click();
      await idle();
      for (const kind of KINDS) {
        await page.getByRole('radio', { name: kind, exact: true }).check();
        await idle();
        const heroes = await selOpts('Vị trí hero');
        const villainLabel = await page.locator('.pfs-spot select[aria-label^="Người"]').first().getAttribute('aria-label');
        for (const h of heroes) {
          await page.getByLabel('Vị trí hero', { exact: true }).selectOption({ label: h });
          await idle();
          const vills = await selOpts(villainLabel);
          for (const v of vills || []) {
            await page.getByLabel(villainLabel, { exact: true }).selectOption({ label: v });
            await idle();
            const s = await state();
            const shownHero = await page.getByLabel('Vị trí hero', { exact: true }).locator('option:checked').textContent();
            const shownV = await page.getByLabel(villainLabel, { exact: true }).locator('option:checked').textContent();
            let eqLine = '';
            if (s.cells === 169 && !s.rare) {
              await page.locator('.pf-grid .pf-cell', { has: page.locator('.pf-hand', { hasText: /^AKs$/ }) }).hover();
              eqLine = (await txt('.pf-detail')).replace(/\s+/g, ' ').slice(-140);
              await page.mouse.move(0, 0);
            }
            let follow = null;
            if (s.missing) {
              await page.locator('.pf-missing button').click();
              await idle();
              const f = await state();
              const fHero = await page.getByLabel('Vị trí hero', { exact: true }).locator('option:checked').textContent();
              const fVl = await page.locator('.pfs-spot select[aria-label^="Người"]').first().getAttribute('aria-label').catch(() => null);
              const fV = fVl ? await page.getByLabel(fVl, { exact: true }).locator('option:checked').textContent() : null;
              const checked = await page.locator('.pf-nodes label:has(input:checked)').textContent();
              follow = { checked: checked.trim(), fHero, fVl, fV, title: f.title, missing: f.missing, rare: f.rare, cells: f.cells };
              await page.getByRole('radio', { name: kind, exact: true }).check();
              await idle();
              await page.getByLabel('Vị trí hero', { exact: true }).selectOption({ label: h });
              await idle();
              const vl2 = await page.locator('.pfs-spot select[aria-label^="Người"]').first().getAttribute('aria-label');
              await page.getByLabel(vl2, { exact: true }).selectOption({ label: v }).catch(() => {});
              await idle();
            }
            log(JSON.stringify({ t, S, kind, h, v, villainLabel, shownHero, shownV, ...s, eqLine, follow }));
          }
        }
      }
    }
  }
  log('ERRORS ' + JSON.stringify(errors));
  await browser.close();
  require('fs').writeFileSync(`/tmp/b44a-verify-explore-${TABLES.join('_')}-${STACKS.join('_')}.jsonl`, out.join('\n'));
})().catch((e) => { console.error('FATAL', e); console.error('ERRORS', JSON.stringify(errors)); process.exit(1); });

// Shared helpers of the T-9 tester scripts (preview at http://localhost:4173/).
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = 'http://localhost:4173/';
const SETTINGS = JSON.parse(fs.readFileSync('/tmp/t9-settings.json', 'utf8')).settings; // from tester-matrix.mts
async function boot(ls = {}) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  const errors = [];
  const newPage = async (url = BASE) => {
    const p = await ctx.newPage();
    p.setDefaultTimeout(9000);
    p.on('pageerror', (e) => errors.push('pageerror ' + e.message));
    p.on('console', (m) => m.type() === 'error' && errors.push('console ' + m.text()));
    await p.goto(url);
    return p;
  };
  const seed = async (o) => { const p = await ctx.newPage(); await p.goto(BASE); await p.evaluate((x) => { for (const k in x) x[k] === null ? localStorage.removeItem(k) : localStorage.setItem(k, x[k]); }, o); await p.close(); };
  await seed(ls);
  return { browser, ctx, newPage, seed, errors };
}
const settingsKey = 'gto.tournamentSettings:anon';
const openCd = async (p) => { const b = p.getByRole('button', { name: 'Bài drill của tôi', exact: true }); if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click(); await p.locator('.cd h3').first().waitFor(); return p.locator('.cd'); };
const hand = async (p, prev, ms = 45000) => {
  await p.waitForFunction((x) => { const s = document.querySelector('.dr-spot'); return (s && !document.querySelector('.dr-actions .primary') && !document.querySelector('.dr-feedback')) || document.querySelector('.drill .panel > .row > .error'); }, prev, { timeout: ms });
  return p.evaluate(() => ({ err: document.querySelector('.drill .panel > .row > .error')?.textContent, prompt: document.querySelector('.dr-prompt')?.textContent, hero: document.querySelector('.dr-seat.dr-hero b')?.textContent, seats: [...document.querySelectorAll('.dr-seat')].map((x) => x.textContent), sum: document.querySelector('.dr-summary')?.textContent, cards: [...document.querySelectorAll('.dr-spot .hand .card')].map((x) => x.textContent) }));
};
const answer = async (p, k = 'f') => { await p.locator(k === 'f' ? '.dr-act-fold' : '.dr-play').click(); await p.locator('.dr-actions .primary').waitFor(); };
const errs = (p) => p.locator('.cd-form > .error').allTextContents();
const log = (...a) => console.log(...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))));
module.exports = { boot, BASE, SETTINGS, settingsKey, openCd, hand, answer, errs, log };

// Play the app by hand from a shell: the browser stays open between commands, so an agent looks, decides and acts like a person.
//   node qa/scripts/table.cjs open <url> [phone]   start a browser on the page
//   ... see [css]          visible text of the page (default: main) and the buttons that can be pressed
//   ... click "<text>"     click the visible button / link / option whose text or label contains it (exact match first)
//   ... press <key>        press a key
//   ... type "<label>" "<value>"   fill or select a field by its label
//   ... shot <file.png>    screenshot; ... close   end the browser
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const PORT = process.env.TABLE_PORT ?? '9333'; // one per agent when several play at once
const DIR = path.join(require('os').tmpdir(), `table-${PORT}`);
const PID = path.join(DIR, 'pid');
const SIZE = path.join(DIR, 'size.json');

const connect = async () => {
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
  const page = b.contexts()[0].pages().filter((p) => p.url().startsWith('http')).pop() ?? b.contexts()[0].pages()[0];
  page.setDefaultTimeout(8000);
  page.on('dialog', (d) => { console.log(`dialog, answered OK: ${d.message()}`); void d.accept(); });
  // The size belongs to a connection, not to the page: set again on every command.
  await page.setViewportSize(fs.existsSync(SIZE) ? JSON.parse(fs.readFileSync(SIZE, 'utf8')) : { width: 1280, height: 800 });
  return { b, page };
};
async function see(page, css = 'main') {
  await page.waitForTimeout(400);
  await page.waitForFunction(() => !document.querySelector('[aria-busy=true]'), null, { timeout: 30000 }).catch(() => {});
  const root = page.locator(css).first();
  console.log((await root.innerText()).replace(/\n{2,}/g, '\n'));
  const out = await page.locator('button:visible, a[href]:visible, summary:visible').evaluateAll((els) => els.map((e) => {
    const r = e.getBoundingClientRect();
    return `${(e.innerText || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ')}${e.disabled ? ' (off)' : ''}${r.top > innerHeight ? ' (below the screen)' : ''}`;
  }));
  console.log(`--- buttons: ${out.filter(Boolean).join(' | ')}`);
}
(async () => {
  const [cmd, a, c] = process.argv.slice(2);
  if (cmd === 'open') {
    fs.rmSync(DIR, { recursive: true, force: true });
    fs.mkdirSync(DIR, { recursive: true });
    const size = c === 'phone' ? '390,844' : '1280,800';
    const child = spawn(chromium.executablePath(), ['--headless=new', '--no-sandbox', `--remote-debugging-port=${PORT}`, `--user-data-dir=${DIR}/profile`, `--window-size=${size}`, 'about:blank'], { detached: true, stdio: 'ignore' });
    child.unref();
    fs.writeFileSync(PID, String(child.pid));
    fs.writeFileSync(SIZE, JSON.stringify(c === 'phone' ? { width: 390, height: 844 } : { width: 1280, height: 800 }));
    for (let i = 0; ; i++) {
      try { await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); break; } catch (e) { if (i > 40) throw e; await new Promise((r) => setTimeout(r, 250)); }
    }
  }
  if (cmd === 'close') { try { process.kill(-Number(fs.readFileSync(PID, 'utf8'))); } catch { /* already gone */ } return; }
  const { page } = await connect();
  if (cmd === 'open') { await page.goto(a); await see(page); }
  else if (cmd === 'see') await see(page, a);
  else if (cmd === 'press') { await page.keyboard.press(a); await see(page); }
  else if (cmd === 'shot') await page.screenshot({ path: a });
  else if (cmd === 'type') {
    const f = page.getByLabel(a).first();
    if (await f.evaluate((e) => e.tagName === 'SELECT')) await f.selectOption({ label: c }).catch(() => f.selectOption(c)); else await f.fill(c);
    await see(page);
  } else if (cmd === 'click') {
    const all = page.locator('button:visible, a:visible, summary:visible, label:visible');
    const texts = await all.evaluateAll((els) => els.map((e) => `${e.innerText} ${e.getAttribute('aria-label') ?? ''}`.trim().replace(/\s+/g, ' ')));
    const i = [texts.indexOf(a), texts.findIndex((t) => t.startsWith(a)), texts.findIndex((t) => t.includes(a))].find((x) => x >= 0);
    if (i === undefined) throw new Error(`no button "${a}"`);
    await all.nth(i).click();
    await see(page);
  } else throw new Error('open | see | click | press | type | shot | close');
})().then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1); });

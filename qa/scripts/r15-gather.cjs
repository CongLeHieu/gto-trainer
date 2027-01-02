// Plays "Gặp shove và call", keeps the mistakes with the whole screen: node qa/scripts/r15-gather.cjs <out.json> <n>
const L = require('./r15-lib.cjs'), fs = require('fs');
(async () => {
  const [out, n = '40'] = process.argv.slice(2), g = await L.open(1280), { page } = g, seen = [];
  await g.nav('Luyện tập'); await g.nav('Gặp shove và call');
  await page.getByRole('button', { name: 'Bắt đầu luyện' }).click();
  for (let i = 0; i < +n; i++) {
    const q = await g.ask(), before = (await g.rows()).length, key = i % 2 ? 'c' : 'f'; await page.keyboard.press(key);
    await page.waitForFunction(() => document.querySelector('.tr-result') || document.querySelector('.dr-actions button:not([disabled])'), null, { timeout: 60000 }); let second = null;
    if (!(await page.locator('.tr-result').count())) { second = await g.ask(); await page.keyboard.press('f'); }
    await page.locator('.tr-result').waitFor(); await page.waitForTimeout(500);
    const rs = await g.rows(); let r = null; if (rs.length > before) r = rs.sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    seen.push({ q, key, second, result: await g.t('.dr-feedback, .tr-result'), rec: r && { hand: r.hand, grade: r.grade, loss: r.ev_loss_bb, stage: r.stage } });
    await page.getByRole('button', { name: /Câu tiếp/ }).click();
  }
  const bad = seen.filter((x) => x.rec && ['mistake', 'blunder'].includes(x.rec.grade));
  console.log('hands', seen.length, 'graded', seen.filter((x) => x.rec).length, 'mistakes', bad.length, 'with All-in button', bad.filter((x) => /All-in/.test(x.q.buttons)).length, 'second turn', seen.filter((x) => x.second).length, 'bad+second', bad.filter((x) => x.second).length);
  console.log(seen.filter((x) => !x.rec).map((x) => x.q.prompt + ' => ' + x.result).slice(0, 4)); console.log(JSON.stringify(bad[0], null, 1), g.errors);
  await page.getByRole('button', { name: 'Đổi thiết lập giải' }).click(); await page.waitForTimeout(600); console.log('DIALOG', (await g.t('dialog, [role=dialog]')).slice(0, 1500));
  console.log(await page.evaluate(() => [...document.querySelectorAll('dialog select, [role=dialog] select')].map((s) => [...s.options].map((o) => o.value).join(','))));
  fs.writeFileSync(out, JSON.stringify({ seen, storage: await g.dump() })); await g.b.close();
})().catch((e) => { console.error(e.message.slice(0, 800)); process.exit(1); });

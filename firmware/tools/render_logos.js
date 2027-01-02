// web/logos の企業ロゴを 128x128 の白地PNGにする（make_logos.py の前段）。
// 使い方: node render_logos.js <web/logosのフォルダ> <出力フォルダ>   （Playwright と Chromium が必要）
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
(async () => {
  const [src, out] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 128, height: 128 }, deviceScaleFactor: 1 });
  for (const f of fs.readdirSync(src).filter(f => /\.(svg|png)$/.test(f))) {
    const data = fs.readFileSync(path.join(src, f)).toString('base64');
    const mime = f.endsWith('.svg') ? 'image/svg+xml' : 'image/png';
    await p.setContent(`<body style="margin:0;background:#fff"><img src="data:${mime};base64,${data}" style="width:128px;height:128px;object-fit:contain"></body>`);
    await p.waitForTimeout(100);
    await p.screenshot({ path: path.join(out, f.replace(/\.\w+$/, '') + '.png') });
  }
  await b.close();
})();

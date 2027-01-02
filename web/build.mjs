// 画面の土台（src/）を、そのまま配れる ui.js と ui.css にまとめる。 使い方: cd web && npm ci && npm run build
import { build } from 'esbuild';
import { compile } from '@tailwindcss/node';
import { Scanner } from '@tailwindcss/oxide';
import { readFile, writeFile } from 'node:fs/promises';
import { transform } from 'esbuild';
const dir = new URL('.', import.meta.url).pathname;
await build({
  entryPoints: [dir + 'src/main.tsx'], outfile: dir + 'ui.js', bundle: true, format: 'esm', minify: true, target: 'chrome110', jsx: 'automatic', charset: 'utf8', legalComments: 'eof',
  define: { 'process.env.NODE_ENV': '"production"' }, external: ['./app.js', './model.js', './radar.js', './venue3d.js', './map3d.js'],
  // 地図・StopWatchの部品はまとめずに、元のファイルのまま読む
  plugins: [{ name: 'parts', setup(b) { b.onResolve({ filter: /^\.\.\/(app|model|radar|venue3d|map3d)\.js$/ }, a => ({ path: '.' + a.path.slice(2), external: true })); } }],
});
const tw = await compile(await readFile(dir + 'src/theme.css', 'utf8'), { base: dir + 'src', onDependency() {} });
const css = tw.build(new Scanner({ sources: [{ base: dir + 'src', pattern: '**/*.tsx', negated: false }] }).scan());
await writeFile(dir + 'ui.css', (await transform(css + '\n' + await readFile(dir + 'src/stage.css', 'utf8'), { loader: 'css', minify: true, target: 'chrome110' })).code);
console.log('ui.js と ui.css を作りました');

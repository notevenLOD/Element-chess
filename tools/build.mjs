/*
 * 零依赖构建脚本：把 index.html + CSS + 四个 JS 内联成一个可直接双击的 HTML。
 * 用法：node tools/build.mjs
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const distDir = path.join(root, 'dist');
const outFile = path.join(distDir, 'Element-chess.html');

const cssFiles = ['assets/style.css', 'assets/overrides.css'];
const jsFiles = ['src/rules.js', 'src/engine.js', 'src/ai.js', 'src/ui.js', 'src/main.js'];

let html = await readFile(path.join(root, 'index.html'), 'utf8');

for (const rel of cssFiles) {
  const css = await readFile(path.join(root, rel), 'utf8');
  const tag = `<link rel="stylesheet" href="${rel}" />`;
  if (!html.includes(tag)) throw new Error(`index.html 中找不到样式引用：${tag}`);
  html = html.replace(tag, `<style>\n/* ${rel} */\n${css.trim()}\n</style>`);
}

for (const rel of jsFiles) {
  const js = await readFile(path.join(root, rel), 'utf8');
  const tag = `<script src="${rel}"></script>`;
  if (!html.includes(tag)) throw new Error(`index.html 中找不到脚本引用：${tag}`);
  html = html.replace(tag, `<script>\n/* ${rel} */\n${js.trim()}\n</script>`);
}

const banner = `<!-- 四元素大富翁 · 单文件构建版 | 源码见 index.html + src/ | 构建于 ${new Date().toISOString()} -->\n`;
html = html.replace('<!DOCTYPE html>', '<!DOCTYPE html>\n' + banner);

if (/<script src=|<link rel="stylesheet"/.test(html)) {
  throw new Error('构建后仍存在外部引用，请检查 index.html');
}

await mkdir(distDir, { recursive: true });
await writeFile(outFile, html, 'utf8');

const bytes = Buffer.byteLength(html, 'utf8');
console.log(`已生成：${outFile}（${(bytes / 1024).toFixed(1)} KB）`);

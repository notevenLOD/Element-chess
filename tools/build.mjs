/*
 * 零依赖构建脚本：把 src/index.html + CSS + 五个 JS 内联成根目录 index.html。
 * 根目录 index.html 是 GitHub Pages / 双击运行的成品；src/index.html 是开发入口。
 * 用法：node tools/build.mjs
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const templateFile = path.join(root, 'src', 'index.html');
const outFile = path.join(root, 'index.html');

const cssFiles = [
  { file: 'assets/style.css', tag: '<link rel="stylesheet" href="../assets/style.css" />' },
  { file: 'assets/overrides.css', tag: '<link rel="stylesheet" href="../assets/overrides.css" />' }
];

const jsFiles = [
  { file: 'src/rules.js', tag: '<script src="rules.js"></script>' },
  { file: 'src/engine.js', tag: '<script src="engine.js"></script>' },
  { file: 'src/ai.js', tag: '<script src="ai.js"></script>' },
  { file: 'src/ui.js', tag: '<script src="ui.js"></script>' },
  { file: 'src/main.js', tag: '<script src="main.js"></script>' }
];

let html = await readFile(templateFile, 'utf8');

for (const entry of cssFiles) {
  const css = await readFile(path.join(root, entry.file), 'utf8');
  if (!html.includes(entry.tag)) {
    throw new Error(`src/index.html 中找不到样式引用：${entry.tag}`);
  }
  html = html.replace(entry.tag, `<style>\n/* ${entry.file} */\n${css.trim()}\n</style>`);
}

for (const entry of jsFiles) {
  const js = await readFile(path.join(root, entry.file), 'utf8');
  if (!html.includes(entry.tag)) {
    throw new Error(`src/index.html 中找不到脚本引用：${entry.tag}`);
  }
  html = html.replace(entry.tag, `<script>\n/* ${entry.file} */\n${js.trim()}\n</script>`);
}

const banner = `<!-- Element-chess · 单文件构建版 | 源码见 src/ | 构建于 ${new Date().toISOString()} -->\n`;
html = html.replace('<!DOCTYPE html>', '<!DOCTYPE html>\n' + banner);

if (/<script src=|<link rel="stylesheet"/.test(html)) {
  throw new Error('构建后仍存在外部引用，请检查 src/index.html');
}

await writeFile(outFile, html, 'utf8');

const bytes = Buffer.byteLength(html, 'utf8');
console.log(`已生成：${outFile}（${(bytes / 1024).toFixed(1)} KB）`);

// 把 ffmpeg.wasm 复制到 www/vendor/ffmpeg（安卓版离线使用）
const fs = require('fs'), path = require('path');
const out = path.join(__dirname, '..', 'www', 'vendor', 'ffmpeg');
fs.mkdirSync(out, { recursive: true });
const nm = path.join(__dirname, '..', 'node_modules', '@ffmpeg');
for (const f of fs.readdirSync(path.join(nm, 'ffmpeg', 'dist', 'esm')).filter(f => f.endsWith('.js')))
  fs.copyFileSync(path.join(nm, 'ffmpeg', 'dist', 'esm', f), path.join(out, f));
for (const f of ['ffmpeg-core.js', 'ffmpeg-core.wasm'])
  fs.copyFileSync(path.join(nm, 'core', 'dist', 'esm', f), path.join(out, f));
console.log('ffmpeg.wasm copied to', out);

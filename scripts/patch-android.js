// npx cap add android 之后：加麦克风权限、大内存、换图标
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const main = path.join(root, 'android', 'app', 'src', 'main');
const mf = path.join(main, 'AndroidManifest.xml');
let x = fs.readFileSync(mf, 'utf8');
for (const p of ['android.permission.RECORD_AUDIO', 'android.permission.MODIFY_AUDIO_SETTINGS'])
  if (!x.includes(p)) x = x.replace('</manifest>', `    <uses-permission android:name="${p}" />\n</manifest>`);
if (!x.includes('largeHeap')) x = x.replace('<application', '<application\n        android:largeHeap="true"');
fs.writeFileSync(mf, x);

function copyDir(src, dst) {
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) { fs.mkdirSync(d, { recursive: true }); copyDir(s, d); } else fs.copyFileSync(s, d);
  }
}
copyDir(path.join(root, 'build', 'android-res'), path.join(main, 'res'));
const bg = path.join(main, 'res', 'values', 'ic_launcher_background.xml');
fs.writeFileSync(bg, '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#E8458B</color>\n</resources>\n');
// 启动画面换成深色背景 + 图标
const res = path.join(main, 'res');
for (const d of fs.readdirSync(res)) {
  const f = path.join(res, d, 'splash.png');
  if (fs.existsSync(f)) fs.copyFileSync(path.join(root, 'build', 'splash.png'), f);
}
console.log('android patched');

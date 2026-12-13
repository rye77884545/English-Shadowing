// Windows 版的视频处理：用自带的 ffmpeg 探测、转封装/转码、提取内嵌字幕。
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Probe = require('../www/probe.js');

let FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
function setFfmpeg(p) { if (p) FFMPEG = p; }

function run(args, { onLog, collect = 'stderr' } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(FFMPEG, args, { windowsHide: true });
    let out = '', err = '';
    p.stdout.on('data', d => { if (collect === 'stdout') out += d; });
    p.stderr.on('data', d => { const s = d.toString(); err += s; if (err.length > 200000) err = err.slice(-100000); onLog && onLog(s); });
    p.on('error', reject);
    p.on('close', code => resolve({ code, out, err }));
    run.current = p;
  });
}

async function probe(file) {
  const { err } = await run(['-hide_banner', '-i', file]);
  const info = Probe.parse(err);
  if (!info.streams.length) throw new Error('无法读取这个视频文件');
  return { info, plan: Probe.plan(info) };
}

function cacheName(file, tag) {
  const st = fs.statSync(file);
  return crypto.createHash('sha1').update(file + '|' + st.size + '|' + st.mtimeMs + '|' + tag).digest('hex').slice(0, 16);
}

// 需要处理时输出一个浏览器一定能播的 mp4；不需要时返回原文件
async function prepare(file, cacheDir, { transcodeVideo = false } = {}, onProgress) {
  const { info, plan } = await probe(file);
  const needAudio = !plan.audioOK || !plan.audioIsFirst;
  const needVideo = transcodeVideo || (!plan.videoOK && !plan.videoMaybe);
  if (!needAudio && !needVideo && plan.nativeContainer) return { file, info, plan, converted: false };

  fs.mkdirSync(cacheDir, { recursive: true });
  const out = path.join(cacheDir, cacheName(file, needVideo ? 'v' : 'c') + '.mp4');
  if (fs.existsSync(out)) return { file: out, info, plan, converted: true, cached: true };

  const args = ['-hide_banner', '-y', '-i', file, '-map', '0:v:0'];
  if (plan.audio) args.push('-map', '0:a:' + plan.audio.n);
  if (needVideo) args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p');
  else { args.push('-c:v', 'copy'); if (plan.video && plan.video.codec === 'hevc') args.push('-tag:v', 'hvc1'); }
  if (plan.audio) {
    if (plan.audioOK && plan.audio.codec !== 'vorbis' && plan.audio.codec !== 'opus' && plan.audio.codec !== 'flac') args.push('-c:a', 'copy');
    else args.push('-c:a', 'aac', '-ac', '2', '-b:a', '160k');
  }
  args.push('-sn', '-dn', '-map_metadata', '-1', '-f', 'mp4', out + '.part');

  const t0 = Date.now();
  const { code, err } = await run(args, {
    onLog: s => {
      const m = s.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g);
      if (m && info.duration) {
        const t = m[m.length - 1].match(/(\d+):(\d+):(\d+(?:\.\d+)?)/);
        const sec = (+t[1]) * 3600 + (+t[2]) * 60 + (+t[3]);
        const pct = Math.min(99, sec / info.duration * 100);
        const el = (Date.now() - t0) / 1000;
        onProgress && onProgress({ pct, eta: pct > 2 ? el * (100 - pct) / pct : null, video: needVideo });
      }
    }
  });
  if (code !== 0) { try { fs.unlinkSync(out + '.part'); } catch (e) {} throw new Error(run.killed ? '已取消' : 'ffmpeg 处理失败：' + err.split('\n').slice(-4).join(' ')); }
  fs.renameSync(out + '.part', out);
  return { file: out, info, plan, converted: true };
}

function cancel() { if (run.current && run.current.exitCode === null) { run.killed = true; run.current.kill(); setTimeout(() => { run.killed = false; }, 1000); } }

async function extractSub(file, n) {
  const { code, out } = await run(['-hide_banner', '-i', file, '-map', '0:s:' + n, '-f', 'srt', 'pipe:1'], { collect: 'stdout' });
  if (code !== 0 || !out.trim()) throw new Error('提取内嵌字幕失败');
  return out;
}

// 同目录下同名的 .srt / .en.srt / .vtt
function sidecarSub(file) {
  const dir = path.dirname(file), base = path.basename(file, path.extname(file)).toLowerCase();
  let names = [];
  try { names = fs.readdirSync(dir); } catch (e) { return null; }
  const cands = names.filter(n => /\.(srt|vtt)$/i.test(n) && n.toLowerCase().startsWith(base));
  if (!cands.length) return null;
  cands.sort((a, b) => score(b) - score(a));
  function score(n) { n = n.toLowerCase(); return (/\.(en|eng|english)\./.test(n) ? 2 : 0) + (n === base + '.srt' ? 1 : 0); }
  const p = path.join(dir, cands[0]);
  return { name: cands[0], buf: fs.readFileSync(p) };
}

function clearCache(cacheDir) {
  let n = 0, bytes = 0;
  try { for (const f of fs.readdirSync(cacheDir)) { const p = path.join(cacheDir, f); bytes += fs.statSync(p).size; fs.unlinkSync(p); n++; } } catch (e) {}
  return { n, bytes };
}

module.exports = { setFfmpeg, probe, prepare, cancel, extractSub, sidecarSub, clearCache };

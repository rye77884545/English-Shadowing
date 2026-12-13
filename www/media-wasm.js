/* 安卓版的视频处理：ffmpeg.wasm 在手机上探测文件，把 AC3/DTS 等音轨转成 AAC，提取内嵌字幕。
   视频画面仍然直接播原文件（不复制进内存），转好的音轨单独播放并与画面同步。 */
(function () {
  let ff = null, loading = null, logs = [], onLog = null;
  const base = new URL('vendor/ffmpeg/', document.baseURI).href;

  async function load() {
    if (ff) return ff;
    if (loading) return loading;
    loading = (async () => {
      const { FFmpeg } = await import(base + 'index.js');
      const f = new FFmpeg();
      f.on('log', ({ message }) => { logs.push(message); if (logs.length > 4000) logs.splice(0, 2000); onLog && onLog(message); });
      await f.load({ coreURL: base + 'ffmpeg-core.js', wasmURL: base + 'ffmpeg-core.wasm' });
      ff = f; return f;
    })();
    try { return await loading; } finally { loading = null; }
  }

  async function withFile(file, fn) {
    const f = await load();
    const dir = '/in' + Date.now();
    await f.createDir(dir);
    await f.mount('WORKERFS', { files: [file] }, dir);
    try { return await fn(f, dir + '/' + file.name); }
    finally { try { await f.unmount(dir); await f.deleteDir(dir); } catch (e) {} }
  }

  async function probe(file) {
    return withFile(file, async (f, p) => {
      logs = [];
      await f.exec(['-hide_banner', '-i', p]);
      const info = Probe.parse(logs.join('\n'));
      if (!info.streams.length) throw new Error('无法读取这个视频文件');
      return { info, plan: Probe.plan(info) };
    });
  }

  /* 一次读文件，同时输出音轨（需要时）和字幕（需要时） */
  async function extract(file, info, { audio, sub }, onProgress) {
    return withFile(file, async (f, p) => {
      const args = ['-hide_banner', '-y', '-i', p];
      if (audio) args.push('-map', '0:a:' + audio.n, '-vn', '-sn', '-c:a', 'aac', '-ac', '2', '-b:a', '128k', '/out.m4a');
      if (sub) args.push('-map', '0:s:' + sub.n, '-vn', '-an', '-f', 'srt', '/out.srt');
      const t0 = Date.now();
      onLog = s => {
        const m = s.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
        if (m && info.duration) {
          const sec = (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]);
          const pct = Math.min(99, sec / info.duration * 100), el = (Date.now() - t0) / 1000;
          onProgress && onProgress({ pct, eta: pct > 2 ? el * (100 - pct) / pct : null });
        }
      };
      let code;
      try { code = await f.exec(args); } finally { onLog = null; }
      if (code !== 0) throw new Error('处理失败（ffmpeg 返回 ' + code + '）');
      const res = {};
      if (audio) { const d = await f.readFile('/out.m4a'); res.audio = new Blob([d.buffer], { type: 'audio/mp4' }); await f.deleteFile('/out.m4a'); }
      if (sub) { const d = await f.readFile('/out.srt'); res.srt = new TextDecoder().decode(d); await f.deleteFile('/out.srt'); }
      return res;
    });
  }

  function cancel() { if (ff) { try { ff.terminate(); } catch (e) {} ff = null; } }

  /* 转好的音轨存在 IndexedDB，下次打开同一集不用再转 */
  const DB = 'shadowing-cache';
  function db() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('a');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  }
  async function cacheGet(k) { try { const d = await db(); return await new Promise(r => { const q = d.transaction('a').objectStore('a').get(k); q.onsuccess = () => r(q.result || null); q.onerror = () => r(null); }); } catch (e) { return null; } }
  async function cachePut(k, v) { try { const d = await db(); await new Promise(r => { const t = d.transaction('a', 'readwrite'); t.objectStore('a').put(v, k); t.oncomplete = r; t.onerror = r; }); } catch (e) {} }
  async function cacheClear() { try { const d = await db(); await new Promise(r => { const t = d.transaction('a', 'readwrite'); t.objectStore('a').clear(); t.oncomplete = r; t.onerror = r; }); } catch (e) {} }

  window.WasmMedia = { load, probe, extract, cancel, cacheGet, cachePut, cacheClear };
})();

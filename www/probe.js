/* 解析 `ffmpeg -i` 的输出，决定怎么播放。浏览器和 Electron 主进程共用。 */
(function (root) {
  const AUDIO_OK = ['aac', 'mp3', 'opus', 'vorbis', 'flac'];
  const VIDEO_OK = ['h264', 'vp8', 'vp9', 'av1'];
  const TEXT_SUBS = ['subrip', 'srt', 'ass', 'ssa', 'mov_text', 'webvtt', 'text'];

  function parse(log) {
    const info = { format: '', duration: 0, streams: [] };
    const f = log.match(/Input #0, ([^,\n]+(?:,[^,\n ]+)*), from/);
    if (f) info.format = f[1];
    const d = log.match(/Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (d) info.duration = (+d[1]) * 3600 + (+d[2]) * 60 + (+d[3]);
    const counts = { video: 0, audio: 0, subtitle: 0 };
    const re = /Stream #0:(\d+)(?:\[[^\]]*\])?(?:\(([a-zA-Z]+)\))?(?:\[[^\]]*\])?: (Video|Audio|Subtitle): ([a-z0-9_]+)([^\n]*)/g;
    let m;
    while ((m = re.exec(log))) {
      const type = m[3].toLowerCase();
      if (type === 'video' && /attached pic|mjpeg|png/.test(m[4] + m[5])) continue;
      info.streams.push({
        index: +m[1], type, n: counts[type]++, codec: m[4],
        lang: (m[2] || '').toLowerCase(), isDefault: /\(default\)/.test(m[5]),
        channels: type === 'audio' ? (m[5].match(/ (mono|stereo|[0-9.]+(?:\([a-z]+\))?) ?,/) || [])[1] || '' : '',
        detail: m[5].trim()
      });
    }
    return info;
  }

  const isEn = s => s.lang === 'eng' || s.lang === 'en';
  function pick(list) {
    return list.find(isEn) || list.find(s => s.isDefault) || list[0] || null;
  }

  function plan(info) {
    const v = info.streams.filter(s => s.type === 'video');
    const a = info.streams.filter(s => s.type === 'audio');
    const subs = info.streams.filter(s => s.type === 'subtitle' && TEXT_SUBS.includes(s.codec));
    const video = v[0] || null, audio = pick(a), sub = pick(subs);
    const fmt = info.format;
    const nativeContainer = /mp4|mov/.test(fmt);
    return {
      video, audio, sub, audioTracks: a, subTracks: subs,
      videoOK: !video || VIDEO_OK.includes(video.codec),
      videoMaybe: !!video && video.codec === 'hevc',
      audioOK: !audio || AUDIO_OK.includes(audio.codec),
      audioIsFirst: !audio || audio.n === 0,
      nativeContainer
    };
  }

  const api = { parse, plan, AUDIO_OK, VIDEO_OK, TEXT_SUBS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Probe = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

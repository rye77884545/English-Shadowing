{
const $=id=>document.getElementById(id);
const v=$('v'),ext=$('ext'),items=$('items');
const IS_ELECTRON=!!(window.native&&window.native.platform==='electron');
const IS_APP=!!(window.Capacitor&&window.Capacitor.isNativePlatform&&window.Capacitor.isNativePlatform());
const CAN_WASM=IS_APP||(location.protocol.startsWith('http')&&!!window.WasmMedia);
let cues=[],segs=[],cur=-1,loop=false,repLeft=0,mode='idle',gapTimer=null,videoName='',subName='',favOnly=false;
let extOn=false; // 画面和声音分开播放（安卓转码后的音轨）
const speeds=[1,0.85,0.75,0.6];let spIdx=0;
const store={get(k,d){try{const x=localStorage.getItem(k);return x?JSON.parse(x):d}catch(e){return d}},set(k,x){try{localStorage.setItem(k,JSON.stringify(x))}catch(e){}}};
let prefs=store.get('sh.prefs',{});
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=t=>{t=Math.max(0,t);const m=Math.floor(t/60),s=Math.floor(t%60);return m+':'+String(s).padStart(2,'0')};
function msg(html){const m=$('msg');m.innerHTML=html;m.classList.toggle('show',!!html)}

if(IS_APP){$('fSub').removeAttribute('accept');$('keys').style.display='none';document.body.classList.add('app')}
if(IS_ELECTRON)$('dropHint').innerHTML+='<br>同一文件夹里同名的 .srt 字幕会自动载入';

/* ---------- 字幕解析 ---------- */
function toSec(s){const m=s.trim().replace(',','.').match(/(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)/);if(!m)return NaN;return (+(m[1]||0))*3600+(+m[2])*60+(+m[3])}
function clean(t){return t.replace(/<[^>]+>/g,'').replace(/\{[^}]*\}/g,'').replace(/\s*\n\s*/g,' ').replace(/\s+/g,' ').trim()}
function parseSub(txt){
  txt=txt.replace(/^﻿/,'').replace(/\r/g,'');
  const out=[];
  for(const b of txt.split(/\n\s*\n/)){
    const lines=b.split('\n').filter(l=>l.trim()!=='');
    const ti=lines.findIndex(l=>l.includes('-->'));
    if(ti<0)continue;
    const [a,z]=lines[ti].split('-->');
    const st=toSec(a),en=toSec(z.trim().split(/\s+/)[0]);
    const text=clean(lines.slice(ti+1).join('\n'));
    if(!isNaN(st)&&!isNaN(en)&&text&&!/^\[.*\]$|^\(.*\)$|^♪/.test(text))out.push({st,en,text});
  }
  return out.sort((a,b)=>a.st-b.st);
}
function buildSegs(){
  if($('oSeg').value==='cue'){segs=cues.map(c=>({...c}));return}
  segs=[];let buf=null;
  for(const c of cues){
    if(!buf)buf={...c};
    else if(c.st-buf.en<1.2&&!/^-/.test(c.text)&&(buf.en-buf.st)<12){buf.text+=' '+c.text;buf.en=c.en}
    else{segs.push(buf);buf={...c}}
    if(/[.!?…"”♪]$/.test(buf.text)){segs.push(buf);buf=null}
  }
  if(buf)segs.push(buf);
}
function decodeText(buf){
  let t=new TextDecoder('utf-8').decode(buf);
  if((t.match(/�/g)||[]).length>5)t=new TextDecoder('windows-1252').decode(buf);
  return t;
}

/* ---------- 进度/收藏 ---------- */
const key=()=>'sh.ep.'+(subName||videoName);
let ep={fav:{},done:{},last:0};
function loadEp(){ep=store.get(key(),{fav:{},done:{},last:0})}
function saveEp(){store.set(key(),ep)}
const sid=s=>Math.round(s.st*10);

/* ---------- 列表 ---------- */
function render(){
  const q=$('q').value.trim().toLowerCase();
  let n=0;
  const html=segs.map((s,i)=>{
    if(q&&!s.text.toLowerCase().includes(q))return '';
    if(favOnly&&!ep.fav[sid(s)])return '';
    n++;
    const f=ep.fav[sid(s)];
    return `<div class="it${i===cur?' cur':''}${ep.done[sid(s)]?' done':''}" data-i="${i}"><span class="i">${i+1}</span><span class="s">${esc(s.text)}</span><button class="st${f?' on':''}" data-f="${i}" aria-label="收藏">${f?'★':'☆'}</button><span class="tm">${fmt(s.st)} – ${fmt(s.en)}</span></div>`}).join('');
  items.innerHTML=html||'<div class="empty">'+(segs.length?'没有匹配的句子':'载入 .srt 字幕后，每句会列在这里。')+'</div>';
  $('cnt').textContent=segs.length?(n===segs.length?segs.length+' 句':n+' / '+segs.length):'';
}
function markCur(scroll){
  for(const el of items.querySelectorAll('.it.cur'))el.classList.remove('cur');
  const el=items.querySelector(`.it[data-i="${cur}"]`);
  if(el){el.classList.add('cur');if(scroll)el.scrollIntoView({block:'nearest',behavior:'smooth'})}
  const s=segs[cur];
  $('nowN').textContent=s?`第 ${cur+1} / ${segs.length} 句 · ${fmt(s.st)}`:(segs.length?segs.length+' 句，点一句开始':'还没有载入字幕');
  $('nowT').textContent=s?s.text:'';
}
items.addEventListener('click',e=>{
  const f=e.target.closest('[data-f]');
  if(f){const s=segs[+f.dataset.f];const k=sid(s);ep.fav[k]?delete ep.fav[k]:ep.fav[k]=1;saveEp();render();return}
  const it=e.target.closest('.it');if(it)playSeg(+it.dataset.i);
});
$('q').addEventListener('input',render);
$('bFav').onclick=()=>{favOnly=!favOnly;$('bFav').classList.toggle('on',favOnly);$('bFav').textContent=favOnly?'★':'☆';render()};

/* ---------- 外挂音轨同步 ---------- */
function extSync(force){
  if(!extOn)return;
  if(force||Math.abs(ext.currentTime-v.currentTime)>0.25)ext.currentTime=v.currentTime;
}
v.addEventListener('play',()=>{if(extOn){extSync(true);ext.play().catch(()=>{})}});
v.addEventListener('pause',()=>{if(extOn)ext.pause()});
v.addEventListener('waiting',()=>{if(extOn)ext.pause()});
v.addEventListener('playing',()=>{if(extOn){extSync(true);ext.play().catch(()=>{})}});
v.addEventListener('seeked',()=>extSync(true));
v.addEventListener('ratechange',()=>{ext.playbackRate=v.playbackRate});
v.addEventListener('volumechange',()=>{ext.volume=v.volume});
function setExt(url){
  if(ext.src&&ext.src.startsWith('blob:'))URL.revokeObjectURL(ext.src);
  if(url){ext.src=url;extOn=true;v.muted=true;ext.playbackRate=v.playbackRate}
  else{ext.removeAttribute('src');ext.load();extOn=false;v.muted=false}
}

/* ---------- 播放逻辑 ---------- */
const PAD=0.12;
function reps(){const r=+$('oRep').value;return r===0?Infinity:r}
function playSeg(i,keepRep){
  if(!segs.length)return;
  if(!v.currentSrc){msg('请先载入视频文件。');return}
  i=Math.max(0,Math.min(segs.length-1,i));
  clearTimeout(gapTimer);
  if(i!==cur||!keepRep)repLeft=loop?Infinity:reps()-1;
  cur=i;ep.last=i;saveEp();
  markCur(true);
  v.currentTime=Math.max(0,segs[i].st-PAD);
  mode='seg';
  const p=v.play();if(p)p.catch(()=>{});
}
function segEnded(){
  const s=segs[cur];
  ep.done[sid(s)]=1;saveEp();
  const el=items.querySelector(`.it[data-i="${cur}"]`);if(el)el.classList.add('done');
  const again=loop||repLeft>0;
  const stop=$('oStop').checked||again;
  if(!stop){mode='flow';return}
  v.pause();mode='wait';
  const gap=$('oGap').checked?Math.min(12,(s.en-s.st)*1.3/(v.playbackRate)+0.6)*1000:(again?450:0);
  if(again){if(repLeft!==Infinity)repLeft--;gapTimer=setTimeout(()=>{v.currentTime=Math.max(0,s.st-PAD);mode='seg';v.play().catch(()=>{})},gap);}
}
let lastSync=0;
function tick(now){
  if(cur>=0&&segs[cur]){
    const t=v.currentTime;
    if(mode==='seg'&&t>=segs[cur].en+PAD)segEnded();
    else if(mode==='flow'||(!v.paused&&mode!=='seg'&&mode!=='cmp')){
      const i=findIdx(t);
      if(i>=0&&i!==cur){cur=i;markCur(true);mode=$('oStop').checked?'seg':'flow';repLeft=loop?Infinity:reps()-1}
    }
  } else if(!v.paused&&segs.length){const i=findIdx(v.currentTime);if(i>=0){cur=i;markCur(true);mode='flow'}}
  if(extOn&&!v.paused&&now-lastSync>500){lastSync=now;extSync(false)}
  showCap();
  requestAnimationFrame(tick);
}
function findIdx(t){let lo=0,hi=segs.length-1,ans=-1;while(lo<=hi){const m=(lo+hi)>>1;if(segs[m].st<=t){ans=m;lo=m+1}else hi=m-1}
  return ans>=0&&t<=segs[ans].en+0.6?ans:-1}
let lastCap='';
function showCap(){
  let txt='';const t=v.currentTime;
  if(!document.body.classList.contains('hide')){for(const c of cues){if(c.st>t)break;if(t<=c.en){txt=c.text;break}}}
  if(txt!==lastCap){lastCap=txt;$('cap').innerHTML=txt?'<span>'+esc(txt)+'</span>':''}
}
v.addEventListener('pause',()=>{$('bPlay').textContent='▶ 本句'});
v.addEventListener('play',()=>{$('bPlay').textContent='❚❚ 暂停'});
v.addEventListener('seeking',()=>{if(mode==='flow'||mode==='idle'){const i=findIdx(v.currentTime);if(i>=0&&i!==cur){cur=i;markCur(true)}}});
requestAnimationFrame(tick);

$('bPlay').onclick=()=>{if(!v.paused){v.pause();clearTimeout(gapTimer);mode='idle';return}playSeg(cur<0?0:cur)};
$('bPrev').onclick=()=>playSeg(cur-1);
$('bNext').onclick=()=>playSeg(cur+1);
$('bLoop').onclick=()=>{loop=!loop;$('bLoop').classList.toggle('on',loop);repLeft=loop?Infinity:reps()-1;savePrefs()};
$('bSlow').onclick=()=>{spIdx=(spIdx+1)%speeds.length;setSpeed()};
function setSpeed(){v.playbackRate=speeds[spIdx];$('bSlow').textContent=speeds[spIdx].toFixed(2).replace(/0$/,'')+'×';$('bSlow').classList.toggle('on',spIdx>0);savePrefs()}
$('oHide').onchange=()=>{document.body.classList.toggle('hide',$('oHide').checked);$('nowT').classList.toggle('blur',$('oHide').checked);savePrefs()};
$('nowT').onclick=()=>$('nowT').classList.toggle('blur');
$('oSeg').onchange=()=>{buildSegs();cur=-1;render();markCur();savePrefs()};
for(const id of ['oStop','oGap','oRep'])$(id).onchange=savePrefs;
function savePrefs(){store.set('sh.prefs',{stop:$('oStop').checked,gap:$('oGap').checked,rep:$('oRep').value,hide:$('oHide').checked,seg:$('oSeg').value,sp:spIdx,loop})}
function applyPrefs(){const p=prefs;if('stop'in p)$('oStop').checked=p.stop;if('gap'in p)$('oGap').checked=p.gap;if(p.rep)$('oRep').value=p.rep;if(p.seg)$('oSeg').value=p.seg;if(p.hide){$('oHide').checked=true;$('oHide').onchange()}if(p.sp){spIdx=p.sp;setSpeed()}if(p.loop){loop=true;$('bLoop').classList.add('on')}}
applyPrefs();

/* ---------- 处理进度遮罩 ---------- */
let cancelFn=null;
function busy(title,sub){
  const b=$('busy');
  if(title===false){b.classList.remove('show');cancelFn=null;return}
  b.classList.add('show');$('busyT').textContent=title;$('busyS').textContent=sub||'';$('busyBar').style.width='0';
}
function busyProgress(p,label){
  $('busyBar').style.width=p.pct.toFixed(1)+'%';
  const eta=p.eta!=null?'，还需约 '+(p.eta>90?Math.round(p.eta/60)+' 分钟':Math.max(1,Math.round(p.eta))+' 秒'):'';
  $('busyS').textContent=(label||'')+Math.floor(p.pct)+'%'+eta;
}
$('busyX').onclick=()=>{if(cancelFn)cancelFn()};
if(IS_ELECTRON)window.native.onProgress(p=>busyProgress(p,p.video?'正在把视频转成 H.264（只需一次）… ':'正在转换音轨（只需一次）… '));

function trackInfo(plan,extra){
  const a=plan.audio,vv=plan.video;
  const parts=[];
  if(vv)parts.push('视频 '+vv.codec.toUpperCase());
  if(a)parts.push('音轨 '+a.codec.toUpperCase()+(a.channels?' '+a.channels:'')+(a.lang?' ('+a.lang+')':''));
  if(plan.audioTracks.length>1)parts.push('共 '+plan.audioTracks.length+' 条音轨，已选英语');
  $('info').textContent=parts.join(' · ')+(extra?' · '+extra:'');
}

/* ---------- 载入文件 ---------- */
let loadToken=0;
async function loadVideo(file){
  const tok=++loadToken;
  if(v.src&&v.src.startsWith('blob:'))URL.revokeObjectURL(v.src);
  setExt(null);
  videoName=file.name;$('drop').style.display='none';msg('');$('info').textContent='';
  v.removeAttribute('src');v.load();
  try{
    if(IS_ELECTRON)await loadElectron(file,tok);
    else if(CAN_WASM)await loadWasm(file,tok);
    else v.src=URL.createObjectURL(file);
  }catch(e){
    busy(false);
    if(tok!==loadToken)return;
    if(e&&e.message==='已取消'){msg('已取消。');return}
    console.error(e);
    msg('处理视频时出错：'+esc(e&&e.message||e)+'<br>先按原样播放试试。');
    if(!v.currentSrc)v.src=URL.createObjectURL(file);
  }
  v.playbackRate=speeds[spIdx];
  if(!subName)msg(($('msg').innerHTML?$('msg').innerHTML+'<br>':'')+'再载入这一集对应的 .srt 字幕。');
}

async function loadElectron(file,tok){
  const N=window.native,p=N.pathFor(file);
  if(!p){v.src=URL.createObjectURL(file);return}
  if(!subName){const sc=await N.sidecarSub(p);if(sc)loadSubText(decodeText(sc.buf),sc.name,true)}
  busy('正在读取视频…');cancelFn=()=>N.cancel();
  let r=await N.prepare(p,{});
  if(tok!==loadToken)return;
  busy(false);
  trackInfo(r.plan,r.converted?(r.cached?'已用缓存的转换结果':'已转换为可播放格式'):'');
  await setSrcAndCheck(r.url);
  if(tok!==loadToken)return;
  if(r.plan.videoMaybe&&v.videoWidth===0){
    busy('这个视频是 HEVC 编码，电脑不能直接播放，正在转成 H.264…','只需转一次，之后会直接用转好的文件');cancelFn=()=>N.cancel();
    r=await N.prepare(p,{transcodeVideo:true});
    busy(false);
    await setSrcAndCheck(r.url);
  }
  if(!subName&&r.plan.sub){
    busy('正在提取视频里自带的英文字幕…');
    try{const t=await N.extractSub(p,r.plan.sub.n);loadSubText(t,file.name+' (内嵌字幕)',true)}catch(e){}
    busy(false);
  }
}

async function loadWasm(file,tok){
  busy('正在读取视频…','第一次打开需要几秒钟加载解码器');
  cancelFn=()=>{WasmMedia.cancel();loadToken++;busy(false);msg('已取消。');v.src=URL.createObjectURL(file)};
  let r;
  try{r=await WasmMedia.probe(file)}
  catch(e){busy(false);if(tok===loadToken){console.warn(e);v.src=URL.createObjectURL(file)}return}
  if(tok!==loadToken)return;
  const plan=r.plan,needAudio=!plan.audioOK||!plan.audioIsFirst,needSub=!subName&&!!plan.sub;
  const ck=file.name+'|'+file.size+'|'+file.lastModified+'|a'+(plan.audio?plan.audio.n:0);
  let audioBlob=needAudio?await WasmMedia.cacheGet(ck):null;
  if((needAudio&&!audioBlob)||needSub){
    const doAudio=needAudio&&!audioBlob;
    busy(doAudio?'正在把 '+plan.audio.codec.toUpperCase()+' 音轨转成手机能播的格式…':'正在提取视频里自带的英文字幕…',doAudio?'每集只需转一次，转好后会保存':'');
    const out=await WasmMedia.extract(file,r.info,{audio:doAudio?plan.audio:null,sub:needSub?plan.sub:null},p=>busyProgress(p,''));
    if(tok!==loadToken)return;
    if(out.audio){audioBlob=out.audio;await WasmMedia.cachePut(ck,audioBlob)}
    if(out.srt)loadSubText(out.srt,file.name+' (内嵌字幕)',true);
  }
  busy(false);
  trackInfo(plan,audioBlob?'音轨已转为 AAC':'');
  await setSrcAndCheck(URL.createObjectURL(file));
  if(audioBlob)setExt(URL.createObjectURL(audioBlob));
  if(plan.videoMaybe&&v.videoWidth===0)msg('这台设备不支持播放 HEVC (H.265) 视频画面，声音和跟读功能仍可使用。可以在电脑版里先转成 H.264 再拷到手机。');
}

function setSrcAndCheck(url){
  return new Promise(res=>{
    const done=()=>{v.removeEventListener('loadedmetadata',done);v.removeEventListener('error',done);clearTimeout(t);setTimeout(res,150)};
    v.addEventListener('loadedmetadata',done);v.addEventListener('error',done);
    const t=setTimeout(done,8000);
    v.src=url;
  });
}

v.addEventListener('error',()=>{
  if(!v.getAttribute('src'))return;
  msg(IS_ELECTRON||IS_APP?'这个视频格式无法播放。':'这个视频在浏览器里播不了，多半是音轨格式（AC3/DTS）不被支持。请使用电脑版或安卓版，会自动转换。');
});

function loadSubText(text,name,auto){
  const c=parseSub(text);
  if(!c.length){if(!auto)msg('这个字幕文件没解析出句子，请确认是 .srt 或 .vtt 格式。');return false}
  cues=c;subName=name;
  buildSegs();loadEp();cur=-1;render();
  if(ep.last>0&&ep.last<segs.length){cur=ep.last;markCur(true);msg('已回到上次学到的第 '+(cur+1)+' 句。')}
  else{markCur();msg(auto?'已自动载入字幕：'+esc(name):'')}
  return true;
}
async function loadSub(file){
  const buf=await file.arrayBuffer();
  loadSubText(decodeText(buf),file.name,false);
  if(!v.getAttribute('src'))msg('字幕已载入：'+esc(file.name)+'。再载入对应的视频。');
}

async function handleFiles(list){
  const fs=[...list];
  const subs=fs.filter(f=>/\.(srt|vtt|txt)$/i.test(f.name)),vids=fs.filter(f=>!/\.(srt|vtt|txt)$/i.test(f.name));
  // 换一集视频时清掉上一集的字幕（同时选了字幕或还没播过视频时保留）
  if(vids.length&&!subs.length&&v.getAttribute('src')){subName='';cues=[];segs=[];cur=-1;render();markCur()}
  for(const f of subs)await loadSub(f);
  if(vids.length)loadVideo(vids[0]);
}
$('fVideo').onchange=e=>{handleFiles(e.target.files);e.target.value=''};
$('fSub').onchange=e=>{handleFiles(e.target.files);e.target.value=''};
document.addEventListener('dragover',e=>e.preventDefault());
document.addEventListener('drop',e=>{e.preventDefault();handleFiles(e.dataTransfer.files)});

/* ---------- 菜单 ---------- */
$('bMenu').onclick=()=>$('menu').classList.toggle('show');
$('bClear').onclick=async()=>{
  if(IS_ELECTRON){const r=await window.native.clearCache();$('menuInfo').textContent='已清除 '+r.n+' 个文件，释放 '+(r.bytes/1048576).toFixed(0)+' MB'}
  else if(window.WasmMedia){await WasmMedia.cacheClear();$('menuInfo').textContent='已清除'}
};

/* ---------- 录音跟读 ---------- */
let rec=null,chunks=[],mineURL=null,mineAudio=new Audio(),stream=null;
async function toggleRec(){
  if(rec&&rec.state==='recording'){rec.stop();return}
  try{
    stream=stream||await navigator.mediaDevices.getUserMedia({audio:true});
    chunks=[];rec=new MediaRecorder(stream);
    rec.ondataavailable=e=>chunks.push(e.data);
    rec.onstop=()=>{if(mineURL)URL.revokeObjectURL(mineURL);mineURL=URL.createObjectURL(new Blob(chunks,{type:rec.mimeType}));mineAudio.src=mineURL;
      $('bRec').classList.remove('live');$('bRec').innerHTML='<span class="dot"></span>录音跟读';$('bMine').disabled=$('bCmp').disabled=false;$('recInfo').textContent='已录好，可对比';};
    v.pause();clearTimeout(gapTimer);mode='idle';
    rec.start();$('bRec').classList.add('live');$('bRec').textContent='■ 停止录音';$('recInfo').textContent='正在录音…';
  }catch(e){$('recInfo').textContent=IS_APP||IS_ELECTRON?'没有麦克风权限，请在系统设置里允许本应用使用麦克风。':'这里拿不到麦克风。'}
}
$('bRec').onclick=toggleRec;
$('bMine').onclick=()=>{v.pause();mineAudio.currentTime=0;mineAudio.play().catch(()=>{})};
$('bCmp').onclick=()=>{
  if(cur<0)return;const s=segs[cur];v.pause();clearTimeout(gapTimer);
  v.currentTime=Math.max(0,s.st-PAD);mode='cmp';v.play().catch(()=>{});
  const chk=()=>{if(mode!=='cmp')return;if(v.currentTime>=s.en+PAD){v.pause();mode='idle';mineAudio.currentTime=0;mineAudio.play().catch(()=>{})}else requestAnimationFrame(chk)};chk();
};
if(!window.MediaRecorder||!navigator.mediaDevices)$('recInfo').textContent='当前环境不支持录音';

/* ---------- 快捷键 ---------- */
document.addEventListener('keydown',e=>{
  if(e.target.matches('input,select,textarea'))return;
  const k=e.key.toLowerCase();
  if(k===' '){e.preventDefault();$('bPlay').click()}
  else if(k==='arrowleft'){e.preventDefault();$('bPrev').click()}
  else if(k==='arrowright'){e.preventDefault();$('bNext').click()}
  else if(k==='l')$('bLoop').click();
  else if(k==='s')$('bSlow').click();
  else if(k==='r')toggleRec();
  else if(k==='h'){$('oHide').checked=!$('oHide').checked;$('oHide').onchange()}
});
}

/* ===========================================================
   围住派蒙 · 游戏主逻辑
   依赖：core.js（寻路计算）、levels.js（关卡数据）

   玩法约定（照「游戏参考视频.mp4」逐帧还原）：
   - 点一下空地 = 放一块石头 = 走一步
   - 派蒙每次一定会走一步：走到六个邻格里「离最外圈最近」的那一格
   - 距离一样时按本关固定方向顺序裁决，同一局面永远走同一格
   - 她踩上真正的最外圈 = 从棋盘边缘跑掉了 = 失败
     （除 L08/L09 两关「薄环」形状外，其余 18 关一律判负）
   - 她六个邻格全被石头或棋盘边界堵死 = 被围住 = 胜利
     （只是「摸不到最外圈」不算赢，她还会继续在里头绕）
   =========================================================== */

(function () {
  'use strict';

  /* ---------- 小工具 ---------- */
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  const SQ3 = Math.sqrt(3);
  const R = 40;                  // 六边形半径（SVG 单位）
  const HEX_W = SQ3 * R;         // 六边形宽
  const HEX_H = 2 * R;           // 六边形高
  const STORE_KEY = 'weizhu-paimon-v2';
  const UNLOCK_ALL = false;  // 正式版：新设备从第1关、0星开始，通关后逐关解锁。
  const SOLUTIONS = {
    1:['2,4','1,6','3,4'],2:['5,1','4,4','6,1','6,3','6,2','5,4','4,2','5,2'],3:['1,7','0,6','-1,8','-2,7','-2,8','1,6','0,7'],
    4:['0,7','-2,5','-1,3','-2,6','-2,7','-2,8','0,5','0,4','0,6','-1,6'],5:['3,2','4,4','5,1','3,4','1,4','1,5','3,3','2,3'],
    6:['6,4','7,2','7,5','8,4','8,3','8,2','8,0','5,1','7,0','6,0','9,1','9,0','6,2','5,2','8,1','7,1'],
    7:['4,2','4,3','2,3','3,2','2,6','3,6','1,6','0,6','3,4','2,5'],8:['5,1','4,0','6,0','4,1'],9:['2,4','0,7','-1,6','1,6'],10:['5,3','4,3','4,2','6,3','6,2'],
    11:['4,4','5,3','5,2','2,4','1,5','3,3','5,1','3,2','3,4','4,3'],12:['1,3','0,4','1,1','0,2','-1,3','2,2','1,2'],13:['3,2','4,3','5,0','5,2','4,0','3,3','4,2'],
    14:['3,3','4,3','2,3','0,7','-1,6','-2,9','-1,9','0,6','-1,7'],15:['1,5','3,7','1,8','2,8','2,5','0,7','3,5','2,6'],16:['6,5','5,6','3,7','4,7','5,4','3,6','4,6'],
    17:['5,3','4,3','6,3','7,4','4,5','4,7','6,6','3,6','5,4','5,5'],18:['4,6','3,7','6,4','7,5','8,4','8,3','6,6','7,3','5,5','6,5'],19:['4,5','1,7','-1,6','-1,7','2,5','3,5','2,6','1,6'],20:['2,5','2,6','0,5','0,7','2,4','1,5']
  };

  /* ===========================================================
     一、六种方块场景（照参考视频的 20 张开局帧逐格仿制）
     视频里每关默认一种：蜂巢黄砖 / 花坛土块 / 凸点草坪 /
     星芒草块 / 冰块 / 砂岩块。
     左边「切换场景」可以给每一关单独换，换的只是方块样子和
     背景，关卡形状、规则、步数、星级都不受影响。
     =========================================================== */
  const TERRAINS = [
    {
      id: 'honey', name: '蜂巢黄砖', scene: '璃月山水', element: 'geo',
      vars: {
        '--tile-line': '#75551c', '--tile-side': '#c99125', '--tile-line-w': '2.55',
        '--tile-mark': 'rgba(255,244,180,.35)', '--tile-bevel': 'rgba(255,246,190,.72)',
        '--tile-inline': 'rgba(160,100,10,.32)'
      },
      accent: ['#ffe479', '#f0b12a', '#cf9220', '#6b4a12']
    },
    {
      id: 'bed', name: '花坛土块', scene: '璃月庭园', element: 'geo',
      vars: {
        '--tile-line': '#49301e', '--tile-side': '#654526', '--tile-line-w': '2.4',
        '--tile-mark': 'rgba(196,156,108,.42)', '--tile-bevel': 'rgba(255,236,200,.36)',
        '--tile-inline': 'rgba(0,0,0,0)'
      },
      accent: ['#dcae76', '#956739', '#5c3c1f', '#3a2412']
    },
    {
      id: 'lawn', name: '凸点草坪', scene: '蒙德原野', element: 'anemo',
      vars: {
        '--tile-line': '#557a2c', '--tile-side': '#70973b', '--tile-line-w': '2.35',
        '--tile-mark': 'rgba(255,255,255,.25)', '--tile-bevel': 'rgba(236,248,175,.6)',
        '--tile-inline': 'rgba(0,0,0,0)'
      },
      accent: ['#bfe267', '#8fbc38', '#6b972e', '#4f7a20']
    },
    {
      id: 'star', name: '星芒草块', scene: '须弥雨林', element: 'dendro',
      vars: {
        '--tile-line': '#46632a', '--tile-side': '#587c34', '--tile-line-w': '2.35',
        '--tile-mark': 'rgba(255,255,255,.25)', '--tile-bevel': 'rgba(220,240,165,.5)',
        '--tile-inline': 'rgba(215,235,160,.55)'
      },
      accent: ['#abd565', '#78a538', '#4d7a28', '#3c611e']
    },
    {
      id: 'ice', name: '冰块', scene: '龙脊雪山', element: 'cryo',
      vars: {
        '--tile-line': '#5f8db4', '--tile-side': '#6599c3', '--tile-line-w': '2.2',
        '--tile-mark': 'rgba(255,255,255,.45)', '--tile-bevel': 'rgba(255,255,255,.88)',
        '--tile-inline': 'rgba(0,0,0,0)'
      },
      accent: ['#f0f9ff', '#b2d5ef', '#5b93c7', '#3d6fa3']
    },
    {
      id: 'sand', name: '砂岩块', scene: '赤王沙漠', element: 'geo',
      vars: {
        '--tile-line': '#735e3d', '--tile-side': '#9b7d52', '--tile-line-w': '2.3',
        '--tile-mark': 'rgba(110,82,40,.35)', '--tile-bevel': 'rgba(255,246,220,.45)',
        '--tile-inline': 'rgba(0,0,0,0)'
      },
      accent: ['#e8d4a9', '#bda174', '#94764c', '#6b5433']
    }
  ];

  const terrainById = (id) => TERRAINS.find((t) => t.id === id) || TERRAINS[0];

  /* 换场景：<html data-kind="xxx"> 驱动方块描边 + 背景 CSS，变量驱动材质小件颜色 */
  function applyTerrain(id) {
    const t = terrainById(id);
    const root = document.documentElement;
    root.setAttribute('data-kind', t.id);
    Object.entries(t.vars).forEach(([k, v]) => root.style.setProperty(k, v));
    return t;
  }

  /* ---------- 存档 ---------- */
  function loadProgress() {
    const all = LEVELS.length;
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        return {
          stars: p.stars || {},
          scenes: p.scenes || {},
          unlocked: UNLOCK_ALL ? all : clamp(p.unlocked || 1, 1, all),
          last: clamp(p.last || 1, 1, all),
          sound: p.sound !== false,
          music: p.music !== false,
          musicMode: p.musicMode || 'auto',
          musicIndex: clamp(Number.isFinite(p.musicIndex) ? p.musicIndex : 0, 0, 2),
          musicVolume: clamp(Number.isFinite(p.musicVolume) ? p.musicVolume : 0.30, 0, 1),
          sfxVolume: clamp(Number.isFinite(p.sfxVolume) ? p.sfxVolume : 0.70, 0, 1),
          failStreak: p.failStreak || {},
          bestSteps: p.bestSteps || {},
          seenTutorial: !!p.seenTutorial,
          seenHowto: !!p.seenHowto
        };
      }
    } catch (e) { /* 存档坏了就当新的 */ }
    return { stars: {}, scenes: {}, bestSteps: {}, failStreak: {}, unlocked: UNLOCK_ALL ? all : 1, last: 1, sound: true, music: true, musicMode: 'auto', musicIndex: 0, musicVolume: 0.30, sfxVolume: 0.70, seenTutorial: false, seenHowto: false };
  }
  let progress = loadProgress();

  function saveProgress() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(progress)); } catch (e) {}
  }

  /* ---------- 音效（WebAudio 现场合成，不需要音频文件） ---------- */
  let actx = null;
  function audio() {
    if (!actx) {
      try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = false; }
    }
    return actx;
  }
  function tone(freq, dur, type, vol, toFreq, delay) {
    if (!progress.sound) return;
    const ctx = audio();
    if (!ctx) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type || 'sine';
    const at = ctx.currentTime + (delay || 0);
    o.frequency.setValueAtTime(freq, at);
    if (toFreq) o.frequency.exponentialRampToValueAtTime(toFreq, at + dur);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, (vol || 0.08) * progress.sfxVolume), at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(ctx.destination);
    o.start(at);
    o.stop(at + dur + 0.02);
  }
  function noiseBurst(dur, vol, filterFreq, delay) {
    if (!progress.sound) return;
    const ctx = audio();
    if (!ctx) return;
    const at = ctx.currentTime + (delay || 0);
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 2);
    const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    src.buffer = buffer; filter.type = 'lowpass'; filter.frequency.value = filterFreq || 900;
    gain.gain.setValueAtTime(Math.max(.0001, vol * progress.sfxVolume), at);
    gain.gain.exponentialRampToValueAtTime(.0001, at + dur);
    src.connect(filter).connect(gain).connect(ctx.destination); src.start(at); src.stop(at + dur);
  }
  const sfx = {
    ui: () => { tone(740,.07,'sine',.035,980); tone(1480,.05,'sine',.018,1720,.025); },
    confirm: () => { tone(392,.13,'triangle',.045,523); tone(784,.18,'sine',.025,1047,.055); },
    place: () => { tone(170,.16,'triangle',.08,92); tone(420,.08,'sine',.025,240,.025); noiseBurst(.13,.045,720); },
    step: () => { tone(610,.085,'sine',.045,790); tone(990,.07,'sine',.022,1180,.045); },
    bad: () => { tone(165,.15,'square',.035,82); noiseBurst(.10,.025,420); },
    tool: () => { tone(660,.11,'triangle',.045,990); tone(1320,.15,'sine',.025,1660,.045); },
    win: () => { [523,659,784,1047,1319].forEach((f,i)=>tone(f,.34,'triangle',.055,null,i*.09)); [1047,1319,1568].forEach((f,i)=>tone(f,.42,'sine',.025,null,.31+i*.055)); },
    lose: () => { [392,330,262,196].forEach((f,i)=>tone(f,.3,'triangle',.045,f*.72,i*.105)); noiseBurst(.32,.025,380,.18); }
  };

  /* ---------- 背景音乐（静态资源，可直接随 GitHub Pages 部署） ---------- */
  const PLAYLIST = [
    { title: '绵远的诀别', subtitle: 'A Distant Farewell', src: 'assets/audio/distant-farewell.mp3' },
    { title: '游步欣愉', subtitle: 'Gladsome Ramble', src: 'assets/audio/gladsome-ramble.mp3' },
    { title: '皎洁的笑颜', subtitle: 'Moonlike Smile', src: 'assets/audio/moonlike-smile.mp3' }
  ];
  const bgm = new Audio();
  bgm.preload = 'metadata';
  bgm.volume = progress.musicVolume;
  let musicUnlocked = false;
  let volumeAnim = 0;
  let trackChangeToken = 0;
  function fadeMusic(target, ms, done) {
    cancelAnimationFrame(volumeAnim);
    const from = bgm.volume, start = performance.now();
    const tick = (now) => {
      const p = Math.min(1, (now - start) / Math.max(1, ms));
      bgm.volume = clamp(from + (target - from) * p, 0, 1);
      if (p < 1) volumeAnim = requestAnimationFrame(tick);
      else if (done) done();
    };
    volumeAnim = requestAnimationFrame(tick);
  }

  function duckMusic(ms) {
    if (bgm.paused || !progress.music) return;
    const token = ++trackChangeToken;
    fadeMusic(Math.min(progress.musicVolume, 0.10), 180);
    setTimeout(() => { if (token === trackChangeToken && !bgm.paused) fadeMusic(progress.musicVolume, 420); }, ms || 1500);
  }

  function currentTrack() { return PLAYLIST[progress.musicIndex] || PLAYLIST[0]; }

  function loadTrack(index, autoplay) {
    const target = (index + PLAYLIST.length) % PLAYLIST.length;
    const token = ++trackChangeToken;
    const change = () => {
      if (token !== trackChangeToken) return;
      progress.musicIndex = target;
      const track = currentTrack();
      const nextSrc = new URL(track.src, location.href).href;
      if (bgm.src !== nextSrc) { bgm.src = track.src; bgm.load(); }
      saveProgress();
      updateMusicUi();
      if (autoplay && progress.music && musicUnlocked) playMusic();
      else bgm.volume = progress.musicVolume;
    };
    if (!bgm.paused && autoplay) fadeMusic(0, 260, change); else change();
  }

  function playMusic() {
    if (!progress.music || !musicUnlocked) { updateMusicUi(); return; }
    bgm.volume = 0;
    const p = bgm.play();
    if (p && p.catch) p.catch(() => updateMusicUi());
    if (p && p.then) p.then(() => fadeMusic(progress.musicVolume, 420)).catch(() => {});
    updateMusicUi();
  }

  function pauseMusic() { ++trackChangeToken; fadeMusic(0, 240, () => { bgm.pause(); bgm.volume = progress.musicVolume; updateMusicUi(); }); }

  function stepMusic(delta, fromEnded) {
    // 指定单曲播放结束时循环该曲；手动上一首/下一首仍允许换曲。
    if (fromEnded && progress.musicMode !== 'auto') { bgm.currentTime = 0; playMusic(); return; }
    const target = (progress.musicIndex + delta + PLAYLIST.length) % PLAYLIST.length;
    if (!fromEnded && progress.musicMode !== 'auto') progress.musicMode = String(target);
    loadTrack(target, true);
  }

  function updateMusicUi() {
    const track = currentTrack();
    const playing = progress.music && musicUnlocked && !bgm.paused;
    const now = $('#musicNow'), stateEl = $('#musicState'), toggle = $('#musicToggle'), player = $('#musicPlayer');
    if (now) now.textContent = track.title + ' · ' + track.subtitle;
    if (stateEl) stateEl.textContent = progress.music ? (playing ? '播放中' : '开') : '关';
    if (toggle) toggle.textContent = playing ? '暂停' : '播放';
    if (player) player.classList.toggle('is-playing', playing);
    if ($('#musicSelect')) $('#musicSelect').value = progress.musicMode;
    if ($('#musicVolume')) $('#musicVolume').value = Math.round(progress.musicVolume * 100);
    if ($('#musicVolumeText')) $('#musicVolumeText').textContent = Math.round(progress.musicVolume * 100) + '%';
    if ($('#sfxVolume')) $('#sfxVolume').value = Math.round(progress.sfxVolume * 100);
    if ($('#sfxVolumeText')) $('#sfxVolumeText').textContent = Math.round(progress.sfxVolume * 100) + '%';
    if ($('#titleMusicText')) $('#titleMusicText').textContent = progress.music ? '音乐开启' : '音乐关闭';
  }

  bgm.addEventListener('play', updateMusicUi);
  bgm.addEventListener('pause', updateMusicUi);
  bgm.addEventListener('ended', () => stepMusic(1, true));
  bgm.addEventListener('error', () => { if ($('#musicNow')) $('#musicNow').textContent = '音乐文件加载失败'; });
  // 飞行玩法使用独立的地区音乐；暴露最小接口，确保两套 BGM 不会同时播放。
  window.__mainMusic = {
    suspend() { ++trackChangeToken; cancelAnimationFrame(volumeAnim); bgm.pause(); bgm.volume = progress.musicVolume; updateMusicUi(); },
    resume() { if (progress.music && musicUnlocked) playMusic(); else updateMusicUi(); },
    get enabled() { return !!progress.music; },
    get volume() { return progress.musicVolume; }
  };

  // 浏览器禁止无交互自动发声：首次点击/触摸后立即从当前曲开始。
  document.addEventListener('pointerdown', (e) => {
    if (musicUnlocked) return;
    musicUnlocked = true;
    // 点播放器本身时把决定交给对应按钮，避免“首次点播放”被捕获阶段反向暂停。
    if (e.target.closest && e.target.closest('#musicPlayer, #btnTitleMusic')) { updateMusicUi(); return; }
    if (progress.music) playMusic(); else updateMusicUi();
  }, { once: true, capture: true });

  /* ---------- 全局状态 ---------- */
  let state = null;        // 当前这一局
  let busy = false;        // 动画中，先别点
  let entering = false;    // 关卡进场动画播放中
  let demoRunning = false; // 失败后播放三星最优路线时锁住玩家操作
  let demoPaused = false;
  let demoSpeed = 1;
  let demoToken = 0;
  let introTimer = null;
  let interacted = false;  // 玩家是否已经开始操作（用来决定要不要弹玩法说明）
  let pendingId = 1;       // 选关面板里高亮的那一关
  let titleActive = true;
  let winTimers = [];      // 胜利演出还没放完时重开一局，要把这些定时器全清掉
  function clearWinTimers() { winTimers.forEach(clearTimeout); winTimers = []; }
  function winLater(fn, ms) { winTimers.push(setTimeout(fn, ms)); }

  const el = {
    board: $('#board'),
    svg: $('#boardSvg'),
    cells: $('#cellsLayer'),
    paimon: $('#paimon'),
    bubble: $('#bubble'),
    stage: $('.stage'),
    toast: $('#toast')
  };

  function updateTitleUi() {
    const cleared = LEVELS.filter((lv) => (progress.stars[lv.id] || 0) > 0).length;
    const stars = Object.values(progress.stars).reduce((a, b) => a + Number(b || 0), 0);
    const last = clamp(progress.last || 1, 1, LEVELS.length);
    $('#titleCleared').textContent = cleared + ' / ' + LEVELS.length;
    $('#titleStars').textContent = stars + ' / ' + (LEVELS.length * 3) + ' ✦';
    $('#titleProgressBar').style.width = Math.round(stars / (LEVELS.length * 3) * 100) + '%';
    $('#titleContinueSub').textContent = cleared ? '继续第' + last + '关' : '从第1关开始';
    $('#titleMusicText').textContent = progress.music ? '音乐开启' : '音乐关闭';
  }
  function showTitle() {
    closeAllModals();
    titleActive = true;
    updateTitleUi();
    document.body.classList.add('title-open');
    $('#titleScreen').classList.add('is-visible');
  }
  function leaveTitle() {
    titleActive = false;
    document.body.classList.remove('title-open');
    $('#titleScreen').classList.remove('is-visible');
    setTimeout(() => layout(), 80);
  }

  /* ===========================================================
     二、把关卡数据变成画面
     =========================================================== */

  function hexPoints(r) {
    const w = SQ3 * r;
    const p = [
      [0, -r], [w / 2, -r / 2], [w / 2, r / 2],
      [0, r], [-w / 2, r / 2], [-w / 2, -r / 2]
    ];
    return p.map(([x, y]) => x.toFixed(2) + ',' + y.toFixed(2)).join(' ');
  }

  function cellCenter(q, r) {
    return { x: HEX_W * (q + r / 2), y: 1.5 * R * r };
  }

  /* 同一格每次画出来的颗粒位置都一样（用坐标做个伪随机） */
  function rngFor(q, r) {
    let h = ((q * 73856093) ^ (r * 19349663)) >>> 0;
    return () => { h = (h * 1664525 + 1013904223) >>> 0; return h / 4294967296; };
  }

  /* 材质颗粒：离中心 maxR 以内撒 n 颗，大小/位置固定 */
  function speckles(q, r, maxR, n) {
    const rnd = rngFor(q, r);
    let out = '';
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2;
      const rad = 5 + rnd() * (maxR - 5);
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad * 0.92;
      const rr = (1.1 + rnd() * 1.5).toFixed(1);
      out += `<circle class="speck" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${rr}"/>`;
    }
    return out;
  }

  /* 凸点草坪的小圆凸点：按六边形排布，只保留落在内面（半径 26.5）里的 */
  const LAWN_STUDS = (() => {
    const pts = [];
    for (let row = -2; row <= 2; row++) {
      const y = row * 12.2;
      const off = (row % 2 === 0) ? 0 : 6.6;
      for (let col = -2; col <= 2; col++) {
        const x = col * 13.2 + off;
        if (Math.abs(x) <= 22.9 && Math.abs(y) <= 26.5 - Math.abs(x) / SQ3) pts.push([x, y]);
      }
    }
    return pts;
  })();

  /* 每格顶面之上的材质细节（按方块种类不同；颜色走 CSS 变量 / defs 里的渐变） */
  function decoMarkup(kind, q, r) {
    let s = '';
    if (kind === 'honey') {
      /* 蜂巢黄砖：亮金面 + 倒角边 + 内圈细线 + 左上反光 */
      s += `<polygon class="k-bevel" points="${hexPoints(31.5)}"/>` +
           `<polygon class="k-inline" points="${hexPoints(29)}"/>` +
           `<ellipse cx="-11" cy="-15" rx="15" ry="8.5" transform="rotate(-24 -11 -15)" fill="rgba(255,255,255,.24)"/>`;
    } else if (kind === 'bed') {
      /* 花坛土块：木色宽框 + 深褐土壤内面 + 土粒 */
      s += `<polygon class="k-soil" points="${hexPoints(28.6)}" fill="url(#g-bed-soil)" stroke="rgba(28,16,7,.85)" stroke-width="2.2"/>` +
           speckles(q, r, 20, 4) +
           `<polygon class="k-bevel" points="${hexPoints(32.6)}"/>`;
    } else if (kind === 'lawn') {
      /* 凸点草坪：草绿面 + 13 颗带高光和投影的小圆凸点 */
      s += `<polygon class="k-bevel" points="${hexPoints(31.5)}"/>`;
      LAWN_STUDS.forEach(([x, y]) => {
        s += `<circle cx="${x.toFixed(1)}" cy="${(y + 1).toFixed(1)}" r="4.1" fill="rgba(72,105,22,.36)"/>` +
             `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.9" fill="url(#g-stud)"/>`;
      });
    } else if (kind === 'star') {
      /* 星芒草块：橄榄绿面 + 内圈六边形 + 六道浅绿星芒 + 中心亮点 */
      s += `<polygon class="k-bevel" points="${hexPoints(32)}"/>` +
           `<polygon class="k-inline" points="${hexPoints(28.4)}"/>`;
      for (let i = 0; i < 6; i++) {
        const a = (-90 + 60 * i) * Math.PI / 180;
        const x = Math.cos(a) * 27.5, y = Math.sin(a) * 27.5;
        s += `<line x1="${(x * 0.1).toFixed(2)}" y1="${(y * 0.1).toFixed(2)}" x2="${x.toFixed(2)}" y2="${y.toFixed(2)}" stroke="rgba(232,245,182,.9)" stroke-width="2.6" stroke-linecap="round"/>`;
      }
      s += `<circle r="2.6" fill="rgba(240,250,200,.92)"/>`;
    } else if (kind === 'ice') {
      /* 冰块：亮白倒角框 + 半透明内面 + 斜向白条纹 + 三道白色反光 */
      s += `<polygon class="k-face" points="${hexPoints(28.5)}" fill="url(#g-ice-in)" stroke="rgba(255,255,255,.7)" stroke-width="1.8"/>` +
           `<g clip-path="url(#clipInner)">` +
             `<polygon points="-34,12 -15,-20 -7,-20 -26,12" fill="rgba(255,255,255,.32)"/>` +
             `<polygon points="-10,26 13,-12 19,-12 -4,26" fill="rgba(255,255,255,.20)"/>` +
             `<polygon points="10,30 32,-6 37,-6 15,30" fill="rgba(255,255,255,.17)"/>` +
           `</g>` +
           `<polygon class="k-bevel" points="${hexPoints(32)}"/>` +
           `<path d="M-21 -15 l8 -5" class="glint"/>` +
           `<path d="M-8 -24 l6 -3" class="glint"/>` +
           `<path d="M15 12 l6 -9" class="glint" opacity=".75"/>`;
    } else if (kind === 'sand') {
      /* 砂岩块：卡其内面 + 两道柔和斜光 + 沙粒 */
      s += `<polygon class="k-face" points="${hexPoints(29)}" fill="url(#g-sand-in)" stroke="rgba(110,86,50,.5)" stroke-width="2"/>` +
           `<g clip-path="url(#clipInner)">` +
             `<polygon points="-32,9 -12,-23 -4,-23 -24,9" fill="rgba(255,250,230,.26)"/>` +
             `<polygon points="4,27 26,-6 31,-6 9,27" fill="rgba(255,250,230,.18)"/>` +
           `</g>` +
           `<polygon class="k-bevel" points="${hexPoints(32)}"/>` +
           speckles(q, r, 21, 4);
    }
    // 放下石头后盖在材质上的暗色遮罩（.cell.is-blocked 时显示）
    s += `<polygon class="shade" points="${hexPoints(R - 2)}"/>`;
    return s;
  }

  /* 六类场景各自的障碍物：切换场景时和地块一起更换。 */
  function obstacleMarkup(kind) {
    const shadow = `<ellipse cx="0" cy="14" rx="19" ry="6" fill="rgba(24,15,8,.3)"/>`;
    if (kind === 'honey') return shadow + `<path d="M-14-10h28l-3 23h-22Z" fill="#d99a2d" stroke="#6e4714" stroke-width="2.5"/><path d="M-17-10h34v6h-34Z" fill="#f0c04e" stroke="#6e4714" stroke-width="2.5"/><path d="M-5-14q5-7 10 0" fill="none" stroke="#725022" stroke-width="3"/>`;
    if (kind === 'bed') return shadow + `<path d="M-14-6h28l-4 20h-20Z" fill="#c9774b" stroke="#633923" stroke-width="2.5"/><path d="M-17-9h34v7h-34Z" fill="#e29a68" stroke="#633923" stroke-width="2.5"/><path d="M0-9v-15M0-18l-9-7M0-16l9-8" stroke="#4f8d43" stroke-width="4" stroke-linecap="round"/><circle cy="-25" r="6" fill="#f4a5bd"/>`;
    if (kind === 'lawn') return shadow + `<path d="M-13 13V-5M0 13V-12M13 13V-3" stroke="#75502e" stroke-width="6" stroke-linecap="round"/><g fill="#76b94f" stroke="#3f7e37" stroke-width="2"><circle cx="-13" cy="-7" r="10"/><circle cx="0" cy="-15" r="12"/><circle cx="13" cy="-5" r="10"/><circle cy="0" r="12"/></g>`;
    if (kind === 'star') return shadow + `<path d="M-15 13Q-10-5 0-11Q10-5 15 13Z" fill="#4d7f35" stroke="#294f2b" stroke-width="2.5"/><path d="M0-21V8M-10-11L10 2M10-11L-10 2" stroke="#d7ee86" stroke-width="3" stroke-linecap="round"/><circle cy="-9" r="4" fill="#fff2a1"/>`;
    if (kind === 'ice') return shadow + `<path d="M-15 12L-11-8-4-18 2-8 9-22 15-6 13 12Z" fill="#bfe6ff" stroke="#4f91c5" stroke-width="2.5"/><path d="M-7 5L-4-8M5 4L9-13" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".8"/>`;
    return shadow + `<path d="M-16 10Q-17-5-7-12Q2-18 12-9Q19-1 14 11Z" fill="#aa8253" stroke="#5d472f" stroke-width="2.5"/><path d="M-9-5Q-3-11 4-9" stroke="#ead5a6" stroke-width="3" fill="none" stroke-linecap="round"/>`;
  }

  function renderBoard() {
    const st = state;
    const kind = st.terrain;
    el.cells.innerHTML = '';

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const list = [];
    st.cells.forEach((k) => {
      const [q, r] = k.split(',').map(Number);
      const c = cellCenter(q, r);
      list.push({ k, q, r, x: c.x, y: c.y });
      minX = Math.min(minX, c.x - HEX_W / 2);
      maxX = Math.max(maxX, c.x + HEX_W / 2);
      minY = Math.min(minY, c.y - R);
      maxY = Math.max(maxY, c.y + R);
    });

    const pad = 30;
    const vb = {
      x: minX - pad, y: minY - pad,
      w: (maxX - minX) + pad * 2,
      h: (maxY - minY) + pad * 2
    };
    st.viewBox = vb;
    el.svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);

    const outer = hexPoints(R - 2);
    const inner = hexPoints(R - 12);

    /* 进场动画的时序：从最下面一排往最上面“长”出来，同一排里从左往右，
       再给每格加一点固定抖动（用坐标算伪随机，保证每次一样，不会闪） */
    let minRow = Infinity, maxRow = -Infinity, minColX = Infinity, maxColX = -Infinity;
    list.forEach((c) => {
      minRow = Math.min(minRow, c.r); maxRow = Math.max(maxRow, c.r);
      minColX = Math.min(minColX, c.x); maxColX = Math.max(maxColX, c.x);
    });
    const spanR = Math.max(1, maxRow - minRow), spanX = Math.max(1, maxColX - minColX);
    const jitterOf = (q, r) => {
      const s = Math.sin(q * 12.9898 + r * 78.233) * 43758.5453;
      return (s - Math.floor(s)) * INTRO.jitter;
    };

    const frag = document.createDocumentFragment();
    list.forEach((c) => {
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('class', 'cell');
      g.setAttribute('data-k', c.k);
      // 视频里所有地块长得一样，最外圈不画特殊标记；她踩上去就直接判负
      g.setAttribute('transform', `translate(${c.x.toFixed(2)} ${c.y.toFixed(2)})`);

      // 每一格的出场延迟
      const vy = (maxRow - c.r) / spanR;          // 最下面一排 = 0
      const vx = (c.x - minColX) / spanX;         // 最左边 = 0
      const d = (vy * 0.62 + vx * 0.30) * INTRO.spread + jitterOf(c.q, c.r);
      g.style.setProperty('--d', d.toFixed(3) + 's');

      g.innerHTML =
        // 出场用的包裹层：整格从地里“冒”出来
        `<g class="rise">` +
          `<ellipse class="tile-ground-shadow" cx="0" cy="18" rx="31" ry="11"/>` +
          `<polygon class="side-deep" points="${outer}" transform="translate(0 12)"/>` +
          // 侧面（往下偏一点，看起来有厚度）
          `<polygon class="side" points="${outer}" transform="translate(0 8)"/>` +
          // 顶面（渐变随方块种类）
          `<polygon class="hex" points="${outer}" fill="url(#g-${kind})"/>` +
          // 当前方块种类的材质细节（切换场景时由 refreshTileArt() 就地替换）
          `<g class="deco">${decoMarkup(kind, c.q, c.r)}</g>` +
          // 放下石头后的小石块（默认藏着）
          `<g class="rock">${obstacleMarkup(kind)}</g>` +
          // 落石瞬间的冲击波与细小尘点（只在 .pop 时播放）
          `<g class="place-fx" aria-hidden="true">` +
            `<circle class="place-ring" r="19"/>` +
            `<circle class="dust d1" cx="-14" cy="5" r="2.5"/>` +
            `<circle class="dust d2" cx="13" cy="7" r="2.1"/>` +
            `<circle class="dust d3" cx="1" cy="-13" r="1.8"/>` +
          `</g>` +
        `</g>` +
        // 冒出来瞬间的一层白光
        `<polygon class="flash" points="${hexPoints(R - 4)}"/>`;
      frag.appendChild(g);
    });
    el.cells.appendChild(frag);

    refreshBlocks();
    layout();
    playIntro();
  }

  /* ---------- 关卡进场：格子依次冒出来 ---------- */
  const INTRO = { spread: 0.92, jitter: 0.06, anim: 0.40 };

  function reduceMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function playIntro() {
    const cells = $$('.cell');
    if (!cells.length) return;
    if (reduceMotion()) { cells.forEach((g) => g.classList.add('is-in')); return; }

    entering = true;
    clearTimeout(introTimer);
    introTimer = setTimeout(() => { entering = false; }, 380);

    // 先让浏览器把“未出场”的初始样式刷上去，再切到 is-in 触发过渡
    requestAnimationFrame(() => requestAnimationFrame(() => {
      cells.forEach((g) => g.classList.add('is-in'));
    }));

    // 派蒙等棋盘铺得差不多了再落下来
    el.paimon.classList.remove('enter');
    void el.paimon.offsetWidth;
    setTimeout(() => {
      if (!state) return;
      el.paimon.classList.add('enter');
      // 落地动画放完就撤掉 enter，否则它会一直盖住平时的 idle 摇摆
      setTimeout(() => el.paimon.classList.remove('enter'), 520);
    }, (INTRO.spread * 0.62 + 0.10) * 1000);
  }

  function refreshBlocks() {
    const st = state;
    $$('.cell').forEach((g) => {
      g.classList.toggle('is-blocked', st.blocks.has(g.dataset.k));
    });
  }

  /* 切换场景时只把每格的材质细节换掉：不重建棋盘、不重放进场动画 */
  function refreshTileArt() {
    if (!state) return;
    const kind = state.terrain;
    $$('.cell').forEach((g) => {
      const [q, r] = g.dataset.k.split(',').map(Number);
      const box = g.querySelector('.rise > .deco');
      if (box) box.innerHTML = decoMarkup(kind, q, r);
      const hex = g.querySelector('.hex');
      if (hex) hex.setAttribute('fill', 'url(#g-' + kind + ')');
      const rock = g.querySelector('.rock');
      if (rock) rock.innerHTML = obstacleMarkup(kind);
    });
  }

  /* 让棋盘自适应窗口大小；派蒙用像素定位，所以每次尺寸变化都要重算 */
  function layout() {
    if (!state || !state.viewBox) return;
    const vb = state.viewBox;
    // getBoundingClientRect 含 padding，要减掉才是真正能用的区域
    const cs = getComputedStyle(el.stage);
    const rect = el.stage.getBoundingClientRect();
    const boxW = rect.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const boxH = rect.height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const s = Math.max(0.15, Math.min((boxW - 6) / vb.w, (boxH - 6) / vb.h, 1.82));
    el.board.style.width = (vb.w * s) + 'px';
    el.board.style.height = (vb.h * s) + 'px';
    state.scale = s;
    placePaimon(false);
  }

  /* 把派蒙放到格子中心 */
  function placePaimon(animate) {
    if (!state) return;
    const c = cellCenter(state.paimon.q, state.paimon.r);
    const vb = state.viewBox;
    const px = (c.x - vb.x) * state.scale;
    const py = (c.y - vb.y) * state.scale;
    if (!animate) el.paimon.style.transition = 'none';
    // 以格子「平边间距」HEX_W 为基准。两张素材本身四周有透明留白，
    // 所以放到 1.3 倍时角色实际只比格子略大一点，既能看清躲藏 / 被抓的表情，
    // 又始终以格子中心为锚点（transform: translate(-50%,-50%)）。
    const size = HEX_W * 1.3 * state.scale;
    el.paimon.style.transform = `translate(${px}px, ${py}px) translate(-50%, -50%)`;
    el.paimon.style.width = size + 'px';
    el.paimon.style.height = size + 'px';
    if (!animate) {
      void el.paimon.offsetWidth;   // 强制重排，让下一次位移有过渡
      el.paimon.style.transition = '';
    }
    el.bubble.style.left = px + 'px';
    el.bubble.style.top = (py - size * 0.58) + 'px';
  }

  /* 派蒙的两个形态（都由 _chk/make_paimon_art.py 从用户给的白底 JPG 加工而来）：
   *   paimon-hide.png   躲在两片叶子后面 —— 平时在棋盘上跑
   *   paimon-caught.png 委屈站着抹眼泪 —— 被围住的瞬间切换
   * 两张图叠在一起，只切 opacity；旋转到最窄的那一帧换脸，不会闪一下白。
   * 另外附一层白光和 6 颗星星，切换瞬间散开。 */
  function paimonArt() {
    return `
    <div class="hero-wrap">
      <img class="hero-img hero-hide" src="paimon-hide.png" alt="派蒙" draggable="false">
      <img class="hero-img hero-caught" src="paimon-caught.png" alt="" draggable="false">
      <i class="hero-flash"></i>
      <i class="spark sp1"></i><i class="spark sp2"></i><i class="spark sp3"></i>
      <i class="spark sp4"></i><i class="spark sp5"></i><i class="spark sp6"></i>
    </div>`;
  }

  /* ===========================================================
     三、开始一局
     =========================================================== */

  function startLevel(id) {
    const level = LEVELS.find((l) => l.id === id) || LEVELS[0];
    const parsed = Core.parseMap(level.map);
    // 真正的最外圈：从棋盘外面「灌水」求出来的那一圈，内部水洞不算出口
    const ring = Core.outerRing(parsed.cells);

    state = {
      level,
      terrain: progress.scenes[level.id] || level.terrain || 'honey',
      cells: parsed.cells,
      ring,
      // 只有 L08/L09 是例外：薄环形状，全判负下任何起点都无解
      strict: level.strict !== false,
      // 石头预算：放满这么多块她还能动，就判负（薄环关卡靠它补上「输」的可能）
      limit: level.limit || Infinity,
      prio: Core.priorityFor(level.seed || level.id),
      blocks: new Set(parsed.blocks),
      paimon: { q: parsed.start.q, r: parsed.start.r },
      paimonPrev: null,
      steps: 0,
      history: [],
      status: 'playing',
      viewBox: null,
      scale: 1
    };
    busy = false;
    $('#tutorial').classList.remove('show');
    clearHint();
    $('.bottom-bar').classList.remove('demo-ready');
    $('#btnHint').classList.toggle('demo-playing', demoRunning);
    $('#btnHint span').textContent = demoRunning ? '演示中' : '提示';
    $('#btnTrySelf').style.display = 'none';
    $('#winSub').textContent = '派蒙被困住啦，这下跑不掉了~';
    pendingId = level.id;
    progress.last = level.id;      // 记住这次玩到哪一关，下次打开直接进来
    saveProgress();

    clearWinTimers();
    applyTerrain(state.terrain);
    // 每局都从「躲在叶子后面」开始，清掉上一局可能残留的被抓形态与演出 class
    el.paimon.classList.remove('is-caught', 'is-spinning', 'is-settled', 'is-flash', 'is-escaping');
    el.paimon.innerHTML = paimonArt();
    el.bubble.classList.remove('show');
    renderBoard();
    updateHud();
    closeAllModals();

    setTimeout(() => showToast(level.tip), 320);
    sayText('嘿嘿，来抓我呀~');
    if (!demoRunning && level.id === 1 && progress.seenHowto && !progress.seenTutorial) {
      setTimeout(() => startTutorial(), 760);
    }
  }

  function updateHud() {
    const st = state;
    if (!st) return;
    $('#levelNo').textContent = st.level.id;
    const limit = st.limit || Infinity;
    // 步数同时也是石头数：显示成「已用/预算」，玩家能直接看出还剩多少机会
    const stepEl = $('#stepCount');
    const stepTxt = isFinite(limit) ? st.steps + '/' + limit : String(st.steps);
    if (stepEl.textContent !== stepTxt) {
      stepEl.textContent = stepTxt;
      stepEl.classList.remove('bump');
      void stepEl.offsetWidth;            // 重触发放石块时的数字弹跳
      stepEl.classList.add('bump');
    }
    $('#stepUnit').textContent = isFinite(limit) ? '块石头' : '步';
    const hardLine = Math.min(st.level.star2, st.level.star3);
    const easyLine = Math.max(st.level.star2, st.level.star3);
    $('#goal2Text').textContent = '≤ ' + easyLine + ' 块石头';
    $('#goal3Text').textContent = '≤ ' + hardLine + ' 块石头';

    $('#goal1').classList.toggle('done', st.status === 'win');
    $('#goal2').classList.toggle('done', st.status === 'win' && st.steps <= easyLine);
    $('#goal3').classList.toggle('done', st.status === 'win' && st.steps <= hardLine);

    $('#btnUndo').disabled = st.status !== 'playing' || demoRunning;
    $('#btnHint').disabled = demoRunning || st.status !== 'playing';
  }

  /* ===========================================================
     四、玩家操作
     =========================================================== */

  el.cells.addEventListener('click', (e) => {
    const g = e.target.closest('.cell');
    if (!g) return;
    onCellClick(g.dataset.k, g, false);
  });

  function onCellClick(k, g, fromDemo) {
    interacted = true;
    if (!state || busy || entering || state.status !== 'playing' || (demoRunning && !fromDemo)) return;
    const [q, r] = k.split(',').map(Number);

    if (state.paimon.q === q && state.paimon.r === r) { wobble(g); sfx.bad(); return; }
    if (state.blocks.has(k)) { wobble(g); sfx.bad(); return; }

    pushHistory();
    state.blocks.add(k);
    state.steps++;
    g.classList.add('is-blocked', 'pop');
    setTimeout(() => g.classList.remove('pop'), 320);
    sfx.place();
    updateHud();
    if ($('#tutorial').classList.contains('show') && tutorialIndex === 0) nextTutorialStep();

    // 判定顺序和走位规则保持一致：六个邻格全都走不了，才算被围住
    if (!Core.canMove(state.cells, state.blocks, state.paimon, state.prio)) {
      win();
      return;
    }
    // 最后一块石头放完她还能动 = 石头用完，还是没围住 —— 判负
    if (state.steps >= state.limit) {
      sayText('石头没啦~ 派蒙先走一步！');
      setTimeout(() => lose('budget'), 380);
      return;
    }
    movePaimon();
  }

  function wobble(g) {
    g.animate(
      [{ transform: 'translate(0,0)' }, { transform: 'translate(-4px,0)' }, { transform: 'translate(4px,0)' }, { transform: 'translate(0,0)' }],
      { duration: 220, easing: 'ease-in-out' }
    );
  }

  /* 派蒙行动：每放一块石头，她必定走一步。
   * BFS 算出每格「离最外圈还有几步」，她挑六个邻格里距离最小的那格；
   * 距离一样按本关固定方向顺序裁决，所以可以背板、不会随机乱飘。
   * 她一旦踏上最外圈，就是从棋盘边缘钻出去了 —— 直接判负。 */
  async function movePaimon() {
    const st = state;
    const nx = Core.nextStep(st.cells, st.blocks, st.ring, st.paimon, st.prio, null);
    if (!nx) return;                 // 理论上不会发生：没路走就是赢了

    busy = true;
    const from = st.paimon;
    st.paimonPrev = st.paimon;
    st.paimon = { q: nx.q, r: nx.r };
    const fromC = cellCenter(from.q, from.r);
    const toC = cellCenter(nx.q, nx.r);
    const lean = toC.x >= fromC.x ? 5 : -5;
    el.paimon.style.setProperty('--move-lean', lean + 'deg');
    el.paimon.style.setProperty('--move-recoil', (-lean * .25) + 'deg');
    placePaimon(true);
    hopPaimon();

    if (st.strict && st.ring.has(Core.key(nx.q, nx.r))) {
      sfx.bad();
      const g = el.cells.querySelector(`[data-k="${Core.key(nx.q, nx.r)}"]`);
      if (g) { g.classList.add('is-escape'); }
      el.paimon.classList.add('is-escaping');
      sayText('我先溜啦——');
      setTimeout(() => lose('edge'), 420);
      return;
    }

    sfx.step();
    await sleep(300);

    busy = false;
    if (Math.random() < 0.35) sayText(pickTaunt());
  }

  /* 迈一步时轻轻弹一下，静态贴图也有「在跑」的感觉 */
  function hopPaimon() {
    const wrap = el.paimon.querySelector('.hero-wrap');
    if (!wrap || reduceMotion()) return;
    wrap.classList.remove('is-hop');
    void wrap.offsetWidth;                 // 强制重排，让动画能重复触发
    wrap.classList.add('is-hop');
    setTimeout(() => wrap.classList.remove('is-hop'), 360);
  }

  function pickTaunt() {
    const arr = ['这边这边~', '派蒙要出去啦！', '诶嘿~', '抓不到我~',
                 '前面还有路！', '派蒙才不是应急食品！', '再走一步就到啦~'];
    return arr[Math.floor(Math.random() * arr.length)];
  }

  let sayTimer = null;
  function sayText(t) {
    el.bubble.textContent = t;
    el.bubble.classList.add('show');
    clearTimeout(sayTimer);
    sayTimer = setTimeout(() => el.bubble.classList.remove('show'), 1600);
  }

  /* ---------- 撤销 ---------- */
  function pushHistory() {
    state.history.push({
      blocks: Array.from(state.blocks),
      paimon: { ...state.paimon },
      paimonPrev: state.paimonPrev ? { ...state.paimonPrev } : null,
      steps: state.steps
    });
    if (state.history.length > 80) state.history.shift();
  }

  function restoreLastMove(fromLose) {
    if (!state || (!fromLose && busy) || !state.history.length) {
      showToast('没有可以撤销的啦');
      return false;
    }
    const h = state.history.pop();
    busy = false;
    state.status = 'playing';
    state.loseReason = null;
    $('.bottom-bar').classList.remove('demo-ready');
    $('#btnHint span').textContent = '提示';
    state.blocks = new Set(h.blocks);
    state.paimon = { ...h.paimon };
    state.paimonPrev = h.paimonPrev ? { ...h.paimonPrev } : null;
    state.steps = h.steps;
    $$('.cell.is-escape').forEach((g) => g.classList.remove('is-escape'));
    el.paimon.classList.remove('is-escaping');
    refreshBlocks();
    placePaimon(true);
    updateHud();
    sfx.tool();
    return true;
  }

  $('#btnUndo').addEventListener('click', () => {
    if (!state || state.status !== 'playing' || !restoreLastMove(false)) return;
  });

  function clearHint() { $$('.cell.is-hint').forEach((g) => g.classList.remove('is-hint')); }
  function hintStep(silent) {
    if (!state || state.status !== 'playing') return;
    clearHint();
    const seq = SOLUTIONS[state.level.id] || [];
    let k = seq[state.steps];
    const pk = Core.key(state.paimon.q, state.paimon.r);
    if (!k || state.blocks.has(k) || k === pk) k = Array.from(state.cells).find((x) => !state.blocks.has(x) && x !== pk);
    const g = k && el.cells.querySelector('[data-k="' + k + '"]');
    if (!g) return showToast('当前没有可提示的位置');
    g.classList.add('is-hint');
    if (!silent) showToast('推荐在闪光位置放下障碍');
    setTimeout(clearHint, 4200);
  }
  async function playBestDemo() {
    if (!state || state.status !== 'lose' || demoRunning) return;
    const levelId = state.level.id;
    const seq = SOLUTIONS[levelId] || [];
    if (!seq.length) return showToast('这一关暂时没有演示路线');

    demoRunning = true;
    demoPaused = false;
    demoSpeed = 1;
    const token = ++demoToken;
    $('.bottom-bar').classList.remove('demo-ready');
    $('#btnHint').classList.add('demo-playing');
    $('#btnHint span').textContent = '演示中';
    $('#btnHint').disabled = true;
    $('#demoControls').classList.add('show');
    $('#demoPause').textContent = '暂停';
    $('#demoSpeed').textContent = '1×';
    $('#demoProgress').textContent = '共 ' + seq.length + ' 步';
    closeModal('#modalLose');
    startLevel(levelId);
    showToast('三星最佳走法 · 共 ' + seq.length + ' 步');

    await sleep(reduceMotion() ? 430 : 760);
    try {
      for (let i = 0; i < seq.length; i++) {
        while (demoPaused && token === demoToken) await sleep(80);
        if (token !== demoToken || !state || state.level.id !== levelId || state.status !== 'playing') break;
        const k = seq[i];
        const g = el.cells.querySelector('[data-k="' + k + '"]');
        if (!g) throw new Error('演示目标不存在：' + k);
        clearHint();
        g.classList.add('is-hint', 'is-demo-step');
        $('#demoProgress').textContent = '第 ' + (i + 1) + ' / ' + seq.length + ' 步';
        showToast('三星演示 ' + (i + 1) + ' / ' + seq.length);
        await sleep((reduceMotion() ? 180 : 560) / demoSpeed);
        while (demoPaused && token === demoToken) await sleep(80);
        if (token !== demoToken) break;
        g.classList.remove('is-hint', 'is-demo-step');
        onCellClick(k, g, true);
        while (busy && state && state.status === 'playing') await sleep(45);
        await sleep((reduceMotion() ? 90 : 260) / demoSpeed);
      }
    } catch (error) {
      console.error(error);
      showToast('演示未能继续，请重新挑战');
    } finally {
      clearHint();
      if (token !== demoToken) return;
      demoRunning = false;
      demoPaused = false;
      $('#demoControls').classList.remove('show');
      $('#btnHint').classList.remove('demo-playing');
      $('#btnHint span').textContent = '提示';
      updateHud();
    }
  }
  $('#btnHint').addEventListener('click', () => {
    if (state && state.status === 'lose') playBestDemo();
    else hintStep(false);
  });
  $('#demoPause').addEventListener('click', () => {
    if (!demoRunning) return;
    demoPaused = !demoPaused;
    $('#demoPause').textContent = demoPaused ? '继续' : '暂停';
    $('#demoProgress').textContent = demoPaused ? '已暂停' : $('#demoProgress').textContent;
  });
  $('#demoSpeed').addEventListener('click', () => {
    demoSpeed = demoSpeed === 1 ? 2 : 1;
    $('#demoSpeed').textContent = demoSpeed + '×';
  });
  $('#demoExit').addEventListener('click', () => {
    if (!demoRunning || !state) return;
    const levelId = state.level.id;
    ++demoToken;
    demoRunning = false;
    demoPaused = false;
    clearHint();
    $('#demoControls').classList.remove('show');
    $('#btnHint').classList.remove('demo-playing');
    $('#btnHint span').textContent = '提示';
    startLevel(levelId);
    showToast('已退出演示，现在由你挑战');
  });

  function toggleLevelCard() {
    const card = $('#levelCard');
    const open = card.classList.toggle('is-open');
    $('#levelCardToggle').setAttribute('aria-expanded', String(open));
  }
  $('#levelCardToggle').addEventListener('click', toggleLevelCard);
  $('#levelCardToggle').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleLevelCard(); }
  });

  const TUTORIAL_STEPS = [
    ['放下障碍物', '点击闪光的地块放下障碍，派蒙随后会移动一步。'],
    ['观察派蒙移动', '每放下一个障碍，派蒙都会朝最外圈移动一格。提前堵住她的去路！'],
    ['围住六个方向', '让派蒙周围六个方向都无法通行即可获胜。需要帮助时，点左下角“提示”。']
  ];
  let tutorialIndex = 0;
  let replayTutorialRequested = false;
  function clearTutorialFocus() {
    clearHint();
    el.paimon.classList.remove('tutorial-focus');
    $$('.cell.is-tutorial-ring').forEach((g) => g.classList.remove('is-tutorial-ring'));
  }
  function renderTutorialStep() {
    clearTutorialFocus();
    const item = TUTORIAL_STEPS[tutorialIndex];
    $('#tutorialStep').textContent = (tutorialIndex + 1) + ' / ' + TUTORIAL_STEPS.length;
    $('#tutorialTitle').textContent = item[0];
    $('#tutorialText').textContent = item[1];
    $('#btnTutorialNext').textContent = tutorialIndex === TUTORIAL_STEPS.length - 1 ? '开始挑战' : '下一步';
    if (tutorialIndex === 0) hintStep(true);
    if (tutorialIndex === 1) el.paimon.classList.add('tutorial-focus');
    if (tutorialIndex === 2 && state) {
      NEIGHBORS.forEach(([dq, dr]) => {
        const g = el.cells.querySelector('[data-k="' + Core.key(state.paimon.q + dq, state.paimon.r + dr) + '"]');
        if (g) g.classList.add('is-tutorial-ring');
      });
    }
  }
  function startTutorial(force) {
    if (!state || state.level.id !== 1 || (!force && progress.seenTutorial)) return;
    tutorialIndex = 0;
    $('#tutorial').classList.add('show');
    renderTutorialStep();
  }
  function finishTutorial() {
    $('#tutorial').classList.remove('show');
    clearTutorialFocus();
    progress.seenTutorial = true;
    replayTutorialRequested = false;
    saveProgress();
  }
  function nextTutorialStep() {
    if (!$('#tutorial').classList.contains('show')) return;
    if (tutorialIndex >= TUTORIAL_STEPS.length - 1) return finishTutorial();
    tutorialIndex++;
    renderTutorialStep();
  }
  $('#btnTutorialNext').addEventListener('click', nextTutorialStep);
  $('#btnTutorialSkip').addEventListener('click', finishTutorial);

  /* ===========================================================
     五、胜负
     =========================================================== */

  /* 胜利演出时间轴（旋转 → 换形态 → 等 1 秒 → 弹窗）：
   *     0ms        定住局面、气泡改口、身边格子一圈圈亮
   *   0~720ms      派蒙原地转一圈，中途缩到最小再弹回来
   *   360ms        转到最窄那一瞬切成「被抓住了」，白光 + 星星散开
   *   720ms        落地弹一下，之后是委屈发抖的待机动作
   *   720+1000ms   才弹出获胜弹窗（换完形态整整等 1 秒）
   */
  const WIN_SPIN = 720, WIN_SWAP = 360, WIN_HOLD = 1000;
  const NEIGHBORS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

  /* 被围住的那一格和它周围 6 格依次亮一圈，像一道收口的波纹 */
  function cheerCells() {
    const p = state.paimon;
    [[0, 0]].concat(NEIGHBORS).forEach((d, i) => {
      const g = el.cells.querySelector(`[data-k="${Core.key(p.q + d[0], p.r + d[1])}"]`);
      if (!g) return;
      g.style.setProperty('--cheer-d', (i * 0.07).toFixed(2) + 's');
      g.classList.add('is-cheer');
      winLater(() => g.classList.remove('is-cheer'), 1200);
    });
  }

  function win() {
    const st = state;
    st.demoResult = demoRunning;
    st.status = 'win';
    busy = false;
    clearWinTimers();
    updateHud();
    sfx.win();
    sayText('诶？！被、被抓住了……');

    // 三星线比二星线更紧：levels.js 里 star3 恒小于 star2，
    // 这里仍按「紧的当三星、松的当二星」取，避免个别关卡写反
    const hardLine = Math.min(st.level.star2, st.level.star3);
    const easyLine = Math.max(st.level.star2, st.level.star3);
    let stars = 1;
    if (st.steps <= easyLine) stars = 2;
    if (st.steps <= hardLine) stars = 3;

    const id = st.level.id;
    if (!demoRunning) {
      progress.stars[id] = Math.max(progress.stars[id] || 0, stars);
      progress.bestSteps[id] = Math.min(progress.bestSteps[id] || Infinity, st.steps);
      progress.unlocked = clamp(Math.max(progress.unlocked, id + 1), 1, LEVELS.length);
      progress.failStreak[id] = 0;
      saveProgress();
    } else {
      $('#winSub').textContent = '系统已演示三星路线，本次不计入个人成绩。';
      $('#btnTrySelf').style.display = '';
      $('#btnNext').style.display = 'none';
      $('#demoControls').classList.remove('show');
    }
    duckMusic(1700);

    $('#winLevel').textContent = id;
    $('#winSteps').textContent = st.steps;
    $('#winBest').textContent = st.level.best;
    $$('#winStars svg').forEach((s, i) => s.classList.toggle('on', i < stars));

    const total = Object.values(progress.stars).reduce((a, b) => a + b, 0);
    const max = LEVELS.length * 3;
    $('#starTotal').textContent = total + '/' + max;
    setTimeout(() => { $('#starBar').style.width = (total / max * 100) + '%'; }, 120);

    $('#btnNext').style.display = !st.demoResult && id < LEVELS.length ? '' : 'none';

    // ---- 演出 ----
    el.paimon.classList.remove('is-caught', 'is-settled', 'is-flash');
    if (reduceMotion()) {
      el.paimon.classList.add('is-caught');       // 减少动态偏好：直接换形态，仍等 1 秒
      winLater(() => openModal('#modalWin'), WIN_HOLD);
      return;
    }

    el.paimon.classList.add('is-spinning');
    cheerCells();

    // 转到最窄的一帧换脸：两张图叠着只切透明度，白光正好盖住切换瞬间
    winLater(() => {
      el.paimon.classList.add('is-caught', 'is-flash');
      winLater(() => el.paimon.classList.remove('is-flash'), 460);
    }, WIN_SWAP);

    // 旋转结束 -> 弹一下 + 委屈发抖
    winLater(() => {
      el.paimon.classList.remove('is-spinning');
      el.paimon.classList.add('is-settled');
    }, WIN_SPIN);

    winLater(() => openModal('#modalWin'), WIN_SPIN + WIN_HOLD);
  }

  /* 失败界面：两种原因分开说清楚，别让玩家不知道自己怎么输的
   *   edge   = 踩上最外圈，从缺口钻出去了
   *   budget = 石头放完了，她六个方向还能走 */
  function lose(reason) {
    const st = state;
    st.status = 'lose';
    busy = false;
    st.loseReason = reason === 'budget' ? 'budget' : 'edge';
    progress.failStreak[st.level.id] = (progress.failStreak[st.level.id] || 0) + 1;
    saveProgress();
    updateHud();
    sfx.lose();
    duckMusic(1500);
    const isBudget = reason === 'budget';
    $('#loseReason').textContent = isBudget
      ? '石头用完了，派蒙还没被困住——她跑掉了！'
      : '派蒙从边缘溜出去了……再试一次吧！';
    $('#loseSteps').textContent = st.steps + (isFinite(st.limit) ? ' / ' + st.limit : '');
    $('#btnUndoLose').disabled = !st.history.length;
    $('.bottom-bar').classList.add('demo-ready');
    $('#btnHint').disabled = false;
    $('#btnHint span').textContent = '三星演示';
    if (progress.failStreak[st.level.id] >= 2) setTimeout(() => showToast('连续失败两次，三星最佳走法已解锁'), 520);
    setTimeout(() => { if (state === st && st.status === 'lose') openModal('#modalLose'); }, 260);
  }

  /* ===========================================================
     六、界面：弹窗 / 选关 / 地貌 / 设置
     =========================================================== */

  function openModal(sel) {
    if (sel !== '#modalHowto') interacted = true;
    closeAllModals(sel);
    $(sel).classList.add('show');
  }
  function closeModal(sel) { $(sel).classList.remove('show'); }
  function closeAllModals(except) {
    $$('.modal').forEach((m) => { if ('#' + m.id !== except) m.classList.remove('show'); });
  }
  $$('.modal').forEach((m) => {
    m.addEventListener('click', (e) => { if (e.target === m) m.classList.remove('show'); });
  });

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), 2400);
  }

  /* ---------- 选关：20 个六边形按钮 ----------
     animate=true 时给网格挂 .anim，打开面板时 20 个格子会依次弹出；
     面板内重新选关（renderLevels(false)）不重放，避免整盘闪一下。 */
  function renderLevels(animate) {
    const grid = $('#levelGrid');
    grid.innerHTML = '';
    grid.classList.toggle('anim', !!animate);
    LEVELS.forEach((lv, idx) => {
      const locked = lv.id > progress.unlocked;
      const stars = progress.stars[lv.id] || 0;
      const box = document.createElement('div');
      box.className = 'level-item' +
        (locked ? ' locked' : '') +
        (!locked && lv.id === pendingId ? ' current' : '');
      box.style.setProperty('--i', idx);
      box.innerHTML = locked
        ? `<svg class="lock" viewBox="0 0 24 24" fill="none" stroke="#b6ab95" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10" width="16" height="10" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>`
        : `${lv.id}<div class="mini-stars">${[0, 1, 2].map((i) =>
            `<svg class="${i < stars ? 'on' : ''}" viewBox="0 0 24 24"><use href="#i-star"/></svg>`).join('')}</div>`;
      if (!locked) box.addEventListener('click', () => { pendingId = lv.id; renderLevels(false); });
      grid.appendChild(box);
    });
    $('#btnStartLevel').disabled = pendingId > progress.unlocked;
    const cleared = LEVELS.filter((lv) => (progress.stars[lv.id] || 0) > 0).length;
    const totalStars = Object.values(progress.stars).reduce((a, b) => a + Number(b || 0), 0);
    if ($('#summaryCleared')) $('#summaryCleared').textContent = cleared + ' / ' + LEVELS.length;
    if ($('#summaryStars')) $('#summaryStars').textContent = totalStars + ' / ' + (LEVELS.length * 3);
    if ($('#summaryBar')) $('#summaryBar').style.width = Math.round(totalStars / (LEVELS.length * 3) * 100) + '%';
    renderLevelPreview();
  }

  function difficultyFor(lv) {
    if (lv.best <= 5) return ['简单', 'easy'];
    if (lv.best <= 8) return ['普通', 'normal'];
    if (lv.best <= 11) return ['困难', 'hard'];
    return ['挑战', 'expert'];
  }
  function renderLevelPreview() {
    const lv = LEVELS.find((x) => x.id === pendingId) || LEVELS[0];
    const d = difficultyFor(lv), best = progress.bestSteps[lv.id];
    $('#levelPreview').innerHTML = '<span class="difficulty ' + d[1] + '">' + d[0] + '</span><b>第 ' + lv.id + ' 关 · ' + lv.name + '</b><span>理论最优 ' + lv.best + ' 步</span><span>个人最好 ' + (best ? best + ' 步' : '暂无') + '</span>';
  }

  $('#btnLevels').addEventListener('click', () => { if (state) pendingId = state.level.id; renderLevels(true); openModal('#modalLevels'); });
  $('#btnExit').addEventListener('click', showTitle);
  $('#btnStartLevel').addEventListener('click', () => { if (pendingId <= progress.unlocked) startLevel(pendingId); });
  $('#btnBackLevels').addEventListener('click', () => { renderLevels(true); openModal('#modalLevels'); });

  /* ---------- 切换场景（方块种类，按关卡记住） ----------
     选关卡的场景格子是 20 个六边形按钮；这里换成 6 种方块缩略图。
     缩略图复用棋盘同一套 decoMarkup() + defs 渐变，所以和棋盘上长得一样。 */
  /* 切换面板里的方块缩略图：纯色 + 内联属性手画。
     原因：弹窗带毛玻璃（backdrop-filter），Chromium 下里面的渐变 / clip-path
     等 url(#…) 引用会失效（实测变黑），所以缩略图不引用任何 defs，
     颜色/造型和棋盘上的对应材质保持一致。 */
  function kindSwatch(t) {
    const mid = t.accent[1], side = t.accent[2], line = t.accent[3];
    let d = '';
    if (t.id === 'honey') {
      d = `<polygon points="${hexPoints(31.5)}" fill="none" stroke="rgba(255,246,190,.72)" stroke-width="2.2" stroke-linejoin="round"/>` +
          `<polygon points="${hexPoints(29)}" fill="none" stroke="rgba(160,100,10,.32)" stroke-width="1.8" stroke-linejoin="round"/>` +
          `<ellipse cx="-11" cy="-15" rx="15" ry="8.5" transform="rotate(-24 -11 -15)" fill="rgba(255,255,255,.24)"/>`;
    } else if (t.id === 'bed') {
      d = `<polygon points="${hexPoints(28.6)}" fill="#523925" stroke="rgba(28,16,7,.85)" stroke-width="2.2" stroke-linejoin="round"/>` +
          `<circle cx="-8" cy="-6" r="1.8" fill="rgba(196,156,108,.55)"/><circle cx="7" cy="5" r="1.6" fill="rgba(196,156,108,.5)"/><circle cx="10" cy="-9" r="1.4" fill="rgba(196,156,108,.45)"/>` +
          `<polygon points="${hexPoints(32.6)}" fill="none" stroke="rgba(255,236,200,.36)" stroke-width="2.2" stroke-linejoin="round"/>`;
    } else if (t.id === 'lawn') {
      d = `<polygon points="${hexPoints(31.5)}" fill="none" stroke="rgba(236,248,175,.6)" stroke-width="2.2" stroke-linejoin="round"/>`;
      LAWN_STUDS.forEach(([x, y]) => {
        d += `<circle cx="${x.toFixed(1)}" cy="${(y + 1).toFixed(1)}" r="4.1" fill="rgba(72,105,22,.36)"/>` +
             `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.9" fill="#c3e067"/>` +
             `<circle cx="${(x - 1.1).toFixed(1)}" cy="${(y - 1.2).toFixed(1)}" r="1.4" fill="rgba(255,255,235,.75)"/>`;
      });
    } else if (t.id === 'star') {
      d = `<polygon points="${hexPoints(32)}" fill="none" stroke="rgba(220,240,165,.5)" stroke-width="2.2" stroke-linejoin="round"/>` +
          `<polygon points="${hexPoints(28.4)}" fill="none" stroke="rgba(215,235,160,.55)" stroke-width="1.8" stroke-linejoin="round"/>`;
      for (let i = 0; i < 6; i++) {
        const a = (-90 + 60 * i) * Math.PI / 180;
        const x = Math.cos(a) * 27.5, y = Math.sin(a) * 27.5;
        d += `<line x1="${(x * 0.1).toFixed(2)}" y1="${(y * 0.1).toFixed(2)}" x2="${x.toFixed(2)}" y2="${y.toFixed(2)}" stroke="rgba(232,245,182,.9)" stroke-width="2.6" stroke-linecap="round"/>`;
      }
      d += `<circle r="2.6" fill="rgba(240,250,200,.92)"/>`;
    } else if (t.id === 'ice') {
      d = `<polygon points="${hexPoints(28.5)}" fill="#cfe6fa" stroke="rgba(255,255,255,.7)" stroke-width="1.8" stroke-linejoin="round"/>` +
          `<polygon points="-20,8 -9,-10 -4,-10 -15,8" fill="rgba(255,255,255,.52)"/>` +
          `<polygon points="-6,14 5,-4 9,-4 -2,14" fill="rgba(255,255,255,.36)"/>` +
          `<polygon points="${hexPoints(32)}" fill="none" stroke="rgba(255,255,255,.88)" stroke-width="2.2" stroke-linejoin="round"/>` +
          `<path d="M-21 -15 l8 -5" fill="none" stroke="rgba(255,255,255,.95)" stroke-width="3.2" stroke-linecap="round"/>` +
          `<path d="M-8 -24 l6 -3" fill="none" stroke="rgba(255,255,255,.9)" stroke-width="3" stroke-linecap="round"/>`;
    } else if (t.id === 'sand') {
      d = `<polygon points="${hexPoints(29)}" fill="#d2ba8a" stroke="rgba(110,86,50,.5)" stroke-width="2" stroke-linejoin="round"/>` +
          `<polygon points="-22,7 -9,-11 -4,-11 -17,7" fill="rgba(255,250,230,.34)"/>` +
          `<polygon points="5,20 19,-4 23,-4 9,20" fill="rgba(255,250,230,.24)"/>` +
          `<polygon points="${hexPoints(32)}" fill="none" stroke="rgba(255,246,220,.45)" stroke-width="2.2" stroke-linejoin="round"/>` +
          `<circle cx="-8" cy="-6" r="1.6" fill="rgba(110,82,40,.42)"/><circle cx="7" cy="6" r="1.5" fill="rgba(110,82,40,.36)"/>`;
    }
    return `<svg class="tile-swatch" viewBox="-43 -41 86 95" aria-hidden="true">` +
      `<polygon points="${hexPoints(R - 2)}" transform="translate(0 8)" fill="${side}" stroke="${line}" stroke-width="2.4" stroke-linejoin="round"/>` +
      `<polygon points="${hexPoints(R - 2)}" fill="${mid}" stroke="${line}" stroke-width="3" stroke-linejoin="round"/>` +
      `<polygon points="0,-36 31,-18 20,-5 0,-17 -20,-5 -31,-18" fill="rgba(255,255,255,.16)"/>` +
      d +
      `</svg>`;
  }

  function renderTerrains() {
    const box = $('#terrainGrid');
    box.innerHTML = '';
    TERRAINS.forEach((t) => {
      const item = document.createElement('div');
      item.className = 'terrain-item' + (state && state.terrain === t.id ? ' active' : '');
      item.dataset.kind = t.id;
      item.title = t.name + ' · ' + t.scene;
      item.innerHTML = `<div class="swatch">${kindSwatch(t)}<img class="terrain-element" src="assets/genshin/icons/${t.element}.svg" alt=""></div>` +
        `<div class="name">${t.name}</div><div class="scene-name">${t.scene}</div>`;
      item.addEventListener('click', () => switchTerrain(t.id));
      box.appendChild(item);
    });
  }

  /* 给当前关换方块/场景：立即生效 + 写入本关存档（每关各记各的） */
  let terrainSwitching = false;
  function animateTerrainChange(applyChange) {
    if (terrainSwitching) return;
    terrainSwitching = true;
    closeModal('#modalTerrain');
    const scene = $('#scene');
    const change = () => {
      applyChange();
      scene.classList.remove('scene-switch');
      void scene.offsetWidth;
      scene.classList.add('scene-switch');
      const cells = $$('.cell');
      cells.forEach((g, i) => {
        g.style.setProperty('--fall-d', ((i % 9) * 0.035 + Math.floor(i / 9) * 0.018).toFixed(3) + 's');
        g.classList.remove('terrain-fall');
      });
      void el.cells.getBoundingClientRect();
      cells.forEach((g) => g.classList.add('terrain-fall'));
      setTimeout(() => {
        scene.classList.remove('scene-switch');
        cells.forEach((g) => g.classList.remove('terrain-fall'));
        terrainSwitching = false;
      }, reduceMotion() ? 80 : 1050);
    };
    setTimeout(change, reduceMotion() ? 0 : 90);
  }

  function switchTerrain(id) {
    if (!state || terrainSwitching) return;
    const t = terrainById(id);
    if (state.terrain === t.id) return closeModal('#modalTerrain');
    animateTerrainChange(() => {
      state.terrain = t.id;
      progress.scenes[state.level.id] = t.id;
      saveProgress();
      applyTerrain(t.id);
      refreshTileArt();
      renderTerrains();
      sfx.tool();
      showToast('场景：' + t.name + ' · ' + t.scene);
    });
  }

  function resetTerrain() {
    if (!state || terrainSwitching) return;
    const t = terrainById(state.level.terrain || 'honey');
    if (state.terrain === t.id) return closeModal('#modalTerrain');
    animateTerrainChange(() => {
      delete progress.scenes[state.level.id];
      saveProgress();
      state.terrain = t.id;
      applyTerrain(t.id);
      refreshTileArt();
      renderTerrains();
      sfx.tool();
      showToast('已恢复本关默认：' + t.name + ' · ' + t.scene);
    });
  }

  $('#btnTerrain').addEventListener('click', () => { renderTerrains(); openModal('#modalTerrain'); });
  $('#btnCloseTerrain').addEventListener('click', () => closeModal('#modalTerrain'));
  $('#btnTerrainReset').addEventListener('click', resetTerrain);

  /* ---------- 设置 ---------- */
  $('#btnSettings').addEventListener('click', () => openModal('#modalSettings'));
  $('#btnCloseSettings').addEventListener('click', () => closeModal('#modalSettings'));
  $('#btnMusic').addEventListener('click', () => { updateMusicUi(); openModal('#modalMusic'); });
  $('#btnCloseMusic').addEventListener('click', () => closeModal('#modalMusic'));

  $('#rowSound').addEventListener('click', () => {
    progress.sound = !progress.sound;
    $('#soundState').textContent = progress.sound ? '开' : '关';
    saveProgress();
    sfx.tool();
  });

  $('#musicToggle').addEventListener('click', () => {
    musicUnlocked = true;
    if (progress.music && !bgm.paused) {
      progress.music = false;
      pauseMusic();
    } else {
      progress.music = true;
      playMusic();
    }
    saveProgress();
    updateMusicUi();
  });
  $('#musicPrev').addEventListener('click', () => { musicUnlocked = true; progress.music = true; stepMusic(-1, false); });
  $('#musicNext').addEventListener('click', () => { musicUnlocked = true; progress.music = true; stepMusic(1, false); });
  $('#musicSelect').addEventListener('change', (e) => {
    musicUnlocked = true;
    progress.musicMode = e.target.value;
    progress.music = true;
    if (progress.musicMode === 'auto') loadTrack(progress.musicIndex, true);
    else loadTrack(Number(progress.musicMode), true);
    saveProgress();
  });
  $('#musicVolume').addEventListener('input', (e) => {
    progress.musicVolume = clamp(Number(e.target.value) / 100, 0, 1);
    if (!bgm.paused) bgm.volume = progress.musicVolume;
    $('#musicVolumeText').textContent = e.target.value + '%';
    saveProgress();
  });
  $('#sfxVolume').addEventListener('input', (e) => {
    progress.sfxVolume = clamp(Number(e.target.value) / 100, 0, 1);
    $('#sfxVolumeText').textContent = e.target.value + '%';
    saveProgress();
  });
  $('#sfxVolume').addEventListener('change', () => sfx.tool());

  $('#rowHowto').addEventListener('click', () => {
    replayTutorialRequested = true;
    $('#btnStartGame').textContent = '知道了';
    openModal('#modalHowto');
  });

  $('#rowReset').addEventListener('click', () => {
    if (!confirm('确定要清空所有关卡星数吗？')) return;
    progress = {
      stars: {}, scenes: {}, bestSteps: {}, failStreak: {}, unlocked: UNLOCK_ALL ? LEVELS.length : 1, last: 1,
      sound: progress.sound, music: progress.music, musicMode: progress.musicMode, musicIndex: progress.musicIndex,
      musicVolume: progress.musicVolume, sfxVolume: progress.sfxVolume,
      seenTutorial: false, seenHowto: true
    };
    saveProgress();
    startLevel(1);
    showToast('进度已重置');
  });

  $('#btnStartGame').addEventListener('click', () => {
    progress.seenHowto = true;
    saveProgress();
    closeModal('#modalHowto');
    if (state && state.level.id === 1 && (replayTutorialRequested || !progress.seenTutorial)) {
      setTimeout(() => startTutorial(true), 180);
    }
  });
  $('#modalHowto').addEventListener('click', (e) => {
    if (e.target.id === 'modalHowto') { progress.seenHowto = true; saveProgress(); }
  });

  /* ---------- 胜负弹窗按钮 ---------- */
  $('#btnNext').addEventListener('click', () => {
    if (state.level.id >= LEVELS.length) {
      closeModal('#modalWin');
      showFinale();
      return;
    }
    startLevel(state.level.id + 1);
  });
  $('#btnReplay').addEventListener('click', () => startLevel(state.level.id));
  $('#btnTrySelf').addEventListener('click', () => startLevel(state.level.id));
  $('#btnRetry').addEventListener('click', () => startLevel(state.level.id));
  $('#btnUndoLose').addEventListener('click', () => {
    if (restoreLastMove(true)) {
      closeModal('#modalLose');
      showToast('已撤回最后一步，换个位置试试');
    }
  });

  function showFinale() {
    const stars = Object.values(progress.stars).reduce((a, b) => a + Number(b || 0), 0);
    $('#finaleStars').textContent = stars;
    $('#finaleComment').textContent = stars >= 60
      ? '满星完成！你已经掌握了派蒙每一次逃跑的路线。'
      : stars >= 45
        ? '表现非常出色！再优化几步，就能收集全部星星。'
        : '所有关卡均已通关，接下来向更少石头和满星发起挑战吧！';
    openModal('#modalFinale');
  }
  $('#btnFinaleLevels').addEventListener('click', () => {
    pendingId = state ? state.level.id : LEVELS.length;
    renderLevels(true);
    openModal('#modalLevels');
  });
  $('#btnFinaleReplay').addEventListener('click', () => startLevel(LEVELS.length));

  /* ---------- 标题主菜单 ---------- */
  $('#btnTitleContinue').addEventListener('click', () => {
    sfx.confirm();
    leaveTitle();
    if (!progress.seenHowto) setTimeout(() => openModal('#modalHowto'), 420);
  });
  $('#btnTitleHowto').addEventListener('click', () => {
    sfx.ui();
    leaveTitle();
    setTimeout(() => openModal('#modalHowto'), 260);
  });
  $('#btnTitleMusic').addEventListener('click', () => {
    musicUnlocked = true;
    progress.music = !progress.music;
    if (progress.music) { sfx.confirm(); playMusic(); }
    else pauseMusic();
    saveProgress(); updateMusicUi(); updateTitleUi();
  });
  document.addEventListener('click', (e) => {
    const button = e.target.closest && e.target.closest('button');
    if (!button || button.id === 'btnTitleContinue' || button.id === 'btnTitleMusic' || button.id === 'btnTitleHowto') return;
    if (!button.disabled) sfx.ui();
  }, true);

  /* ===========================================================
     七、启动
     =========================================================== */

  window.addEventListener('resize', () => layout());

  function boot() {
    $('#soundState').textContent = progress.sound ? '开' : '关';
    loadTrack(progress.musicIndex, false);
    updateMusicUi();
    // 全解锁时不能拿 unlocked 当起点（那会是最后一关），改成「上次玩到的关」
    const startId = UNLOCK_ALL
      ? clamp(progress.last || 1, 1, LEVELS.length)
      : clamp(progress.unlocked, 1, LEVELS.length);
    startLevel(startId);
    showTitle();
    const bootBar = $('#bootBar');
    if (bootBar) bootBar.style.width = '100%';
    setTimeout(() => {
      const screen = $('#bootScreen');
      if (screen) {
        screen.classList.add('is-done');
        setTimeout(() => screen.remove(), 520);
      }
    }, 360);

    // 首次玩法说明改由标题页“继续冒险”触发，避免打开网页即被弹窗遮挡。
  }

  // 方便调试和自动化测试
  window.__game = {
    get state() { return state; },
    get progress() { return progress; },
    get pendingId() { return pendingId; },
    startLevel,
    renderLevels,
    playBestDemo,
    kinds: TERRAINS.map((t) => t.id),
    setTerrain: (id) => switchTerrain(id)
  };

  boot();
})();

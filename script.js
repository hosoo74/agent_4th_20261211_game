(() => {
  'use strict';

  /* ================= 설정 ================= */
  const W = 960, H = 540;                  // 논리 해상도 (16:9 가로형)
  const SKY_H = H * 0.10;                  // 상단 10% = 하늘
  const GROUND_H = H * 0.10;               // 하단 10% = 땅
  const FEET_Y = H - 6;                    // 사람 발 위치
  const MAX_HEARTS = 3;
  const MISS_COST = 0.5;                   // 돌멩이 1개 놓치면 하트 반 개
  const SPAWN_MIN = 1, SPAWN_MAX = 10;     // 낙하 간격(초)
  const MAX_IN_FLIGHT = 3;                 // 공중에 동시에 떠 있을 수 있는 최대 개수
  const SPEED_VAR_MAX = 2;                 // 돌멩이별 낙하 속도 배율: 1.0 ~ 2.0
  const WING_CHANCE = 0.15;                // 낙하 아이템 중 날개가 나올 확률
  const MAX_WINGS = 5;                     // 날개 최대 개수
  const WING_BONUS = 0.10;                 // 날개 1개당 이동속도 +10%
  const WING_R = 18;
  const MAX_BOUNCES = 2;                   // 양동이 테두리에 맞고 튕길 수 있는 최대 횟수 (튕긴 뒤 다시 받으면 점수 인정)
  const BOUNCE_VX = 80, BOUNCE_VY = -210;  // 튕길 때 옆으로/위로 나가는 속도
  const REACH_SAFETY = 0.8;                // 떨어지는 위치는 "걸어서 닿을 수 있는 거리"의 80% 안쪽으로 제한

  // 돌멩이 10단계: 지름 16~70px, 점수 10~100점
  const LEVELS = Array.from({ length: 10 }, (_, i) => ({
    level: i + 1,
    d: 16 + i * 6,
    r: (16 + i * 6) / 2,
    pts: (i + 1) * 10,
  }));

  // 양동이(머리 위). 이동 속도는 이전 560의 절반(50% 느리게)
  const BUCKET = { topW: 100, botW: 74, h: 36, innerHalf: 44, tolerance: 8, speed: 280 };
  const CAM_PITCH = 0.26;                          // 카메라가 내려다보는 각도
  const BASE_UP = 82;                              // 양동이 바닥 높이(발 기준) — 팔을 길게 뻗어 머리 위로 띄워서 듦
  const BUCKET_BOTTOM = FEET_Y - BASE_UP * Math.cos(CAM_PITCH);
  const RIM_Y = FEET_Y - (BASE_UP + BUCKET.h) * Math.cos(CAM_PITCH);   // 양동이 입구(받는 높이)
  const CATCH_TIME = 0.16;                 // 양동이 안으로 빨려 들어가 사라지는 시간

  /* ================= 요소 ================= */
  const $ = id => document.getElementById(id);
  const canvas = $('game'), ctx = canvas.getContext('2d');
  const hud = $('hud'), scoreEl = $('score'), bestEl = $('best');
  const heartsEl = $('hearts'), statusEl = $('status'), msgEl = $('message');
  const wingsEl = $('wings'), speedEl = $('speed'), soundBtn = $('btn-sound');
  const overlay = $('overlay'), ovTitle = $('ov-title'), ovText = $('ov-text'), ovBtn = $('ov-btn');

  (function fitCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  })();

  // 화면 크기 자동 맞춤: 실제 보이는 높이(주소창 제외)를 재서 16:9 게임 화면을 남는 공간에 꽉 채움
  const appEl = document.querySelector ? document.querySelector('.app') : null;
  const wrapEl = document.querySelector ? document.querySelector('.stage-wrap') : null;
  const stageEl = document.querySelector ? document.querySelector('.stage') : null;
  function fitStage() {
    if (!appEl || !wrapEl || !stageEl) return;
    appEl.style.height = window.innerHeight + 'px';
    const w = wrapEl.clientWidth, h = wrapEl.clientHeight;
    if (!w || !h) return;
    const size = Math.floor(Math.min(w, (h * 16) / 9));
    stageEl.style.width = size + 'px';
    stageEl.style.height = Math.floor((size * 9) / 16) + 'px';
  }
  window.addEventListener('resize', fitStage);
  window.addEventListener('orientationchange', () => setTimeout(fitStage, 200));
  if (window.visualViewport) window.visualViewport.addEventListener('resize', fitStage);
  if (typeof ResizeObserver !== 'undefined' && wrapEl) new ResizeObserver(fitStage).observe(wrapEl);
  fitStage();

  // 점수표
  const legend = $('legend');
  LEVELS.forEach(L => {
    const item = document.createElement('div');
    item.className = 'legend-item';
    const rock = document.createElement('div');
    rock.className = 'legend-rock';
    const s = Math.round(L.d * 0.55);
    rock.style.width = rock.style.height = s + 'px';
    const t = document.createElement('span');
    t.textContent = L.pts + '점';
    item.append(rock, t);
    legend.appendChild(item);
  });

  /* ================= 사운드 (WebAudio 합성, 파일 없음) ================= */
  const Snd = {
    ctx: null, master: null, sfx: null, bgm: null, bassF: null, noiseBuf: null,
    muted: localStorage.getItem('rockCatchMuted') === '1',
    init() {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const c = this.ctx = new AC();
      this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : 1; this.master.connect(c.destination);
      this.sfx = c.createGain(); this.sfx.gain.value = 0.9; this.sfx.connect(this.master);
      this.bgm = c.createGain(); this.bgm.gain.value = 0.22; this.bgm.connect(this.master);
      this.bassF = c.createBiquadFilter(); this.bassF.type = 'lowpass'; this.bassF.frequency.value = 700;
      this.bassF.connect(this.bgm);
      const len = c.sampleRate;
      this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    },
    setMuted(m) {
      this.muted = m;
      localStorage.setItem('rockCatchMuted', m ? '1' : '0');
      if (this.master) this.master.gain.value = m ? 0 : 1;
      soundBtn.textContent = m ? '🔇' : '🔊';
      soundBtn.setAttribute('aria-pressed', String(m));
    },
  };

  function tone(dest, t, f0, dur, type, vol, f1) {
    const c = Snd.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + dur + 0.03);
  }

  function noiseHit(dest, t, dur, ftype, f0, f1, vol, q) {
    const c = Snd.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = Snd.noiseBuf; s.loop = true;
    f.type = ftype; f.Q.value = q || 1;
    f.frequency.setValueAtTime(f0, t);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.03);
  }

  const mf = m => 440 * Math.pow(2, (m - 69) / 12);

  // 떨어지는 소리: 휘파람처럼 음이 내려가는 소리 + 바람 소리
  function startWhistle(it) {
    if (!Snd.ctx) return;
    const c = Snd.ctx, t = c.currentTime;
    const dur = Math.max(0.3, fallTime(it.m, FEET_Y));   // 낙하 예상 시간
    const wing = it.kind === 'wing';
    const f0 = wing ? 1500 : 1300 - it.L.level * 70;
    const vol = wing ? 0.02 : 0.02 + it.L.level * 0.0025;

    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.1);
    let out = g;
    if (c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, (it.x / W) * 2 - 1));
      g.connect(p); p.connect(Snd.sfx);
    } else g.connect(Snd.sfx);

    const o = c.createOscillator();
    o.type = wing ? 'triangle' : 'sine';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.4, t + dur);
    o.connect(g); o.start(t); o.stop(t + dur + 0.2);

    const n = c.createBufferSource(), nf = c.createBiquadFilter(), ng = c.createGain();
    n.buffer = Snd.noiseBuf; n.loop = true;
    nf.type = 'bandpass'; nf.Q.value = 2;
    nf.frequency.setValueAtTime(f0 * 0.7, t);
    nf.frequency.exponentialRampToValueAtTime(f0 * 0.3, t + dur);
    ng.gain.value = 0.5;
    n.connect(nf); nf.connect(ng); ng.connect(out);
    n.start(t, Math.random() * 0.5); n.stop(t + dur + 0.2);

    it.snd = { g, o, n };
  }

  function stopWhistle(it) {
    if (!it.snd || !Snd.ctx) { it.snd = null; return; }
    const t = Snd.ctx.currentTime, s = it.snd;
    try {
      s.g.gain.cancelScheduledValues(t);
      s.g.gain.setValueAtTime(Math.max(s.g.gain.value, 0.0001), t);
      s.g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
      s.o.stop(t + 0.08); s.n.stop(t + 0.08);
    } catch (e) { /* 이미 종료됨 */ }
    it.snd = null;
  }

  const sfx = {
    catchRock(level) {
      if (!Snd.ctx) return; const t = Snd.ctx.currentTime, f = 900 - level * 45;
      tone(Snd.sfx, t, f, 0.12, 'triangle', 0.35, f * 0.8);
      tone(Snd.sfx, t + 0.06, f * 1.5, 0.14, 'triangle', 0.25);
    },
    wing() {
      if (!Snd.ctx) return; const t = Snd.ctx.currentTime;
      [523, 659, 784, 1047].forEach((f, i) => tone(Snd.sfx, t + i * 0.06, f, 0.16, 'triangle', 0.3));
    },
    explode(level) {
      if (!Snd.ctx) return; const t = Snd.ctx.currentTime, v = 0.35 + level * 0.05;
      noiseHit(Snd.sfx, t, 0.35 + level * 0.02, 'lowpass', 2400, 160, v, 0.7);
      tone(Snd.sfx, t, 150, 0.25, 'sine', v, 40);
    },
    tink() {
      if (!Snd.ctx) return; const t = Snd.ctx.currentTime;
      tone(Snd.sfx, t, 1400, 0.09, 'square', 0.18, 900);
      noiseHit(Snd.sfx, t, 0.06, 'highpass', 4000, 0, 0.2, 0.7);
    },
    puff() {
      if (!Snd.ctx) return; const t = Snd.ctx.currentTime;
      noiseHit(Snd.sfx, t, 0.2, 'highpass', 3000, 6000, 0.12, 0.7);
    },
    lose() {
      if (!Snd.ctx) return; const t = Snd.ctx.currentTime;
      tone(Snd.sfx, t + 0.05, 330, 0.28, 'triangle', 0.25, 160);
    },
    over() {
      if (!Snd.ctx) return; const t = Snd.ctx.currentTime;
      [392, 330, 262, 196].forEach((f, i) => tone(Snd.sfx, t + i * 0.2, f, 0.3, 'square', 0.16));
    },
    start() {
      if (!Snd.ctx) return; const t = Snd.ctx.currentTime;
      [392, 523, 659].forEach((f, i) => tone(Snd.sfx, t + i * 0.07, f, 0.12, 'square', 0.12));
    },
  };

  // 배경음악: 빠른 템포(152 BPM)의 8비트풍 루프 (Am - F - C - G)
  const STEP = 60 / 152 / 4;
  const CH = [
    { root: 45, t: [57, 60, 64] },
    { root: 41, t: [53, 57, 60] },
    { root: 48, t: [55, 60, 64] },
    { root: 43, t: [55, 59, 62] },
  ];
  const BASS = { 0: 0, 2: 12, 3: 0, 6: 12, 8: 0, 10: 12, 11: 0, 14: 7 };
  const LEAD = [0, 1, 2, 1, 0, 1, 2, 3, 0, 1, 2, 1, 2, 3, 2, 1];

  const Music = {
    timer: null, step: 0, nextTime: 0,
    start() {
      if (!Snd.ctx) return;
      this.stop();
      this.step = 0;
      this.nextTime = Snd.ctx.currentTime + 0.1;
      this.timer = setInterval(() => this.tick(), 25);
    },
    stop() { if (this.timer) clearInterval(this.timer); this.timer = null; },
    tick() {
      const c = Snd.ctx;
      if (this.nextTime < c.currentTime - 0.1) this.nextTime = c.currentTime + 0.05; // 지연 보정
      while (this.nextTime < c.currentTime + 0.15) {
        this.play(this.step, this.nextTime);
        this.nextTime += STEP;
        this.step = (this.step + 1) % 64;
      }
    },
    play(step, t) {
      const ch = CH[(step >> 4) & 3], s = step & 15;
      if (s % 4 === 0) tone(Snd.bgm, t, 150, 0.14, 'sine', 1.0, 42);                      // 킥
      if (s === 4 || s === 12) noiseHit(Snd.bgm, t, 0.1, 'highpass', 1800, 0, 0.5, 0.7);   // 스네어
      if (s % 2 === 0) noiseHit(Snd.bgm, t, s % 4 === 2 ? 0.07 : 0.03, 'highpass', 7000, 0, 0.16, 0.7); // 하이햇
      if (s in BASS) tone(Snd.bassF, t, mf(ch.root + BASS[s]), STEP * 1.8, 'sawtooth', 0.5);
      const li = LEAD[s];
      const note = li === 3 ? ch.t[0] + 24 : ch.t[li] + 12;
      tone(Snd.bgm, t, mf(note), STEP * 1.1, 'square', 0.13);
    },
  };

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (state === 'playing') setPaused(true);            // 탭을 벗어나면 자동 일시정지
      else if (Snd.ctx) Snd.ctx.suspend();
    } else if (Snd.ctx && !paused) Snd.ctx.resume();
  });

  // 폰·태블릿을 세로로 들면 안내문이 덮이므로 게임을 자동으로 일시정지
  if (window.matchMedia) {
    const portrait = window.matchMedia('(orientation: portrait) and (pointer: coarse)');
    const onTurn = () => { if (portrait.matches && state === 'playing') setPaused(true); };
    if (portrait.addEventListener) portrait.addEventListener('change', onTurn); else if (portrait.addListener) portrait.addListener(onTurn);
  }

  soundBtn.addEventListener('click', () => { Snd.init(); Snd.setMuted(!Snd.muted); });
  Snd.setMuted(Snd.muted);

  /* ================= 상태 ================= */
  let state = 'ready';        // ready | playing | over
  let paused = false;
  let score, hearts, caught, missed, wings, spawnIn, flash, shake, shakeAmp;
  let items, popups, particles, clouds;
  let charYaw = 0, faceDir = 1, idleT = 0, stride = 0, animT = 0;   // 3D 캐릭터 방향/걸음 애니메이션
  let best = Number(localStorage.getItem('rockCatchBest') || 0);
  bestEl.textContent = best;

  const bucket = { x: W / 2, phase: 0, moving: false };
  const keys = { left: false, right: false };
  let joyAxis = 0;                         // 가상 조이스틱 값 (-1 = 왼쪽 끝, +1 = 오른쪽 끝)
  let msgTimer = 0;

  const moveSpeed = () => BUCKET.speed * (1 + WING_BONUS * wings);

  function makeClouds() {
    clouds = [];
    for (let i = 0; i < 6; i++) {
      clouds.push({
        x: (W / 6) * i + Math.random() * 80,
        y: 14 + Math.random() * 14,
        s: 0.8 + Math.random() * 0.5,
        v: 14 + Math.random() * 26,
      });
    }
  }

  function reset() {
    if (items) items.forEach(stopWhistle);
    score = 0; hearts = MAX_HEARTS; caught = 0; missed = 0; wings = 0;
    spawnIn = 1.2; flash = 0; shake = 0; shakeAmp = 0;
    items = []; popups = []; particles = [];
    bucket.x = W / 2;
    charYaw = 0; faceDir = 1; idleT = 0; stride = 0; animT = 0;
    updateHud();
    setMessage('', '');
  }

  /* ================= HUD ================= */
  const fmtHearts = h => (Number.isInteger(h) ? String(h) : h.toFixed(1));

  function updateHud() {
    scoreEl.textContent = score;
    const spans = heartsEl.children;
    for (let i = 0; i < MAX_HEARTS; i++) {
      const v = hearts - i;
      spans[i].className = 'heart ' + (v >= 1 ? 'full' : v >= 0.5 ? 'half' : 'empty');
    }
    heartsEl.setAttribute('aria-label', '하트 ' + fmtHearts(hearts) + '개');

    const ws = wingsEl.children;
    for (let i = 0; i < ws.length; i++) ws[i].className = 'wing' + (i < wings ? ' on' : '');
    wingsEl.setAttribute('aria-label', '날개 ' + wings + '개');
    speedEl.textContent = wings
      ? '이동속도 +' + Math.round(wings * WING_BONUS * 100) + '%' + (wings >= MAX_WINGS ? ' (MAX)' : '')
      : '이동속도 기본';

    let level, text;
    if (paused) { level = 'pause'; text = '일시정지 · 하트 ' + fmtHearts(hearts) + '개'; }
    else if (state === 'over' || hearts <= 0) { level = 'over'; text = '게임 종료 · 하트 0개'; }
    else if (hearts >= 2.5) { level = 'ok'; text = '안전 · 하트 ' + fmtHearts(hearts) + '개'; }
    else if (hearts >= 1.5) { level = 'warn'; text = '주의 · 하트 ' + fmtHearts(hearts) + '개'; }
    else if (hearts >= 1)   { level = 'danger'; text = '위험 · 하트 ' + fmtHearts(hearts) + '개'; }
    else                    { level = 'critical'; text = '마지막 반 개! · 하트 0.5개'; }
    hud.dataset.level = level;
    statusEl.textContent = text;
  }

  function setMessage(text, kind) {
    msgEl.textContent = text;
    msgEl.className = 'message' + (text ? ' show ' + kind : '');
    msgTimer = text ? 1.2 : 0;
  }

  /* ================= 낙하물 ================= */
  // y = m·(140t + 80t²) 로 거리 D만큼 내려오는 데 걸리는 시간
  const fallTime = (m, D) => (-140 * m + Math.sqrt((140 * m) ** 2 + 320 * m * D)) / (160 * m);

  // 이미 떨어지는 물체가 양동이 입구에 닿기까지 남은 시간
  function timeToRim(it) {
    const dist = RIM_Y - it.r - it.y;
    if (dist <= 0) return 0;
    const a = it.m * it.vy;
    return (-a + Math.sqrt(a * a + 320 * it.m * dist)) / (160 * it.m);
  }

  // 사람이 "지금 걷는 속도로 도착할 수 있는" 위치만 고른다.
  // 1) 지금 위치에서 낙하 시간 안에 걸어갈 수 있는 거리 안쪽
  // 2) 이미 떨어지는 다른 물체와 둘 다 받을 수 있는 시간 여유가 있는 곳
  function pickX(r, m) {
    const speed = moveSpeed() * REACH_SAFETY;
    const tn = fallTime(m, RIM_Y);
    const reach = Math.max(70, speed * tn);
    const lo = Math.max(r + 4, bucket.x - reach), hi = Math.min(W - r - 4, bucket.x + reach);
    const flying = items.filter(o => o.st === 'fall').map(o => ({ x: o.x, t: timeToRim(o) }));
    const cloudX = clouds.map(c => c.x + 22 * c.s).filter(cx => cx >= lo && cx <= hi);
    let best = lo, bestMargin = -Infinity;
    for (let i = 0; i < 40; i++) {
      let x = cloudX.length && i < 25
        ? cloudX[Math.floor(Math.random() * cloudX.length)] + (Math.random() - 0.5) * 50
        : lo + Math.random() * Math.max(0, hi - lo);
      x = Math.min(Math.max(lo, hi), Math.max(lo, x));
      let margin = Infinity;
      for (const f of flying) margin = Math.min(margin, speed * Math.abs(tn - f.t) - Math.abs(x - f.x));
      if (margin >= 0) return x;
      if (margin > bestMargin) { bestMargin = margin; best = x; }
    }
    return best;
  }

  function spawnItem(kind, x, levelIdx, mult) {
    const L = kind === 'rock' ? LEVELS[levelIdx != null ? levelIdx : Math.floor(Math.random() * LEVELS.length)] : null;
    const r = kind === 'rock' ? L.r : WING_R;
    const it = {
      kind, L, r,
      x, y: -r, vx: 0, vy: 140,                          // 화면 위쪽 밖(하늘)에서 시작
      m: mult || 1 + Math.random() * (SPEED_VAR_MAX - 1), // 돌멩이별 속도 배율 (1배 ~ 2배)
      shape: Array.from({ length: 9 }, () => 0.82 + Math.random() * 0.18),
      rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 3,
      st: 'fall', t: 0, snd: null,
    };
    items.push(it);
    startWhistle(it);
    return it;
  }

  // 간격마다 1개씩 떨어뜨림. 떨어지는 도중에 다음 것이 나오므로 공중에 최대 3개까지 겹칠 수 있음
  const inFlight = () => items.filter(o => o.st === 'fall' || o.st === 'bounce').length;

  function spawnNext() {
    if (inFlight() >= MAX_IN_FLIGHT) return false;
    const canWing = wings < MAX_WINGS && !items.some(o => o.kind === 'wing');
    const kind = canWing && Math.random() < WING_CHANCE ? 'wing' : 'rock';
    const li = Math.floor(Math.random() * LEVELS.length);
    const m = 1 + Math.random() * (SPEED_VAR_MAX - 1);
    spawnItem(kind, pickX(kind === 'wing' ? WING_R : LEVELS[li].r, m), li, m);
    return true;
  }

  function fits(it) {
    return Math.abs(it.x - bucket.x) <= BUCKET.innerHalf - it.r + BUCKET.tolerance;
  }

  /* ================= 효과 ================= */
  function burst(it) {
    const x = it.x, y = FEET_Y - 2;
    if (it.kind === 'wing') {
      for (let i = 0; i < 10; i++) {
        particles.push({ type: 'feather', x, y: y - 8, vx: (Math.random() - 0.5) * 160, vy: -60 - Math.random() * 120,
          rot: Math.random() * 6, vr: (Math.random() - 0.5) * 8, size: 6 + Math.random() * 4, g: 120,
          life: 0.9, max: 0.9, color: Math.random() < 0.5 ? '#fff' : '#ffd54a' });
      }
      sfx.puff();
      return;
    }
    const lv = it.L.level;
    const n = 10 + lv * 2;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI * (0.1 + Math.random() * 0.8);
      const sp = (120 + Math.random() * 260) * (0.6 + lv * 0.06);
      const life = 0.5 + Math.random() * 0.4;
      particles.push({ type: 'frag', x: x + (Math.random() - 0.5) * it.r, y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 14,
        size: 2 + Math.random() * (2 + lv * 0.5), g: 760, life, max: life,
        color: 'hsl(30,8%,' + (30 + Math.random() * 35) + '%)' });
    }
    for (let i = 0; i < 6 + lv; i++) {
      const life = 0.5 + Math.random() * 0.3;
      particles.push({ type: 'dust', x: x + (Math.random() - 0.5) * it.r * 1.5, y: y - 2,
        vx: (Math.random() - 0.5) * 140, vy: -10 - Math.random() * 40, size: 6 + Math.random() * (4 + lv),
        g: -20, life, max: life, color: '#c9b79c' });
    }
    particles.push({ type: 'ring', x, y, size: 6, grow: 140 + lv * 20, life: 0.3, max: 0.3 });
    shake = 0.12 + lv * 0.02;
    shakeAmp = 2 + lv * 0.6;
    sfx.explode(lv);
  }

  function sparkle(x, y) {
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 140;
      particles.push({ type: 'spark', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60, size: 2 + Math.random() * 2,
        g: 300, life: 0.45, max: 0.45, color: Math.random() < 0.5 ? '#ffe066' : '#fff' });
    }
  }

  /* ================= 점수/하트 ================= */
  function loseHeart(x, y) {
    if (state !== 'playing') return;
    missed++;
    hearts = Math.max(0, hearts - MISS_COST);
    flash = 0.35;
    popups.push({ x, y: Math.min(y, H - 70), text: '놓쳤다! ♥ -½', color: '#ff7b7b', life: 1 });
    setMessage('놓쳤다! 하트 반 개 감소', 'bad');
    sfx.lose();
    updateHud();
    if (hearts <= 0) endGame();
  }

  function onCatch(it) {
    sparkle(it.x, RIM_Y);
    if (it.kind === 'wing') {
      wings = Math.min(MAX_WINGS, wings + 1);
      popups.push({ x: it.x, y: RIM_Y - 10, text: '날개! 속도 +10%', color: '#ffe066', life: 1 });
      setMessage('날개 획득! 이동속도 +' + Math.round(wings * WING_BONUS * 100) + '%', 'good');
      sfx.wing();
    } else {
      caught++;
      score += it.L.pts;
      popups.push({ x: it.x, y: RIM_Y - 10, text: '+' + it.L.pts, color: '#8dffae', life: 1 });
      setMessage('+' + it.L.pts + '점!', 'good');
      sfx.catchRock(it.L.level);
    }
    updateHud();
  }

  /* ================= 게임 흐름 ================= */
  function setPaused(p) {
    if (state !== 'playing' || paused === p) return;
    paused = p;
    keys.left = keys.right = false;
    if (p) {
      if (Snd.ctx) Snd.ctx.suspend();                      // 음악·효과음도 함께 멈춤
      ovTitle.textContent = '일시정지';
      ovText.textContent = 'P 키 또는 버튼을 누르면 계속합니다.\n' + (IS_TOUCH ? '조작: 왼쪽 아래 조이스틱을 좌우로 밀기' : '조작: ← → 또는 A D 키');
      ovBtn.textContent = '계속하기';
      overlay.classList.remove('hidden');
      ovBtn.focus();
    } else {
      if (Snd.ctx) Snd.ctx.resume();
      overlay.classList.add('hidden');
      ovBtn.blur();
    }
    updateHud();
  }

  function startGame() {
    Snd.init();
    paused = false;
    reset();
    state = 'playing';
    overlay.classList.add('hidden');
    updateHud();
    sfx.start();
    Music.start();
  }

  function endGame() {
    state = 'over';
    Music.stop();
    items.forEach(stopWhistle);
    sfx.over();
    if (score > best) {
      best = score;
      localStorage.setItem('rockCatchBest', best);
      bestEl.textContent = best;
    }
    updateHud();
    ovTitle.textContent = '게임 종료';
    ovText.textContent =
      '최종 점수: ' + score + '점' +
      (score >= best && score > 0 ? ' (최고 기록!)' : '') +
      '\n받은 돌멩이 ' + caught + '개 · 놓친 돌멩이 ' + missed + '개\n최고 점수: ' + best + '점';
    ovBtn.textContent = '다시하기';
    overlay.classList.remove('hidden');
    ovBtn.focus();
  }

  function showStart() {
    ovTitle.textContent = '돌멩이 받기';
    ovText.textContent =
      '하늘에서 떨어지는 돌멩이를 양동이로 받으세요!\n' +
      '큰 돌멩이일수록 높은 점수 (10~100점)\n' +
      '돌멩이를 놓치면 하트가 반 개씩 줄고,\n하트 3개가 모두 사라지면 게임 끝!\n' +
      '날개를 받으면 이동속도 +10% (최대 5개)\n' +
      (IS_TOUCH ? '조작: 왼쪽 아래 조이스틱을 좌우로 밀기 · 일시정지: 오른쪽 위 ⏸ 버튼' : '조작: ← → 또는 A D 키 · 일시정지: P 키');
    ovBtn.textContent = '시작하기';
    overlay.classList.remove('hidden');
  }

  ovBtn.addEventListener('click', () => (paused ? setPaused(false) : startGame()));

  /* ================= 입력 (A/D, 방향키만) ================= */
  const isLeft = k => k === 'ArrowLeft' || k === 'a' || k === 'A';
  const isRight = k => k === 'ArrowRight' || k === 'd' || k === 'D';

  window.addEventListener('keydown', e => {
    if (isLeft(e.key)) { keys.left = true; e.preventDefault(); }
    else if (isRight(e.key)) { keys.right = true; e.preventDefault(); }
    else if (e.key === 'p' || e.key === 'P') { if (state === 'playing') setPaused(!paused); }
    else if (e.key === 'm' || e.key === 'M') { Snd.init(); Snd.setMuted(!Snd.muted); }
    else if ((e.key === 'Enter' || e.key === ' ') && state !== 'playing' && document.activeElement !== ovBtn) {
      startGame(); e.preventDefault();
    }
  });
  window.addEventListener('keyup', e => {
    if (isLeft(e.key)) keys.left = false;
    if (isRight(e.key)) keys.right = false;
  });
  window.addEventListener('blur', () => { keys.left = keys.right = false; });

  /* ---- 터치 기기: 가상 조이스틱 + 일시정지 버튼 ---- */
  const IS_TOUCH = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  const joy = $('joystick'), joyKnob = $('joy-knob'), pauseBtn = $('btn-pause');
  let joyId = null;

  function joyMove(e) {
    const pad = joy.firstElementChild || joy;
    const pr = pad.getBoundingClientRect(), jr = joy.getBoundingClientRect();
    const knobW = joyKnob.offsetWidth || 46;
    const range = Math.max(10, ((pr.width || 150) - knobW) / 2 - 3);
    const center = jr.left + (jr.width || 170) / 2;
    let a = Math.max(-1, Math.min(1, (e.clientX - center) / range));
    joyKnob.style.transform = 'translateX(' + Math.round(a * range) + 'px)';
    joyAxis = Math.abs(a) < 0.12 ? 0 : a;                        // 가운데 근처는 정지(데드존)
  }
  function joyRelease() {
    joyId = null; joyAxis = 0;
    joyKnob.style.transform = 'translateX(0)';
    if (joy.classList) joy.classList.remove('active');
  }
  joy.addEventListener('pointerdown', e => {
    if (joyId !== null) return;
    e.preventDefault();
    Snd.init();                                                   // 터치가 소리 재생 허용 제스처가 됨
    joyId = e.pointerId;
    if (joy.setPointerCapture) joy.setPointerCapture(e.pointerId);
    if (joy.classList) joy.classList.add('active');
    joyMove(e);
  });
  joy.addEventListener('pointermove', e => { if (e.pointerId === joyId) joyMove(e); });
  joy.addEventListener('pointerup', e => { if (e.pointerId === joyId) joyRelease(); });
  joy.addEventListener('pointercancel', e => { if (e.pointerId === joyId) joyRelease(); });
  joy.addEventListener('lostpointercapture', e => { if (e.pointerId === joyId) joyRelease(); });
  joy.addEventListener('contextmenu', e => e.preventDefault());
  pauseBtn.addEventListener('click', () => { if (state === 'playing') setPaused(!paused); });

  if (IS_TOUCH) {                                                 // 터치 기기에는 키보드 안내 대신 조이스틱 안내
    const help = document.querySelector ? document.querySelector('.help') : null;
    if (help) help.textContent = '조작: 왼쪽 아래 조이스틱을 좌우로 밀기 · 일시정지: 오른쪽 위 ⏸ 버튼 · 소리: 🔊 버튼';
  }

  /* ================= 업데이트 ================= */
  function update(dt) {
    clouds.forEach(c => {
      c.x += c.v * dt;
      if (c.x > W + 90) { c.x = -90; c.y = 14 + Math.random() * 14; }
    });
    if (msgTimer > 0 && (msgTimer -= dt) <= 0) setMessage('', '');
    flash = Math.max(0, flash - dt);
    shake = Math.max(0, shake - dt);

    popups.forEach(p => { p.y -= 40 * dt; p.life -= dt * 0.9; });
    popups = popups.filter(p => p.life > 0);

    particles.forEach(p => {
      p.life -= dt;
      if (p.type === 'ring') { p.size += p.grow * dt; return; }
      p.vy += p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.vr) p.rot += p.vr * dt;
      if (p.type === 'frag' && p.y > FEET_Y && p.vy > 0) { p.y = FEET_Y; p.vy *= -0.3; p.vx *= 0.6; }
    });
    particles = particles.filter(p => p.life > 0);

    // 양동이 이동 (A/D, 방향키)
    const prev = bucket.x;
    const dirX = (keys.right - keys.left) || Math.max(-1, Math.min(1, joyAxis * 1.3));   // 키보드 우선, 없으면 조이스틱(살짝만 밀어도 천천히, 끝까지 밀면 최대 속도)
    bucket.x += dirX * moveSpeed() * dt;
    bucket.x = Math.max(BUCKET.topW / 2, Math.min(W - BUCKET.topW / 2, bucket.x));
    bucket.moving = Math.abs(bucket.x - prev) > 0.01;
    if (bucket.moving) {
      bucket.phase += dt * 8 * (1 + WING_BONUS * wings);
      faceDir = bucket.x > prev ? 1 : -1;
      idleT = 0;
    } else idleT += dt;
    // 3D 캐릭터: 움직이는 쪽으로 몸을 돌리고, 멈추면 잠시 뒤 정면을 봄
    const targetYaw = idleT > 0.3 ? 0 : faceDir * 1.35;
    charYaw += (targetYaw - charYaw) * Math.min(1, dt * 9);
    stride += ((bucket.moving ? 1 : 0) - stride) * Math.min(1, dt * 10);
    animT += dt;

    if (state === 'playing') {
      spawnIn -= dt;
      if (spawnIn <= 0) {
        // 공중에 이미 3개가 있으면 하나가 내려갈 때까지 잠깐 기다렸다가 다시 시도
        spawnIn = spawnNext() ? SPAWN_MIN + Math.random() * (SPAWN_MAX - SPAWN_MIN) : 0.25;
      }
    }
    stepItems(dt);
  }

  function stepItems(dt) {
    const judge = state === 'playing';
    for (const it of items) {
      if (it.st === 'caught') {
        // 양동이 안으로 빨려 들어가며 작아지다 사라짐
        it.t += dt;
        const k = Math.min(1, dt * 18);
        it.x += (bucket.x - it.x) * k;
        it.y += (RIM_Y + 4 - it.y) * k;
        if (it.t >= CATCH_TIME) it.dead = true;
        continue;
      }
      const prevBottom = it.y + it.r;
      it.vy += 160 * dt;
      it.y += it.vy * it.m * dt;
      it.x += it.vx * dt;
      it.rot += it.vr * dt;
      const bottom = it.y + it.r;

      // 양동이 입구 높이를 위에서 아래로 지나는 순간: 받기 / 테두리에 맞고 튕기기
      if ((it.st === 'fall' || it.st === 'bounce') && judge && prevBottom < RIM_Y && bottom >= RIM_Y) {
        if (fits(it)) {
          it.st = 'caught'; it.t = 0;
          stopWhistle(it);
          onCatch(it);
          continue;
        } else if (Math.abs(it.x - bucket.x) < BUCKET.topW / 2 + it.r) {
          // 테두리에 맞고 튕겨 올라감 → 다시 떨어질 때 또 받을 수 있음 (바닥에 닿아야 놓친 것)
          stopWhistle(it);
          it.bounces = (it.bounces || 0) + 1;
          it.vx = (it.x >= bucket.x ? 1 : -1) * BOUNCE_VX * (0.8 + Math.random() * 0.5);
          it.vy = BOUNCE_VY; it.m = 1; it.vr *= 3;
          it.y = RIM_Y - it.r - 1;
          it.st = it.bounces >= MAX_BOUNCES ? 'missed' : 'bounce';   // missed = 더 이상 받을 수 없음
          sfx.tink();
          popups.push({ x: it.x, y: RIM_Y - 24, text: it.st === 'bounce' ? '튕겼다! 다시 받아!' : '튕겨 나감!', color: '#ffd166', life: 1 });
          if (it.st === 'bounce') setMessage('테두리에 맞고 튕겼어요! 다시 받아 보세요', 'warn');
        }
      }
      if (bottom >= FEET_Y && it.vy > 0) {            // 땅에 닿음 → 터짐 (받지 못한 돌멩이만 하트 감소)
        stopWhistle(it);
        if (judge && it.kind === 'rock' && !it.lost) { it.lost = true; loseHeart(it.x, FEET_Y - 40); }
        burst(it);
        it.dead = true;
      }
      if (it.x < -80 || it.x > W + 80) {              // 화면 밖으로 튕겨 나간 돌멩이도 놓친 것으로 처리
        if (judge && it.kind === 'rock' && !it.lost) { it.lost = true; loseHeart(Math.max(40, Math.min(W - 40, it.x)), FEET_Y - 40); }
        it.dead = true;
      }
    }
    items = items.filter(it => {
      if (it.dead) { stopWhistle(it); return false; }
      return true;
    });
  }

  /* ================= 그리기 ================= */
  function drawBackground() {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#4aa8e8');
    g.addColorStop(0.1, '#7cc4f2');
    g.addColorStop(1, '#d6efff');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = '#9fd18b';
    ctx.beginPath();
    ctx.moveTo(0, H - GROUND_H);
    for (let x = 0; x <= W; x += 40) {
      ctx.lineTo(x, H - GROUND_H - 22 - Math.sin(x * 0.011) * 14 - Math.sin(x * 0.027) * 6);
    }
    ctx.lineTo(W, H - GROUND_H);
    ctx.fill();

    ctx.fillStyle = '#5cb85c';
    ctx.fillRect(0, H - GROUND_H, W, GROUND_H);
    ctx.fillStyle = '#4a9d4a';
    ctx.fillRect(0, H - GROUND_H, W, 4);
  }

  function drawCloud(c) {
    const s = c.s;
    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.beginPath();
    ctx.arc(c.x, c.y + 8 * s, 14 * s, 0, 7);
    ctx.arc(c.x + 16 * s, c.y, 17 * s, 0, 7);
    ctx.arc(c.x + 36 * s, c.y + 6 * s, 15 * s, 0, 7);
    ctx.arc(c.x + 52 * s, c.y + 10 * s, 11 * s, 0, 7);
    ctx.rect(c.x, c.y + 8 * s, 52 * s, 13 * s);
    ctx.fill();
  }

  function drawRock(r) {
    ctx.save();
    ctx.translate(r.x, r.y);
    if (r.st === 'caught') { const sc = Math.max(0.05, 1 - r.t / CATCH_TIME); ctx.scale(sc, sc); }
    ctx.rotate(r.rot);
    const n = r.shape.length;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const rr = r.r * r.shape[i];
      const px = Math.cos(a) * rr, py = Math.sin(a) * rr;
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.closePath();
    const light = 62 - r.L.level * 2;
    ctx.fillStyle = 'hsl(30,8%,' + light + '%)';
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, r.r * 0.1);
    ctx.strokeStyle = 'hsl(30,10%,' + (light - 24) + '%)';
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.25)';
    ctx.beginPath();
    ctx.arc(-r.r * 0.3, -r.r * 0.3, r.r * 0.28, 0, 7);
    ctx.fill();
    ctx.restore();
  }

  function drawWingItem(r) {
    ctx.save();
    ctx.translate(r.x, r.y);
    if (r.st === 'caught') { const sc = Math.max(0.05, 1 - r.t / CATCH_TIME); ctx.scale(sc, sc); }
    ctx.rotate(Math.sin(r.rot * 0.8) * 0.35);
    ctx.fillStyle = 'rgba(255,224,102,.3)';          // 반짝이는 빛
    ctx.beginPath(); ctx.arc(0, 0, 26, 0, 7); ctx.fill();
    ctx.translate(-9, 9);
    ctx.strokeStyle = '#d9b44a';
    ctx.lineWidth = 1.3;
    for (let i = 0; i < 6; i++) {                       // 깃털 6장을 부채꼴로
      const f = i / 5, len = 30 * (1 - 0.42 * f), w = 5.2;
      ctx.save();
      ctx.rotate(0.15 - 1.5 * f);
      ctx.fillStyle = i % 2 ? '#faf3df' : '#fffdf4';
      ctx.beginPath();                                   // 밑동이 넓고 끝이 뾰족한 잎 모양
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(len * 0.2, -w * 1.3, len * 0.7, -w * 0.9, len, 2);
      ctx.bezierCurveTo(len * 0.7, w * 0.8, len * 0.2, w * 1.3, 0, 0);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(1, 0); ctx.lineTo(len * 0.85, 1); ctx.strokeStyle = 'rgba(190,160,95,.8)'; ctx.lineWidth = 0.8; ctx.stroke();
      ctx.strokeStyle = '#d9b44a'; ctx.lineWidth = 1.3;
      ctx.restore();
    }
    ctx.restore();
  }

  /* ================= 미니 3D 캐릭터 ================= */
  // 3D 라이브러리 없이 직접 계산: 박스·원통·구 부품을 좌우 회전(yaw)과 카메라 기울기로 변환해 거리순으로 그린다.
  // 양동이는 항상 화면의 bucket.x 에 있고(받는 판정 기준), 사람은 그 바로 아래에서 팔을 길게 뻗어 양동이를 머리 위로 든다.
  const HEAD_R = 9;
  const HEAD_UP = 50;                          // 몸 기준(확대 전) 머리 중심 높이
  const BODY_SCALE = 1;                        // 사람 크기 배율
  const BODY_Z = 0;                            // 양동이 중심에서 몸까지의 앞뒤 거리 (0 = 양동이 바로 아래)
  const LIGHT = (() => { const v = [-0.45, 0.8, 0.5], l = Math.hypot(v[0], v[1], v[2]); return v.map(a => a / l); })();
  const ZERO = [0, 0, 0];
  const SKIN = [242, 201, 160];
  const BOX_FACES = [[0, 2, 6, 4], [1, 3, 7, 5], [0, 1, 5, 4], [2, 3, 7, 6], [0, 1, 3, 2], [4, 5, 7, 6]];

  function rot(p, pv, axis, a) {
    const c = Math.cos(a), s = Math.sin(a);
    const x = p[0] - pv[0], y = p[1] - pv[1], z = p[2] - pv[2];
    if (axis === 'x') return [p[0], pv[1] + y * c - z * s, pv[2] + y * s + z * c];
    if (axis === 'y') return [pv[0] + x * c + z * s, p[1], pv[2] - x * s + z * c];
    return [pv[0] + x * c - y * s, pv[1] + x * s + y * c, p[2]];
  }
  const rotAll = (p, rots) => rots.reduce((q, r) => rot(q, r[2], r[0], r[1]), p);
  const view = p => rot(rot(p, ZERO, 'y', charYaw), ZERO, 'x', CAM_PITCH);

  function buildCharacter() {
    const list = [];
    const bob = bucket.moving ? Math.abs(Math.sin(bucket.phase)) * 1.6 : 0;
    let S = 1, OFF = ZERO, curBob = 0;       // 현재 부품의 확대 배율 / 위치 이동 / 위아래 흔들림
    const scr = (p, b) => [bucket.x + p[0], FEET_Y - b - p[1]];

    // 다각형 면 하나 추가. pts/ref 는 회전이 끝난 좌표. ref(내부 기준점) 반대쪽을 바깥으로 본다.
    function addFace(pts, ref, col, inward, bias) {
      const a = pts[0], b = pts[1], c = pts[2];
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const l = Math.hypot(n[0], n[1], n[2]) || 1;
      n = [n[0] / l, n[1] / l, n[2] / l];
      const k = 1 / pts.length;
      const cx = pts.reduce((s, p) => s + p[0], 0) * k, cy = pts.reduce((s, p) => s + p[1], 0) * k, cz = pts.reduce((s, p) => s + p[2], 0) * k;
      const d = n[0] * (cx - ref[0]) + n[1] * (cy - ref[1]) + n[2] * (cz - ref[2]);
      if ((inward ? -d : d) < 0) n = [-n[0], -n[1], -n[2]];
      if (n[2] <= 0.02) return;                       // 뒷면은 그리지 않음
      const lit = 0.5 + 0.5 * Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
      const color = 'rgb(' + Math.round(col[0] * lit) + ',' + Math.round(col[1] * lit) + ',' + Math.round(col[2] * lit) + ')';
      const bobNow = curBob;
      list.push({
        depth: cz + (bias || 0),
        draw() {
          ctx.fillStyle = color; ctx.strokeStyle = color; ctx.lineWidth = 0.8; ctx.lineJoin = 'round';
          ctx.beginPath();
          pts.forEach((p, i) => { const s = scr(p, bobNow); i ? ctx.lineTo(s[0], s[1]) : ctx.moveTo(s[0], s[1]); });
          ctx.closePath(); ctx.fill(); ctx.stroke();
        },
      });
    }

    const place = p => [p[0] * S + OFF[0], p[1] * S + OFF[1], p[2] * S + OFF[2]];

    function box(c, s, col, rots) {
      const cc = place(c);
      const rr = (rots || []).map(r => [r[0], r[1], place(r[2])]);
      const pts = [];
      for (let i = 0; i < 8; i++) {
        pts.push(view(rotAll([
          cc[0] + (i & 1 ? s[0] : -s[0]) * S / 2,
          cc[1] + (i & 2 ? s[1] : -s[1]) * S / 2,
          cc[2] + (i & 4 ? s[2] : -s[2]) * S / 2], rr)));
      }
      const ctr = view(rotAll(cc, rr));
      BOX_FACES.forEach(f => addFace(f.map(i => pts[i]), ctr, col));
    }

    // a→b 를 잇는 가는 막대 (팔)
    function limb(a, b, th, col) {
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz) || 1;
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      box(mid, [th, len, th], col, [['x', Math.acos(Math.max(-1, Math.min(1, dy / len))), mid], ['y', Math.atan2(dx, dz), mid]]);
    }

    // 얇은 양면 다각형 (깃털 등). 뒷면 제거 없이 앞뒤 모두 그린다.
    function addSheet(pts, col, edge, quill) {
      let nx = 0, ny = 0, nz = 0;                       // 뉴웰 방식 법선 계산
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], q = pts[(i + 1) % pts.length];
        nx += (p[1] - q[1]) * (p[2] + q[2]);
        ny += (p[2] - q[2]) * (p[0] + q[0]);
        nz += (p[0] - q[0]) * (p[1] + q[1]);
      }
      const l = Math.hypot(nx, ny, nz) || 1;
      const lit = 0.68 + 0.32 * Math.abs((nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / l);
      const color = 'rgb(' + Math.round(col[0] * lit) + ',' + Math.round(col[1] * lit) + ',' + Math.round(col[2] * lit) + ')';
      const cz = pts.reduce((a, p) => a + p[2], 0) / pts.length;
      const bobNow = curBob;
      list.push({
        depth: cz,
        draw() {
          ctx.fillStyle = color; ctx.strokeStyle = edge; ctx.lineWidth = 0.9; ctx.lineJoin = 'round';
          ctx.beginPath();
          pts.forEach((p, i) => { const q = scr(p, bobNow); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); });
          ctx.closePath(); ctx.fill(); ctx.stroke();
          if (quill) {                                   // 깃털 가운데 줄기
            const a = scr(quill[0], bobNow), b = scr(quill[1], bobNow);
            ctx.strokeStyle = 'rgba(190,160,95,.8)'; ctx.lineWidth = 0.8;
            ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
          }
        },
      });
    }

    // 깃털 하나: 밑동이 넓고 끝이 뾰족한 잎 모양, 끝이 살짝 아래로 휨
    function feather(side, pivot, len, wid, ang, sweep, zOff, col) {
      const K = 7, loc = [];
      const prof = t => wid * Math.sin(Math.PI * Math.pow(t, 0.62)) * (1 - 0.25 * t);
      const curl = t => -0.12 * len * t * t;
      for (let k = 0; k <= K; k++) { const t = k / K; loc.push([side * t * len, prof(t) + curl(t), 0]); }
      for (let k = K - 1; k >= 1; k--) { const t = k / K; loc.push([side * t * len, -prof(t) + curl(t), 0]); }
      const tr = p => {
        const q = rot(rot(p, ZERO, 'z', side * ang), ZERO, 'y', side * sweep);   // 부채꼴로 펴고, 뒤쪽으로 젖힘
        return view(place([pivot[0] + q[0], pivot[1] + q[1], pivot[2] + q[2] + zOff]));
      };
      addSheet(loc.map(tr), col, 'rgb(214,190,120)', [tr([0, 0, 0]), tr([side * len * 0.9, curl(0.9), 0])]);
    }

    function sphere(cm, r, c0, c1, c2, detail) {
      const v = view(place(cm)), rr = r * S, b = curBob, p = scr(v, b);
      list.push({
        depth: v[2],
        draw() {
          const g = ctx.createRadialGradient(p[0] - rr * 0.35, p[1] - rr * 0.4, rr * 0.15, p[0], p[1], rr);
          g.addColorStop(0, c0); g.addColorStop(0.55, c1); g.addColorStop(1, c2);
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.arc(p[0], p[1], rr, 0, 7); ctx.fill();
          if (detail) detail(v, rr, b);
        },
      });
    }

    /* ================= 몸 (양동이 뒤쪽에 서 있음) ================= */
    S = BODY_SCALE; OFF = [0, 0, BODY_Z]; curBob = bob;

    // 다리·신발 (걸을 때 번갈아 흔들림)
    const stepA = Math.sin(bucket.phase) * 0.7 * stride;
    for (const s of [-1, 1]) {
      const hip = [s * 4.5, 22, 0], rots = [['x', s * stepA, hip]];
      box([s * 4.5, 11, 0], [6, 22, 7], [45, 58, 99], rots);
      box([s * 4.5, 2, 3.5], [6.5, 4, 11], [38, 38, 48], rots);
    }

    // 날개: 먹을수록 깃털이 늘고 날개가 커짐. 깃털을 부채꼴로 펴서 뒤쪽으로 젖혀 달고, 살짝 펄럭임
    if (wings > 0) {
      const flap = Math.sin(animT * 6) * (0.06 + 0.08 * stride);
      const nF = 3 + wings * 2, wsc = 0.75 + 0.12 * wings;
      for (const side of [-1, 1]) {
        for (let i = 0; i < nF; i++) {
          const f = i / (nF - 1);                                         // 0 = 아래·바깥쪽(긴 깃털), 1 = 위쪽(짧은 깃털)
          feather(side, [side * 7, 40, -5], 30 * wsc * (1 - 0.45 * f), 4 + wsc * 1.2,
            -0.45 + 1.6 * f + flap, 0.55, i * 0.25, i % 2 ? [250, 244, 226] : [255, 253, 244]);
        }
      }
    }

    // 몸통·벨트
    box([0, 31, 0], [20, 22, 11], [232, 80, 79]);
    box([0, 21.5, 0], [20.6, 3, 11.6], [60, 45, 40]);

    // 머리카락·머리 (양동이가 머리보다 위에 떠 있어 얼굴이 가려지지 않음)
    sphere([0, HEAD_UP + 2.6, -2.4], HEAD_R + 0.8, '#7a5238', '#4a3020', '#2e1d12');
    sphere([0, HEAD_UP, 0], HEAD_R, '#ffe2c2', '#f2c9a0', '#cfa077', (v, r, b) => {
      const surf = (ax, ay) => {
        const n = view([r * Math.cos(ay) * Math.sin(ax), r * Math.sin(ay), r * Math.cos(ay) * Math.cos(ax)]);
        return { z: n[2], s: scr([v[0] + n[0], v[1] + n[1], 0], b) };
      };
      ctx.fillStyle = '#222';
      for (const ax of [-0.42, 0.42]) {
        const e = surf(ax, 0.06);
        if (e.z > r * 0.12) { ctx.beginPath(); ctx.ellipse(e.s[0], e.s[1], 1.7 * Math.max(0.4, e.z / r), 2, 0, 0, 7); ctx.fill(); }
      }
      ctx.strokeStyle = '#8a3a3a'; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
      ctx.beginPath();
      let pen = false;
      for (let ax = -0.3; ax <= 0.301; ax += 0.1) {
        const m = surf(ax, -0.45 + 0.16 * (ax / 0.3) * (ax / 0.3));
        if (m.z > r * 0.12) { pen ? ctx.lineTo(m.s[0], m.s[1]) : ctx.moveTo(m.s[0], m.s[1]); pen = true; } else pen = false;
      }
      ctx.stroke();
    });

    /* ================= 팔: 어깨에서 양동이 바닥 가장자리까지 길게 뻗음 (머리 양옆으로 지나감) ================= */
    S = 1; OFF = ZERO; curBob = 0;
    const SH_Y = 39 * BODY_SCALE;
    for (const s of [-1, 1]) {
      const sh = [s * 11, SH_Y, BODY_Z], hand = [s * 30, BASE_UP - 1, 0];
      limb(sh, hand, 5.5, SKIN);
      sphere(hand, 4.6, '#ffe2c2', '#f2c9a0', '#cfa077');
    }

    /* ================= 양동이 (원통형, 입구가 열려 있어 안쪽 벽이 보임) ================= */
    const bt = BUCKET.topW / 2, bb = BUCKET.botW / 2, y0 = BASE_UP, y1 = BASE_UP + BUCKET.h, N = 18;
    const ring = (r, y, a) => view([r * Math.cos(a), y, r * Math.sin(a)]);
    const axis = view([0, (y0 + y1) / 2, 0]);
    const lerpR = f => bb + (bt - bb) * f;
    const BLUE = [79, 134, 198], BAND = [52, 98, 160], LIP = [156, 195, 238], INNER = [72, 84, 112];
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
      const wall = [ring(bb, y0, a0), ring(bb, y0, a1), ring(bt, y1, a1), ring(bt, y1, a0)];
      addFace(wall, axis, BLUE, false);                                  // 바깥벽
      addFace(wall, axis, INNER, true);                                  // 안쪽벽
      const fa = 0.38, fb = 0.56, ya = y0 + BUCKET.h * fa, yb = y0 + BUCKET.h * fb;                                    // 띠
      addFace([ring(lerpR(fa) + 0.7, ya, a0), ring(lerpR(fa) + 0.7, ya, a1), ring(lerpR(fb) + 0.7, yb, a1), ring(lerpR(fb) + 0.7, yb, a0)], axis, BAND, false, 0.5);
      addFace([ring(bt + 2, y1 - 3, a0), ring(bt + 2, y1 - 3, a1), ring(bt + 2, y1, a1), ring(bt + 2, y1, a0)], axis, LIP, false, 0.5);   // 테두리 옆면
      addFace([ring(bt - 1, y1, a0), ring(bt - 1, y1, a1), ring(bt + 2, y1, a1), ring(bt + 2, y1, a0)], view([0, y1 - 10, 0]), LIP, false, 1);  // 테두리 윗면
    }

    // 떨어지는 돌멩이와 구름은 양동이 중심 평면(깊이 0)에 있음 → 몸(뒤)보다 앞, 양동이 앞벽보다 뒤에 그려진다
    list.push({ depth: 0, draw: drawWorld });

    list.sort((a, b) => a.depth - b.depth);
    return list;
  }

  const drawItem = it => (it.kind === 'wing' ? drawWingItem(it) : drawRock(it));

  function drawWorld() {
    items.forEach(drawItem);
    clouds.forEach(drawCloud);
  }

  function drawShadow() {
    ctx.fillStyle = 'rgba(0,0,0,.2)';
    ctx.beginPath(); ctx.ellipse(bucket.x, FEET_Y + 1, 26, 6, 0, 0, 7); ctx.fill();   // 사람 아래
  }

  function drawParticles() {
    for (const p of particles) {
      const a = Math.max(0, p.life / p.max);
      ctx.globalAlpha = a;
      if (p.type === 'ring') {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.ellipse(p.x, p.y, p.size, p.size * 0.3, 0, 0, 7); ctx.stroke();
      } else if (p.type === 'dust') {
        ctx.globalAlpha = a * 0.55;
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1 + (1 - a) * 1.4), 0, 7); ctx.fill();
      } else if (p.type === 'frag') {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.8);
        ctx.restore();
      } else if (p.type === 'feather') {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.ellipse(0, 0, p.size, p.size * 0.3, 0, 0, 7); ctx.fill();
        ctx.restore();
      } else {                                       // spark
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 7); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawPopups() {
    ctx.textAlign = 'center';
    ctx.font = 'bold 22px "Malgun Gothic", sans-serif';
    popups.forEach(p => {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0,0,0,.55)';
      ctx.strokeText(p.text, p.x, p.y);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y);
    });
    ctx.globalAlpha = 1;
  }

  function draw() {
    ctx.save();
    if (shake > 0) ctx.translate((Math.random() - 0.5) * shakeAmp * 2, (Math.random() - 0.5) * shakeAmp * 2);
    drawBackground();
    drawShadow();
    buildCharacter().forEach(p => p.draw());   // 몸·양동이·돌멩이·구름을 거리순으로 그림
    drawParticles();
    drawPopups();
    ctx.restore();
    if (flash > 0) {
      ctx.fillStyle = 'rgba(255,40,40,' + (flash / 0.35) * 0.28 + ')';
      ctx.fillRect(0, 0, W, H);
    }
  }

  /* ================= 루프 ================= */
  let last = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!paused) update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  // 테스트/디버그용 (콘솔에서 __game 으로 확인 가능)
  window.__game = {
    get state() { return state; },
    get score() { return score; },
    get hearts() { return hearts; },
    get wings() { return wings; },
    get items() { return items; },
    get paused() { return paused; },
    get yaw() { return charYaw; },
    setPaused,
    get particles() { return particles; },
    bucket, LEVELS, spawnItem, spawnNext, inFlight,
    set spawnIn(v) { spawnIn = v; },
  };

  makeClouds();
  reset();
  showStart();
  requestAnimationFrame(loop);
})();

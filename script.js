import * as THREE from "three";

/* ==========================================================
   썬더버드 나이트런 3D — 3D 횡스크롤 슈팅게임
   - 배경: 3D 도시의 야경 (빌딩이 오른쪽 → 왼쪽으로 흐름)
   - 플레이어: 빨간 1950년대 포드 썬더버드 (XY 평면 자유 이동, 자동 연사)
   - 적: 도로 콘 / 미국 표지판 / 공사 가림막 (오른쪽에서 등장)
   - 60초 후 최종 보스: 대형 검은 클래식 카 → 격파 시 클리어
   - 목숨 3개 소진 시 게임 오버
   ========================================================== */

const canvas = document.getElementById("game");

// ---------- HUD 요소 ----------
const el = {
  lives: document.getElementById("lives"),
  time: document.getElementById("time"),
  score: document.getElementById("score"),
  status: document.getElementById("status"),
  bossWrap: document.getElementById("boss-bar-wrap"),
  bossBar: document.getElementById("boss-bar"),
  overlay: document.getElementById("overlay"),
  overlayTitle: document.getElementById("overlay-title"),
  overlayMsg: document.getElementById("overlay-msg"),
  restartBtn: document.getElementById("restart-btn"),
  loading: document.getElementById("loading"),
};

// ---------- 게임 상수 ----------
const BOSS_TIME = 60;         // 보스 등장까지의 시간(초)
const START_LIVES = 3;
const PLAYER_SPEED = 11;      // 월드 단위/초
const FIRE_INTERVAL = 0.18;   // 자동 연사 간격
const INV_TIME = 2;           // 피격 후 무적 시간

// 플레이 영역(월드 좌표) — 카메라 프레임에 맞춰 설정
const PLAY = { xMin: -13, xMax: 13, yMin: -4.5, yMax: 6 };

// ---------- Three.js 기본 셋업 ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x140f33, 24, 70);

const FOV = 50;
const camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.1, 200);
camera.position.set(0, 3.5, 17);
camera.lookAt(0, 0.5, 0);

function resize() {
  const w = canvas.clientWidth || 480;
  const h = canvas.clientHeight || 270;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize);

// ---------- 조명 (야경) ----------
scene.add(new THREE.AmbientLight(0x556080, 0.7));
const moonLight = new THREE.DirectionalLight(0xbcd0ff, 0.9);
moonLight.position.set(-6, 10, 8);
scene.add(moonLight);
const neonMagenta = new THREE.PointLight(0xff2e88, 0.7, 40);
neonMagenta.position.set(8, -2, 6);
scene.add(neonMagenta);
const neonCyan = new THREE.PointLight(0x2ed9ff, 0.6, 40);
neonCyan.position.set(-8, 4, 6);
scene.add(neonCyan);

// ---------- 밤하늘 배경 (그라디언트 텍스처) ----------
function makeSkyTexture() {
  const c = document.createElement("canvas");
  c.width = 4;
  c.height = 256;
  const g = c.getContext("2d");
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, "#070a26");
  grad.addColorStop(0.55, "#1a1440");
  grad.addColorStop(1, "#3a2255");
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 256);
  return new THREE.CanvasTexture(c);
}
scene.background = makeSkyTexture();

// 별
(function addStars() {
  const g = new THREE.BufferGeometry();
  const pts = [];
  for (let i = 0; i < 300; i++) {
    pts.push((Math.random() - 0.5) * 120, 8 + Math.random() * 40, -30 - Math.random() * 30);
  }
  g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  const m = new THREE.PointsMaterial({ color: 0xfff6d0, size: 0.25, sizeAttenuation: true });
  scene.add(new THREE.Points(g, m));
})();

// 달
(function addMoon() {
  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(2.4, 24, 24),
    new THREE.MeshBasicMaterial({ color: 0xfff3c4 })
  );
  moon.position.set(-16, 15, -40);
  scene.add(moon);
})();

// ---------- 도로 ----------
const ROAD_Y = PLAY.yMin - 1.2;
(function addRoad() {
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(80, 34),
    new THREE.MeshStandardMaterial({ color: 0x14162a, roughness: 1 })
  );
  road.rotation.x = -Math.PI / 2.15;
  road.position.set(0, ROAD_Y, 2);
  scene.add(road);
})();

// 도로 중앙 차선 (스크롤)
const laneStripes = [];
(function addLaneStripes() {
  const geo = new THREE.BoxGeometry(2.2, 0.05, 0.5);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffd93b, emissive: 0x664e00, emissiveIntensity: 0.5 });
  for (let x = -40; x < 40; x += 6) {
    const s = new THREE.Mesh(geo, mat);
    s.position.set(x, ROAD_Y + 0.05, 3.5);
    scene.add(s);
    laneStripes.push(s);
  }
})();

// ---------- 도시 빌딩 (스크롤 + 순환) ----------
const buildings = [];
const CITY_SPAN = 120;
(function addCity() {
  const winMatBright = new THREE.MeshStandardMaterial({
    color: 0x2a2f52, emissive: 0xffd166, emissiveIntensity: 0.35,
  });
  const winMatDim = new THREE.MeshStandardMaterial({
    color: 0x1a1d3a, emissive: 0x5a6db3, emissiveIntensity: 0.2,
  });
  // 두 겹(원경/근경)
  const layers = [
    { z: -22, count: 22, minH: 8, maxH: 20, speed: 3.5, mat: winMatDim, scale: 1.4 },
    { z: -12, count: 20, minH: 6, maxH: 15, speed: 6.5, mat: winMatBright, scale: 1.0 },
  ];
  for (const L of layers) {
    for (let i = 0; i < L.count; i++) {
      const w = 2.5 + Math.random() * 2.5;
      const h = L.minH + Math.random() * (L.maxH - L.minH);
      const b = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, w),
        L.mat
      );
      const x = -CITY_SPAN / 2 + (i / L.count) * CITY_SPAN + Math.random() * 3;
      b.position.set(x, ROAD_Y + h / 2, L.z);
      b.userData.speed = L.speed;
      scene.add(b);
      buildings.push(b);
    }
  }
})();

function scrollWorld(dt) {
  for (const b of buildings) {
    b.position.x -= b.userData.speed * dt;
    if (b.position.x < -CITY_SPAN / 2) b.position.x += CITY_SPAN;
  }
  for (const s of laneStripes) {
    s.position.x -= 14 * dt;
    if (s.position.x < -42) s.position.x += 84;
  }
}

// ==========================================================
//  3D 모델 팩토리
// ==========================================================
function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? 0.6, metalness: opts.metal ?? 0.15, emissive: opts.emissive ?? 0x000000, emissiveIntensity: opts.ei ?? 1 });
}
function box(w, h, d, m) {
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
}

// 빨간 1950년대 포드 썬더버드 (앞부분이 +X 방향 = 오른쪽)
function makeThunderbird() {
  const g = new THREE.Group();
  const red = mat(0xe03131, { metal: 0.4, rough: 0.35 });
  const redDark = mat(0x8f1414, { metal: 0.4 });
  const chrome = mat(0xd9e2ec, { metal: 0.9, rough: 0.2 });
  const glass = mat(0x8fd3ff, { metal: 0.3, rough: 0.1, emissive: 0x123, ei: 0.4 });
  const tire = mat(0x181818, { rough: 0.9 });

  const body = box(3.4, 0.6, 1.5, red); body.position.y = 0.15; g.add(body);
  const lower = box(3.6, 0.4, 1.6, redDark); lower.position.y = -0.2; g.add(lower);
  const hood = box(1.4, 0.35, 1.35, red); hood.position.set(1.0, 0.45, 0); g.add(hood);
  const cabin = box(1.3, 0.55, 1.25, red); cabin.position.set(-0.4, 0.62, 0); g.add(cabin);
  const windshield = box(0.5, 0.5, 1.15, glass); windshield.position.set(0.15, 0.68, 0); g.add(windshield);

  // 1950년대 상징 — 뒤쪽 테일핀 2개
  for (const z of [-0.55, 0.55]) {
    const fin = box(0.7, 0.5, 0.12, redDark);
    fin.position.set(-1.5, 0.5, z);
    fin.rotation.z = -0.35;
    g.add(fin);
    const tail = box(0.12, 0.18, 0.12, mat(0xff4d5e, { emissive: 0xff0000, ei: 0.8 }));
    tail.position.set(-1.75, 0.5, z);
    g.add(tail);
  }

  // 앞 범퍼 + 전조등
  const bumper = box(0.2, 0.3, 1.5, chrome); bumper.position.set(1.75, 0.1, 0); g.add(bumper);
  for (const z of [-0.45, 0.45]) {
    const hl = box(0.15, 0.2, 0.3, mat(0xffffcc, { emissive: 0xffee88, ei: 1.2 }));
    hl.position.set(1.72, 0.3, z);
    g.add(hl);
  }

  // 바퀴
  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.35, 16);
  for (const [x, z] of [[1.1, 0.8], [1.1, -0.8], [-1.1, 0.8], [-1.1, -0.8]]) {
    const wsel = new THREE.Mesh(wheelGeo, tire);
    wsel.rotation.x = Math.PI / 2;
    wsel.position.set(x, -0.35, z);
    g.add(wsel);
  }
  g.userData.radius = 1.5;
  return g;
}

// 도로 콘
function makeCone() {
  const g = new THREE.Group();
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.7, 1.7, 18), mat(0xff7f27, { rough: 0.5 }));
  cone.position.y = 0.2; g.add(cone);
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.62, 0.3, 18), mat(0xf4f4f4));
  ring.position.y = 0.15; g.add(ring);
  const base = box(1.3, 0.18, 1.3, mat(0x181818)); base.position.y = -0.75; g.add(base);
  g.userData.radius = 0.9;
  return g;
}

// 1950년대 미국 도로 표지판
function makeSign() {
  const g = new THREE.Group();
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 2, 10), mat(0x3d3d3d, { metal: 0.6 }));
  post.position.y = -0.4; g.add(post);
  // 방패 모양 표지판(정면이 +X를 향하도록 두께는 X로 얇게)
  const plate = box(0.18, 1.6, 1.6, mat(0xf4f4f4, { emissive: 0x222222, ei: 0.3 }));
  plate.position.set(0, 0.75, 0); g.add(plate);
  const border = box(0.1, 1.7, 0.28, mat(0xe03131, { emissive: 0x300, ei: 0.4 }));
  border.position.set(0.09, 1.45, 0); g.add(border);
  const border2 = border.clone(); border2.position.y = 0.05; g.add(border2);
  // 가운데 "66" 느낌의 어두운 블록
  const num = box(0.1, 0.7, 0.7, mat(0x181818)); num.position.set(0.1, 0.75, 0); g.add(num);
  g.userData.radius = 1.05;
  return g;
}

// 공사 가림막(바리케이드)
function makeBarrier() {
  const g = new THREE.Group();
  const boardMat = mat(0xff7f27, { emissive: 0x321100, ei: 0.4 });
  const whiteMat = mat(0xf4f4f4);
  for (let i = 0; i < 3; i++) {
    const plank = box(0.2, 0.5, 2.6, i % 2 ? whiteMat : boardMat);
    plank.position.set(0, 0.8 - i * 0.62, 0);
    g.add(plank);
  }
  for (const z of [-1.0, 1.0]) {
    const leg = box(0.18, 1.8, 0.18, mat(0x3d3d3d));
    leg.position.set(0, -0.3, z);
    leg.rotation.x = z > 0 ? 0.2 : -0.2;
    g.add(leg);
  }
  g.userData.radius = 1.4;
  return g;
}

// 최종 보스: 대형 검은 클래식 카 (앞부분이 -X = 왼쪽을 향함)
function makeBoss() {
  const g = new THREE.Group();
  const black = mat(0x111111, { metal: 0.7, rough: 0.3 });
  const blackHi = mat(0x2a2a2a, { metal: 0.8, rough: 0.25 });
  const chrome = mat(0xc9d2dc, { metal: 1, rough: 0.15 });
  const glass = mat(0x203040, { metal: 0.4, rough: 0.1, emissive: 0x0a1520, ei: 0.6 });
  const tire = mat(0x0a0a0a, { rough: 0.95 });

  const body = box(9, 1.4, 3, black); body.position.y = 0.3; g.add(body);
  const lower = box(9.4, 0.8, 3.2, blackHi); lower.position.y = -0.5; g.add(lower);
  const cabin = box(4, 1.2, 2.6, black); cabin.position.set(0.8, 1.3, 0); g.add(cabin);
  const wind = box(0.6, 1.0, 2.4, glass); wind.position.set(-1.3, 1.35, 0); g.add(wind);
  const windRear = box(0.6, 1.0, 2.4, glass); windRear.position.set(2.9, 1.35, 0); g.add(windRear);

  // 앞쪽(-X) 크롬 그릴 + 사악한 전조등(빨강)
  const grille = box(0.4, 1.0, 3, chrome); grille.position.set(-4.6, 0.2, 0); g.add(grille);
  for (const z of [-1.1, 1.1]) {
    const hl = box(0.3, 0.4, 0.6, mat(0xff2a2a, { emissive: 0xff0000, ei: 1.5 }));
    hl.position.set(-4.7, 0.6, z);
    g.add(hl);
  }
  // 뒤쪽 테일핀
  for (const z of [-1.2, 1.2]) {
    const fin = box(1.4, 1.0, 0.2, blackHi);
    fin.position.set(4.4, 1.0, z);
    fin.rotation.z = 0.4;
    g.add(fin);
  }
  // 바퀴
  const wheelGeo = new THREE.CylinderGeometry(0.9, 0.9, 0.7, 18);
  for (const [x, z] of [[3, 1.5], [3, -1.5], [-3, 1.5], [-3, -1.5]]) {
    const w = new THREE.Mesh(wheelGeo, tire);
    w.rotation.x = Math.PI / 2;
    w.position.set(x, -0.7, z);
    g.add(w);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.72, 12), chrome);
    hub.rotation.x = Math.PI / 2;
    hub.position.set(x, -0.7, z);
    g.add(hub);
  }
  g.userData.halfW = 4.7;
  g.userData.halfH = 1.8;
  return g;
}

// ---------- 적 타입 정의 ----------
const ENEMY_TYPES = {
  cone:    { make: makeCone,    hp: 1, speed: 8,   score: 100, shoots: false, wobble: true },
  sign:    { make: makeSign,    hp: 2, speed: 5.5, score: 200, shoots: true,  wobble: false },
  barrier: { make: makeBarrier, hp: 3, speed: 4.2, score: 300, shoots: false, wobble: false },
};

// 공유 지오메트리/머티리얼 (총알·파티클)
const pBulletGeo = new THREE.SphereGeometry(0.22, 8, 8);
const pBulletMat = mat(0xffd93b, { emissive: 0xffcc00, ei: 1.6 });
const eBulletGeo = new THREE.SphereGeometry(0.28, 8, 8);
const eBulletMat = mat(0xff4d5e, { emissive: 0xff1030, ei: 1.6 });
const partGeo = new THREE.BoxGeometry(0.28, 0.28, 0.28);

// ---------- 게임 상태 ----------
let state = "title"; // title | playing | gameover | clear
let player, playerMesh, enemies, pBullets, eBullets, particles, boss;
let time, score, lives, inv, fireT, spawnT;
let lastStatus = "";
let started = false; // 3D 리소스 준비 완료 여부

function clearGroup(list) {
  if (!list) return;
  for (const o of list) if (o.mesh) scene.remove(o.mesh);
}

function reset() {
  clearGroup(enemies); clearGroup(pBullets); clearGroup(eBullets); clearGroup(particles);
  if (boss) { scene.remove(boss.mesh); boss = null; }
  if (!playerMesh) {
    playerMesh = makeThunderbird();
    scene.add(playerMesh);
  }
  player = { x: PLAY.xMin + 3, y: 0.5, r: playerMesh.userData.radius };
  playerMesh.position.set(player.x, player.y, 0);
  playerMesh.visible = true;

  enemies = []; pBullets = []; eBullets = []; particles = [];
  time = 0; score = 0; lives = START_LIVES;
  inv = 0; fireT = 0; spawnT = 0.8;
  lastStatus = "";
  el.bossWrap.classList.add("hidden");
}

function startGame() {
  if (!started) return;
  reset();
  state = "playing";
  el.overlay.classList.add("hidden");
}

// ---------- 입력: 키보드 ----------
const keys = {};
addEventListener("keydown", (e) => {
  keys[e.key.toLowerCase()] = true;
  if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(e.key.toLowerCase())) e.preventDefault();
});
addEventListener("keyup", (e) => (keys[e.key.toLowerCase()] = false));

// ---------- 입력: 터치/마우스 드래그 ----------
let dragging = false, lastPX = 0, lastPY = 0;
canvas.addEventListener("pointerdown", (e) => {
  dragging = true; lastPX = e.clientX; lastPY = e.clientY;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove", (e) => {
  if (!dragging || state !== "playing") return;
  const rect = canvas.getBoundingClientRect();
  // 화면 픽셀 → 월드 단위 변환 (z=0 평면 기준)
  const vH = 2 * Math.tan(THREE.MathUtils.degToRad(FOV) / 2) * camera.position.z;
  const vW = vH * camera.aspect;
  player.x += ((e.clientX - lastPX) / rect.width) * vW;
  player.y -= ((e.clientY - lastPY) / rect.height) * vH;
  lastPX = e.clientX; lastPY = e.clientY;
});
addEventListener("pointerup", () => (dragging = false));
addEventListener("pointercancel", () => (dragging = false));

el.restartBtn.addEventListener("click", startGame);

// ---------- 스폰 / 발사 ----------
function spawnEnemy() {
  const roll = Math.random();
  const type = roll < 0.4 ? "cone" : roll < 0.75 ? "sign" : "barrier";
  const t = ENEMY_TYPES[type];
  const mesh = t.make();
  const y = PLAY.yMin + Math.random() * (PLAY.yMax - PLAY.yMin);
  mesh.position.set(PLAY.xMax + 2, y, 0);
  scene.add(mesh);
  enemies.push({
    type, mesh, hp: t.hp, speed: t.speed, score: t.score,
    shoots: t.shoots, wobble: t.wobble,
    x: PLAY.xMax + 2, y, baseY: y, r: mesh.userData.radius,
    wob: Math.random() * Math.PI * 2,
    shootCd: 1 + Math.random() * 1.5, flash: 0, spin: 0,
  });
}

function firePlayer() {
  const m = new THREE.Mesh(pBulletGeo, pBulletMat);
  m.position.set(player.x + 1.8, player.y + 0.3, 0);
  scene.add(m);
  pBullets.push({ mesh: m, x: player.x + 1.8, y: player.y + 0.3, r: 0.22, vx: 22, vy: 0 });
}

function fireAimed(x, y, speed) {
  const dx = player.x - x, dy = player.y - y;
  const d = Math.hypot(dx, dy) || 1;
  const m = new THREE.Mesh(eBulletGeo, eBulletMat);
  m.position.set(x, y, 0);
  scene.add(m);
  eBullets.push({ mesh: m, x, y, r: 0.28, vx: (dx / d) * speed, vy: (dy / d) * speed });
}

function explode(x, y, color, n) {
  const m = mat(color, { emissive: color, ei: 1.2 });
  for (let i = 0; i < n; i++) {
    const mesh = new THREE.Mesh(partGeo, m);
    mesh.position.set(x, y, 0);
    scene.add(mesh);
    const a = Math.random() * Math.PI * 2;
    const el2 = Math.random() * Math.PI - Math.PI / 2;
    const sp = 3 + Math.random() * 8;
    particles.push({
      mesh, x, y, z: 0,
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: Math.sin(el2) * sp * 0.4,
      life: 0.5 + Math.random() * 0.4,
    });
  }
}

// ---------- 충돌 ----------
function hitCircle(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r;
}
function hitBoss(a) {
  return Math.abs(a.x - boss.x) < boss.halfW + a.r && Math.abs(a.y - boss.y) < boss.halfH + a.r;
}

function damagePlayer() {
  if (inv > 0) return;
  lives--;
  inv = INV_TIME;
  explode(player.x, player.y, 0xff8a5b, 18);
  if (lives <= 0) endGame(false);
}

// ---------- 보스 ----------
function spawnBoss() {
  const mesh = makeBoss();
  mesh.position.set(PLAY.xMax + 6, 0.5, 0);
  scene.add(mesh);
  boss = {
    mesh, x: PLAY.xMax + 6, y: 0.5,
    halfW: mesh.userData.halfW, halfH: mesh.userData.halfH,
    hp: 40, maxHp: 40, mode: "enter", t: 0, flash: 0,
    cdSpread: 1.2, cdAimed: 0.7,
  };
  el.bossWrap.classList.remove("hidden");
}

function updateBoss(dt) {
  boss.t += dt;
  boss.flash = Math.max(0, boss.flash - dt);

  if (boss.mode === "enter") {
    boss.x -= 4 * dt;
    if (boss.x <= PLAY.xMax - 2) boss.mode = "fight";
  } else {
    boss.y = 0.75 + Math.sin(boss.t * 1.1) * (PLAY.yMax - 1.5) * 0.7;

    boss.cdSpread -= dt;
    if (boss.cdSpread <= 0) {
      boss.cdSpread = 1.4;
      for (const ang of [-0.35, 0, 0.35]) {
        const m = new THREE.Mesh(eBulletGeo, eBulletMat);
        m.position.set(boss.x - boss.halfW, boss.y, 0);
        scene.add(m);
        eBullets.push({
          mesh: m, x: boss.x - boss.halfW, y: boss.y, r: 0.28,
          vx: Math.cos(Math.PI + ang) * 9, vy: Math.sin(Math.PI + ang) * 9,
        });
      }
    }
    boss.cdAimed -= dt;
    if (boss.cdAimed <= 0) {
      boss.cdAimed = 0.9;
      fireAimed(boss.x - boss.halfW, boss.y, 11);
    }
  }

  boss.mesh.position.set(boss.x, boss.y, 0);
  boss.mesh.rotation.y = Math.sin(boss.t * 2) * 0.05;

  // 플레이어 총알 → 보스
  for (const b of pBullets) {
    if (!b.dead && hitBoss(b)) {
      b.dead = true;
      boss.hp--; boss.flash = 0.08; score += 50;
      if (boss.hp <= 0) {
        explode(boss.x, boss.y, 0xffd93b, 60);
        explode(boss.x, boss.y, 0xff4d5e, 40);
        score += 5000;
        scene.remove(boss.mesh); boss = null;
        endGame(true);
        return;
      }
    }
  }
  if (hitBoss(player)) damagePlayer();

  boss.mesh.traverse((o) => {
    if (o.isMesh && o.material.emissive) {} // 유지
  });
  el.bossBar.style.width = `${(Math.max(0, boss ? boss.hp : 0) / 40) * 100}%`;
}

// ---------- 게임 종료 ----------
function endGame(cleared) {
  state = cleared ? "clear" : "gameover";
  el.bossWrap.classList.add("hidden");
  el.overlayTitle.textContent = cleared ? "🏆 클리어!" : "게임 오버";
  el.overlayTitle.className = cleared ? "title-clear" : "title-over";
  el.overlayMsg.innerHTML = cleared
    ? `검은 클래식 카를 물리쳤습니다!<br>최종 점수: <b>${score}</b>점 · 남은 목숨: ${"♥".repeat(lives)}`
    : `목숨을 모두 잃었습니다...<br>버틴 시간: ${time.toFixed(1)}초 · 점수: <b>${score}</b>점`;
  el.restartBtn.textContent = "다시하기";
  el.overlay.classList.remove("hidden");
  setStatus(cleared ? "클리어!" : "게임 오버", cleared ? "status-clear" : "status-boss");
}

// ---------- HUD ----------
function setStatus(text, cls) {
  const key = text + cls;
  if (key === lastStatus) return;
  lastStatus = key;
  el.status.textContent = text;
  el.status.className = cls;
}

function updateHUD() {
  el.lives.textContent = "♥".repeat(Math.max(0, lives)) + "♡".repeat(Math.max(0, START_LIVES - lives));
  el.time.textContent = `${time.toFixed(0)}초`;
  el.score.textContent = score;
  if (state !== "playing") return;
  if (inv > 0) setStatus("피격! 잠시 무적", "status-warn");
  else if (boss || time >= BOSS_TIME) setStatus("⚠ 보스전!", "status-boss");
  else setStatus(`전투 중 — 보스까지 ${Math.ceil(BOSS_TIME - time)}초`, "status-ok");
}

// ---------- 업데이트 ----------
function update(dt) {
  scrollWorld(dt);
  if (playerMesh) playerMesh.rotation.z = Math.sin(performance.now() * 0.004) * 0.03;
  if (state !== "playing") return;

  time += dt;
  inv = Math.max(0, inv - dt);

  // 플레이어 이동 (키보드)
  let dx = 0, dy = 0;
  if (keys["arrowleft"] || keys["a"]) dx -= 1;
  if (keys["arrowright"] || keys["d"]) dx += 1;
  if (keys["arrowup"] || keys["w"]) dy += 1;
  if (keys["arrowdown"] || keys["s"]) dy -= 1;
  player.x += dx * PLAYER_SPEED * dt;
  player.y += dy * PLAYER_SPEED * dt;
  player.x = Math.max(PLAY.xMin, Math.min(PLAY.xMax, player.x));
  player.y = Math.max(PLAY.yMin, Math.min(PLAY.yMax, player.y));
  playerMesh.position.set(player.x, player.y, 0);
  playerMesh.rotation.x = -dy * 0.15;
  playerMesh.visible = !(inv > 0 && Math.floor(inv * 12) % 2 === 0);

  // 자동 연사
  fireT -= dt;
  if (fireT <= 0) { fireT = FIRE_INTERVAL; firePlayer(); }

  // 스폰
  if (time < BOSS_TIME) {
    spawnT -= dt;
    if (spawnT <= 0) { spawnT = Math.max(0.45, 0.95 - time * 0.007); spawnEnemy(); }
  } else if (!boss) {
    spawnBoss();
  }

  // 적 이동/공격
  for (const e of enemies) {
    e.x -= e.speed * dt;
    if (e.wobble) { e.wob += dt * 4; e.y = e.baseY + Math.sin(e.wob) * 1.5; }
    e.spin += dt * 2;
    e.mesh.rotation.y = e.spin;
    e.mesh.position.set(e.x, e.y, 0);
    e.flash = Math.max(0, e.flash - dt);
    if (e.shoots) {
      e.shootCd -= dt;
      if (e.shootCd <= 0 && e.x < PLAY.xMax - 1 && e.x > PLAY.xMin + 2) {
        e.shootCd = 1.8 + Math.random();
        fireAimed(e.x, e.y, 8);
      }
    }
  }

  // 플레이어 총알 이동 + 명중
  for (const b of pBullets) { b.x += b.vx * dt; b.mesh.position.x = b.x; }
  for (const b of pBullets) {
    if (b.dead) continue;
    for (const e of enemies) {
      if (e.hp > 0 && hitCircle(b, e)) {
        b.dead = true; e.hp--; e.flash = 0.07;
        if (e.hp <= 0) { score += e.score; explode(e.x, e.y, 0xff7f27, 14); }
        break;
      }
    }
  }

  // 적 총알 이동
  for (const b of eBullets) { b.x += b.vx * dt; b.y += b.vy * dt; b.mesh.position.set(b.x, b.y, 0); }

  // 충돌: 적 몸통 / 적 총알 → 플레이어
  if (inv <= 0) {
    for (const e of enemies) {
      if (e.hp > 0 && hitCircle(player, e)) {
        e.hp = 0; explode(e.x, e.y, 0xff7f27, 12); damagePlayer(); break;
      }
    }
    for (const b of eBullets) {
      if (!b.dead && hitCircle(player, b)) { b.dead = true; damagePlayer(); break; }
    }
  }

  // 보스
  if (boss) updateBoss(dt);

  // 파티클
  for (const p of particles) {
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    p.life -= dt;
    p.mesh.position.set(p.x, p.y, p.z);
    const s = Math.max(0.01, p.life * 2);
    p.mesh.scale.set(s, s, s);
  }

  // 정리 (씬에서 제거)
  enemies = enemies.filter((e) => {
    const keep = e.hp > 0 && e.x > PLAY.xMin - 4;
    if (!keep) scene.remove(e.mesh);
    return keep;
  });
  pBullets = pBullets.filter((b) => {
    const keep = !b.dead && b.x < PLAY.xMax + 4;
    if (!keep) scene.remove(b.mesh);
    return keep;
  });
  eBullets = eBullets.filter((b) => {
    const keep = !b.dead && b.x > PLAY.xMin - 4 && b.x < PLAY.xMax + 4 && b.y > PLAY.yMin - 4 && b.y < PLAY.yMax + 4;
    if (!keep) scene.remove(b.mesh);
    return keep;
  });
  particles = particles.filter((p) => {
    const keep = p.life > 0;
    if (!keep) scene.remove(p.mesh);
    return keep;
  });
}

// ---------- 메인 루프 ----------
const clock = new THREE.Clock();
function loop() {
  const dt = Math.min(0.05, clock.getDelta());
  update(dt);
  renderer.render(scene, camera);
  updateHUD();
  requestAnimationFrame(loop);
}

// ---------- 시작 ----------
resize();
reset();
started = true;
el.loading.classList.add("hidden");
loop();

// 디버그/검증용
window.__game = {
  get state() { return state; },
  get time() { return time; },
  get lives() { return lives; },
  get score() { return score; },
  get enemies() { return enemies.length; },
  get boss() { return boss ? boss.hp : null; },
  startGame, update,
  setLives(n) { lives = n; },
  setInv(n) { inv = n; },
  damagePlayer,
};

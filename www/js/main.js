// ===========================================================================
// STATE GLOBAL, MENU AWAL, LOOP SIMULASI UTAMA & RENDERING EFEK
// ===========================================================================
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

let currentLevelIdx = 0;
let inStartMenu = true;
let gameSpeed = 1;
let paused = false;
let currentLevel = null;

// Tingkat kesulitan (dipilih di menu utama, diingat di perangkat)
let currentDifficulty = 'medium';
try {
  const savedDiff = localStorage.getItem('castle_difficulty');
  if (savedDiff && DIFFICULTIES[savedDiff]) currentDifficulty = savedDiff;
} catch (e) {}

function getDiff() {
  return DIFFICULTIES[currentDifficulty] || DIFFICULTIES.medium;
}

window.setDifficulty = function (key) {
  if (!DIFFICULTIES[key]) return;
  currentDifficulty = key;
  try { localStorage.setItem('castle_difficulty', key); } catch (e) {}
  refreshDifficultyUI();
};

function refreshDifficultyUI() {
  document.querySelectorAll('.diff-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.diff === currentDifficulty);
  });
  const d = document.getElementById('diff-desc');
  if (d) d.textContent = getDiff().desc;
}
let gameOver = false;
let coins = 50;
let enemyCoins = 50;
let aiTimer = 0;
let hammerFxTimer = 0;
let healFxTimer = 0;
let animTime = 0;
let shownCoins = 150;
let coinTickT = 0;

let buildings = [];
let curvedRoads = [];
let mapBridges = [];
let decor = [];
let units = [];
let projectiles = [];
let particles = [];
let floatingTexts = [];
let waypointsVisual = [];
let slashEffects = [];
let gateEffects = [];

let popupBuildingId = null;
let isBoxSelecting = false;
let isCommandDragging = false;
let dragStart = { x: 0, y: 0 };
let dragCurrent = { x: 0, y: 0 };
let nextUnitId = 1;

let cameraZoom = 1.0;
let cameraPanX = 0;
let cameraPanY = 0;

// Canvas memenuhi seluruh area game. Skala dasar = "cover": peta selalu memenuhi layar tanpa area kosong.
let viewW = 360, viewH = 640, viewDpr = 1;
function getBaseScale() { return Math.max(viewW / WORLD_W, viewH / WORLD_H); }
function getViewScale() { return getBaseScale() * cameraZoom; }

function clampCameraPan() {
  const vs = getViewScale();
  const maxPanX = Math.max(0, (WORLD_W - viewW / vs) / 2);
  const maxPanY = Math.max(0, (WORLD_H - viewH / vs) / 2);
  cameraPanX = Math.max(-maxPanX, Math.min(maxPanX, cameraPanX));
  cameraPanY = Math.max(-maxPanY, Math.min(maxPanY, cameraPanY));
}

function updateZoomHUD() {
  const zoomBtn = document.getElementById('zoom-display');
  if (zoomBtn) {
    zoomBtn.textContent = `${Math.round(cameraZoom * 100)}%`;
  }
}

window.setCameraZoom = function (newZoom, nextPanX = null, nextPanY = null, focusWorld = null) {
  const clampedZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(newZoom * 100) / 100));

  if (focusWorld && nextPanX === null && nextPanY === null) {
    // Jaga titik kursor tetap berada di posisi layar yang sama saat zoom in/out
    const r = cameraZoom / clampedZoom;
    cameraPanX = focusWorld.x - WORLD_W / 2 - (focusWorld.x - WORLD_W / 2 - cameraPanX) * r;
    cameraPanY = focusWorld.y - WORLD_H / 2 - (focusWorld.y - WORLD_H / 2 - cameraPanY) * r;
  } else {
    if (nextPanX !== null) cameraPanX = nextPanX;
    if (nextPanY !== null) cameraPanY = nextPanY;
  }

  cameraZoom = clampedZoom;
  clampCameraPan();
  updateZoomHUD();

  if (popupBuildingId !== null) {
    const b = buildings.find(item => item.id === popupBuildingId);
    if (b) positionBuildingPopup(b);
  }
};

window.adjustZoom = function (delta) {
  setCameraZoom(cameraZoom + delta);
};

window.resetZoom = function () {
  cameraZoom = 1.0;
  cameraPanX = -1e9; // mulai dari sisi kiri (markas biru); jika peta muat penuh di layar, otomatis di tengah
  cameraPanY = 0;
  clampCameraPan();
  updateZoomHUD();
  if (popupBuildingId !== null) {
    const b = buildings.find(item => item.id === popupBuildingId);
    if (b) positionBuildingPopup(b);
  }
};

// ===========================================================================
// MENU AWAL & TABEL STATISTIK KELOMPOK PASUKAN SERTA HP CASTLE
// ===========================================================================
function populateStatsMenu() {
  const container = document.getElementById('stats-content-scroll');
  if (!container) return;

  const cCfg = BUILDING_TYPES.castle;
  const hpLv1 = cCfg.maxHp;
  const hpLv2 = hpLv1 + Math.round(hpLv1 * 0.35);
  const hpLv3 = hpLv2 + Math.round(hpLv1 * 0.35);

  let html = `
    <div class="stats-note-box">
      <strong>Mekanik Kelompok:</strong> 1x rekrut memunculkan 1 kelompok lengkap. Jika HP berkurang, jumlah anggota &amp; <em>damage</em> serangan ikut berkurang secara proporsional, dan akan pulih kembali saat masuk ke dalam Castle.
    </div>

    <div class="stats-section-title">🏰 Bangunan: Castle</div>
    <div class="stat-card">
      <div class="stat-card-top">
        <span class="stat-card-name">🏰 Castle (Semua Titik)</span>
        <span class="stat-card-badge">HP Lv.1: ${hpLv1}</span>
      </div>
      <div class="stat-grid">
        <span>❤️ HP Lv.1: <strong>${hpLv1}</strong></span>
        <span>🏹 Menara Lv.1: <strong>${cCfg.towerDamage[0]} DMG • ${cCfg.towerRange[0]}px</strong></span>
        <span>❤️ HP Lv.2: <strong>${hpLv2}</strong></span>
        <span>🏹 Menara Lv.2: <strong>${cCfg.towerDamage[1]} DMG • ${cCfg.towerRange[1]}px</strong></span>
        <span>❤️ HP Lv.3: <strong>${hpLv3}</strong></span>
        <span>🏹 Menara Lv.3: <strong>${cCfg.towerDamage[2]} DMG • ${cCfg.towerRange[2]}px</strong></span>
        <span>💰 Koin: <strong>+${cCfg.income}/dtk (tetap)</strong></span>
        <span>⏱️ Tembak Menara: <strong>${cCfg.fireRate}s</strong></span>
        <span>🎫 Slot Pasukan: <strong>+${SLOTS_PER_BUILDING}/Castle</strong></span>
        <span>🔓 Ksatria &amp; Ketapel: <strong>Castle Lv.2</strong></span>
        <span>🔨 Bangun/Klp: <strong>+${BUILD_HP_PER_SQUAD_SEC} HP/dtk</strong></span>
        <span>💚 Regen Pasukan: <strong>+${HEAL_HP_PER_SEC} HP/dtk</strong></span>
      </div>
    </div>

    <div class="stats-section-title">✨ Skill (Mana +${MANA_REGEN}/dtk, maks ${MANA_MAX}; tanpa cooldown)</div>
    ${Object.keys(SKILLS).map(k => {
      const S = SKILLS[k];
      return `
    <div class="stat-card">
      <div class="stat-card-top">
        <span class="stat-card-name">${S.icon} ${S.name} (${S.key})</span>
        <span class="stat-card-badge">Castle Lv.${S.unlockLevel}</span>
      </div>
      <div class="stat-grid">
        <span>🔷 Biaya Mana: <strong>${S.cost}</strong></span>
        <span>🎯 Bidik: <strong>${S.needsTarget ? 'Pilih lokasi' : 'Otomatis'}</strong></span>
      </div>
      <div class="stats-note-box" style="margin-top:6px;">${S.desc}</div>
    </div>`;
    }).join('')}

    <div class="stats-section-title">⚔️ Daftar Statistik Semua Kelompok Pasukan</div>
  `;

  Object.keys(UNIT_TYPES).forEach(key => {
    const u = UNIT_TYPES[key];
    const hpPerMember = Math.round((u.maxHp / u.squadSize) * 10) / 10;
    const dmgPerMember = Math.round((u.damage / u.squadSize) * 10) / 10;
    html += `
      <div class="stat-card">
        <div class="stat-card-top">
          <span class="stat-card-name">${u.icon} ${u.name} (${u.squadSize} ${u.memberLabel}/Klp)</span>
          <span class="stat-card-badge">Harga: ${u.cost} 🪙</span>
        </div>
        <div class="stat-grid">
          <span>👥 Ukuran Klp: <strong>${u.squadSize} ${u.memberLabel}</strong></span>
          <span>👟 Kecepatan: <strong>${u.speed}${u.chargeMult ? ` (serbu ${Math.round(u.speed * u.chargeMult)})` : ''}</strong></span>
          <span>🎫 Slot: <strong>${u.slots}</strong>${u.unlockLevel ? ` • 🔒 Castle Lv.${u.unlockLevel}` : ''}</span>
          <span>❤️ HP Penuh: <strong>${u.maxHp}</strong> (${hpPerMember}/org)</span>
          <span>⚔️ Serangan Penuh: <strong>${u.damage}</strong> (${dmgPerMember}/org)</span>
          <span>🏰 Dmg Castle: <strong>${u.buildingMult}x (${Math.round(u.damage * u.buildingMult)})</strong></span>
          <span>🎯 Jarak / Jeda: <strong>${u.range}px / ${u.cooldown}s</strong></span>
        </div>
      </div>
    `;
  });

  container.innerHTML = html;
}

// Navigasi antar layar menu: main | play | options | stats
const MENU_VIEW_IDS = {
  main: 'menu-main-view',
  play: 'menu-mode-view',
  options: 'menu-options-view',
  stats: 'menu-stats-view'
};
let currentMenuView = 'main';

window.showMenuView = function (name) {
  if (!MENU_VIEW_IDS[name]) name = 'main';
  if (name === 'stats') populateStatsMenu();
  if (name === 'play') { populateModeList(); refreshDifficultyUI(); }
  if (name === 'options') refreshSoundLabel();
  Object.keys(MENU_VIEW_IDS).forEach(k => {
    const el = document.getElementById(MENU_VIEW_IDS[k]);
    if (el) el.style.display = (k === name) ? 'flex' : 'none';
  });
  currentMenuView = name;
};

// Kompatibilitas nama lama
window.toggleStatsView = function (show) { showMenuView(show ? 'stats' : 'main'); };

function refreshSoundLabel() {
  const btn = document.getElementById('opt-sound-btn');
  if (btn) btn.textContent = soundEnabled ? '🔊 Suara: Nyala' : '🔇 Suara: Mati';
}

// Keluar dari aplikasi (APK Capacitor); di browser biasa hanya bisa menutup tab yang dibuka script
window.quitGame = function () {
  try {
    const cap = window.Capacitor;
    const appPlugin = cap && cap.Plugins && cap.Plugins.App;
    if (appPlugin && appPlugin.exitApp) { appPlugin.exitApp(); return; }
    if (navigator.app && navigator.app.exitApp) { navigator.app.exitApp(); return; }
  } catch (e) {}
  window.close();
};

// Tombol Back Android: dari sub-menu kembali ke menu utama
try {
  const appPlugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
  if (appPlugin && appPlugin.addListener) {
    appPlugin.addListener('backButton', () => {
      if (inStartMenu) {
        if (currentMenuView !== 'main') showMenuView('main');
      } else if (!gameOver) {
        togglePause(!paused);
      }
    });
  }
} catch (e) {}

// Layar pilih mode peta (muncul saat PLAY ditekan)
function populateModeList() {
  const list = document.getElementById('mode-list');
  if (!list) return;
  list.innerHTML = MAP_MODES.map(m => {
    const st = m.style ? ROAD_STYLES[m.style] : null;
    const swatch = st
      ? `<span class="mode-swatch" style="background:${st.swatch}"></span><span>${st.name}</span>`
      : ['dirt', 'stone', 'grass'].map(k => `<span class="mode-swatch" style="background:${ROAD_STYLES[k].swatch}"></span>`).join('') + '<span>Gaya diundi</span>';
    return `
      <button class="mode-card${m.id === selectedMapMode ? ' last' : ''}" onclick="startGameFromMenu('${m.id}')">
        <div class="mode-ico">${m.icon}</div>
        <div class="mode-body">
          <div class="mode-name">${m.name}${m.id === selectedMapMode ? ' <em>terakhir dipakai</em>' : ''}</div>
          <div class="mode-desc">${m.desc}</div>
          <div class="mode-tags">${swatch}</div>
        </div>
      </button>`;
  }).join('');
}

window.showModeView = function (show) { showMenuView(show ? 'play' : 'main'); };

window.startGameFromMenu = function (modeId) {
  if (modeId && MAP_MODES.some(m => m.id === modeId)) {
    selectedMapMode = modeId;
    try { localStorage.setItem('castle_map_mode', modeId); } catch (e) {}
  }
  showMenuView('main');
  inStartMenu = false;
  document.body.classList.remove('in-menu');
  const menuOverlay = document.getElementById('start-menu-overlay');
  if (menuOverlay) menuOverlay.style.display = 'none';
  loadLevel(0, true);
  SFX.order();
};

window.returnToMainMenu = function () {
  inStartMenu = true;
  document.body.classList.add('in-menu');
  paused = false;
  const po = document.getElementById('pause-overlay');
  if (po) po.style.display = 'none';
  shownCoins = Math.floor(coins);
  coinTickT = 0;
  resetZoom();
  hideBuildingPopup();
  cancelSkillAim();
  document.getElementById('modal-overlay').style.display = 'none';
  showMenuView('main');
  const menuOverlay = document.getElementById('start-menu-overlay');
  if (menuOverlay) menuOverlay.style.display = 'flex';
};

// ===========================================================================
// PENYESUAIAN CANVAS POTRET & INISIALISASI LEVEL
// ===========================================================================
function fitCanvasToContainer() {
  const container = document.getElementById('game-container');
  if (!container) return;
  viewW = Math.max(1, container.clientWidth);
  viewH = Math.max(1, container.clientHeight);
  viewDpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.style.width = viewW + 'px';
  canvas.style.height = viewH + 'px';
  canvas.width = Math.floor(viewW * viewDpr);
  canvas.height = Math.floor(viewH * viewDpr);
  clampCameraPan();
}

window.loadLevel = function (idx = 0, newMap = true) {
  currentLevelIdx = 0;
  if (newMap || !currentLevel) {
    fitWorldToScreen(viewW / viewH);
    currentLevel = generateRandomLevel();
  }
  const lvl = currentLevel;
  gameOver = false;
  paused = false;
  const po = document.getElementById('pause-overlay');
  if (po) po.style.display = 'none';
  const D = getDiff();
  coins = D.startCoins;
  enemyCoins = D.enemyStartCoins;
  aiTimer = D.aiStartDelay;
  resetSkills();
  hammerFxTimer = 0;
  healFxTimer = 0;

  units = [];
  projectiles = [];
  particles = [];
  floatingTexts = [];
  waypointsVisual = [];
  slashEffects = [];
  gateEffects = [];
  decor = lvl.decor.map(d => ({ ...d }));

  const riverX = lvl.riverX || 990;

  buildings = lvl.nodes.map(n => {
    const cfg = BUILDING_TYPES[n.type];
    const jitterX = (Math.random() - 0.5) * 76;
    const jitterY = (Math.random() - 0.5) * 64;

    let nx = Math.max(115, Math.min(WORLD_W - 115, n.x + jitterX));
    let ny = Math.max(150, Math.min(WORLD_H - 130, n.y + jitterY));

    if (Math.abs(nx - riverX) < 135) {
      nx = nx < riverX ? riverX - 135 : riverX + 135;
    }

    return {
      id: n.id,
      type: n.type,
      team: n.team,
      x: nx,
      y: ny,
      level: 1,
      hp: cfg.maxHp,
      maxHp: cfg.maxHp,
      radius: cfg.radius,
      isConstructing: false,
      fireCooldown: 0,
      sortieCooldown: 0,
      lastDamageTime: 0,
      hitFlash: 0,
      hitShake: 0
    };
  });

  const roadData = buildRandomizedRoads(lvl, buildings);
  curvedRoads = roadData.roads;
  mapBridges = roadData.bridges;

  resetZoom();
  hideBuildingPopup();
  document.getElementById('modal-overlay').style.display = 'none';
  setSpeed(1);
  updateTopHUD();
  showHelpToast();
};

// Ulangi di peta yang sama
window.restartLevel = function () {
  loadLevel(0, false);
};

// Main di peta acak yang baru
window.playNewMap = function () {
  loadLevel(0, true);
};

function showHelpToast() {
  const t = document.getElementById('help-toast');
  if (!t) return;
  t.classList.remove('hidden');
  clearTimeout(showHelpToast._t);
  showHelpToast._t = setTimeout(() => t.classList.add('hidden'), 7000);
}

// Satu tombol kecepatan: 1x <-> 2x
window.setSpeed = function (spd) {
  gameSpeed = spd === 2 ? 2 : 1;
  const btn = document.getElementById('speed-btn');
  if (btn) {
    btn.textContent = gameSpeed === 2 ? '⏩ 2x' : '1x';
    btn.classList.toggle('fast', gameSpeed === 2);
  }
};

window.toggleSpeed = function () {
  setSpeed(gameSpeed === 1 ? 2 : 1);
  SFX.order();
};

window.togglePause = function (state) {
  if (inStartMenu || gameOver) return;
  paused = typeof state === 'boolean' ? state : !paused;
  const po = document.getElementById('pause-overlay');
  if (po) po.style.display = paused ? 'flex' : 'none';
  if (paused) {
    cancelSkillAim();
    isBoxSelecting = false;
    isCommandDragging = false;
    hideBuildingPopup();
  }
};

function getIncomePerSecond(team) {
  let total = 0;
  for (const b of buildings) {
    if (b.team === team && !b.isConstructing) {
      // Pendapatan datar per Castle yang sudah jadi (upgrade tidak menambah koin)
      total += BUILDING_TYPES[b.type].income;
    }
  }
  return total;
}

function updateTopHUD() {
  // Koin bertambah di tampilan tiap 1 detik; pengeluaran langsung terlihat
  const realCoins = Math.floor(coins);
  if (realCoins < shownCoins) shownCoins = realCoins;
  document.getElementById('coin-display').textContent = shownCoins;
  document.getElementById('income-display').textContent = `(+${getIncomePerSecond('blue')})`;

  const blueSquads = units.filter(u => u.team === 'blue');
  const slotUsed = getTeamSlotsUsed('blue');
  const slotLimit = getTeamSlotLimit('blue');
  const unitCountEl = document.getElementById('unit-count-display');
  unitCountEl.textContent = `${slotUsed}/${slotLimit}`;
  if (unitCountEl.parentElement) {
    unitCountEl.parentElement.classList.toggle('full', slotUsed >= slotLimit);
  }

  const stanceBar = document.getElementById('stance-bar');
  if (stanceBar) {
    const sel = blueSquads.filter(u => u.selected);
    stanceBar.style.display = sel.length > 0 ? 'flex' : 'none';
    const allAgg = sel.length > 0 && sel.every(u => u.stance !== 'hold');
    const allHold = sel.length > 0 && sel.every(u => u.stance === 'hold');
    document.getElementById('stance-aggressive').classList.toggle('active', allAgg);
    document.getElementById('stance-hold').classList.toggle('active', allHold);
  }
}

window.setStance = function (stance) {
  units.forEach(u => {
    if (u.team === 'blue' && u.selected) {
      u.stance = stance;
      u.holdSet = false;
    }
  });
  SFX.order();
  updateTopHUD();
};

function followWaypoints(u, dt) {
  const wp = u.waypoints[0];
  const dist = Math.hypot(wp.x - u.x, wp.y - u.y);
  if (dist < 28) {
    u.waypoints.shift();
    if (u.waypoints.length === 0) u.forcedMove = false;
  } else {
    moveToward(u, wp.x, wp.y, dt);
  }
}

// Kecepatan efektif: unit dengan chargeMult (Ksatria) ngebut saat mengejar target dalam sikap Agresif
function getUnitMoveSpeed(u) {
  const cfg = UNIT_TYPES[u.type];
  let spd = u.speed;
  if (u.charging && cfg.chargeMult && u.stance !== 'hold') spd *= cfg.chargeMult;
  // Seruan Perang: pasukan di luar Castle lebih cepat
  if (u.insideBuildingId === null && teamBuffs[u.team] && teamBuffs[u.team].warCry > 0) spd *= SKILLS.warCry.speedMult;
  return spd;
}

function moveToward(u, tx, ty, dt) {
  const dx = tx - u.x;
  const dy = ty - u.y;
  const dist = Math.hypot(dx, dy);
  if (dist > 1) {
    const spd = getUnitMoveSpeed(u);
    u.x += (dx / dist) * spd * dt;
    u.y += (dy / dist) * spd * dt;
  }
}

function checkWinCondition() {
  const blueBuildings = buildings.filter(b => b.team === 'blue').length;
  const redBuildings = buildings.filter(b => b.team === 'red').length;

  if (redBuildings === 0) {
    gameOver = true;
    hideBuildingPopup();
    cancelSkillAim();
    SFX.capture();
    document.getElementById('modal-title').textContent = '🏆 KEMENANGAN!';
    document.getElementById('modal-title').style.color = '#4ade80';
    document.getElementById('modal-desc').textContent =
      `Selamat! Kamu berhasil menaklukkan seluruh Castle kerajaan musuh. (Tingkat: ${getDiff().name})`;
    document.getElementById('modal-overlay').style.display = 'flex';
  } else if (blueBuildings === 0) {
    gameOver = true;
    hideBuildingPopup();
    cancelSkillAim();
    document.getElementById('modal-title').textContent = '💀 KERAJAAN RUNTUH';
    document.getElementById('modal-title').style.color = '#f87171';
    document.getElementById('modal-desc').textContent =
      `Seluruh Castle milikmu telah dihancurkan musuh. Coba atur ulang strategi pasukanmu! (Tingkat: ${getDiff().name})`;
    document.getElementById('modal-overlay').style.display = 'flex';
  }
}

function update(dt) {
  if (inStartMenu || gameOver || paused) return;
  const simDt = dt * gameSpeed;
  animTime += simDt;
  hammerFxTimer += simDt;
  healFxTimer += simDt;

  coins += getIncomePerSecond('blue') * simDt;
  coinTickT += simDt;
  if (coinTickT >= 1) {
    coinTickT -= 1;
    shownCoins = Math.floor(coins);
  }
  enemyCoins += getIncomePerSecond('red') * getDiff().enemyIncomeMult * simDt;

  updateEnemyAI(simDt);
  updateSkills(simDt);

  // Update Castle, pembangunan, regenerasi pasukan & pertahanan panah
  let playHammerSound = false;
  for (const b of buildings) {
    b.lastDamageTime += simDt;
    b.sortieCooldown = Math.max(0, b.sortieCooldown - simDt);
    b.hitFlash = Math.max(0, b.hitFlash - simDt * 4.5);
    b.hitShake = Math.max(0, b.hitShake - simDt * 5.0);

    const insideSquads = getUnitsInsideBuilding(b.id, b.team);

    insideSquads.forEach((u, idx) => {
      const slot = getCourtyardSlotPosition(b, idx, insideSquads.length);
      u.x += (slot.x - u.x) * Math.min(1, simDt * 12);
      u.y += (slot.y - u.y) * Math.min(1, simDt * 12);
    });

    if (insideSquads.length > 0) {
      if (b.hp < b.maxHp) {
        const buildRate = insideSquads.reduce((sum, sq) => sum + getSquadBuildRate(sq), 0);
        b.hp = Math.min(b.maxHp, b.hp + buildRate * simDt);

        if (hammerFxTimer >= 0.45) {
          spawnParticles(
            b.x + (Math.random() - 0.5) * b.radius,
            b.y + (Math.random() - 0.5) * b.radius,
            '#fbbf24',
            4
          );
          if (b.team === 'blue') playHammerSound = true;
        }

        if (b.hp >= b.maxHp) {
          b.hp = b.maxHp;
          if (b.isConstructing) {
            b.isConstructing = false;
            spawnParticles(b.x, b.y, '#4ade80', 24);
            addFloatingText(b.x, b.y - b.radius - 20, '✨ CASTLE SELESAI!', '#4ade80');
            if (b.team === 'blue') {
              SFX.built();
              if (popupBuildingId === b.id) buildPopupDOM(b.id);
            }
          }
        }
      } else {
        // Regenerasi HP & memulihkan kembali anggota kelompok yang hilang
        let anyHealed = false;
        insideSquads.forEach(u => {
          if (u.hp < u.maxHp) {
            u.hp = Math.min(u.maxHp, u.hp + HEAL_HP_PER_SEC * simDt);
            anyHealed = true;
          }
        });
        if (anyHealed && healFxTimer >= 0.65) {
          spawnParticles(b.x, b.y, '#4ade80', 5);
        }
      }
    }

    const cfg = BUILDING_TYPES[b.type];
    if (b.team !== 'neutral' && !b.isConstructing && cfg.range > 0) {
      b.fireCooldown -= simDt;
      if (b.fireCooldown <= 0) {
        const enemyTeam = b.team === 'blue' ? 'red' : 'blue';
        let nearest = null;
        let bestDist = getTowerRange(b);
        for (const u of units) {
          if (u.team === enemyTeam && u.insideBuildingId === null) {
            const d = Math.hypot(u.x - b.x, u.y - b.y);
            if (d <= bestDist) {
              bestDist = d;
              nearest = u;
            }
          }
        }
        if (nearest) {
          b.fireCooldown = cfg.fireRate;
          projectiles.push({
            x: b.x,
            y: b.y - 22,
            originX: b.x,
            originY: b.y,
            targetUnitId: nearest.id,
            targetBuildingId: null,
            speed: 410,
            damage: getTowerDamage(b),
            team: b.team,
            isBoulder: false,
            isVisualOnly: false
          });
          if (b.team === 'blue') SFX.arrow();
        }
      }
    }
  }

  if (hammerFxTimer >= 0.45) {
    hammerFxTimer = 0;
    if (playHammerSound) SFX.hammer();
  }
  if (healFxTimer >= 0.65) {
    healFxTimer = 0;
  }

  // Pergerakan & Pertempuran Kelompok Pasukan
  for (const u of units) {
    u.attackTimer = Math.max(0, u.attackTimer - simDt);
    u.charging = false;

    if (u.insideBuildingId !== null) {
      u.holdSet = false;
      continue;
    }

    if (u.enterBuildingId !== null) {
      const destB = buildings.find(b => b.id === u.enterBuildingId);
      if (!destB || destB.team !== u.team) {
        u.enterBuildingId = null;
        u.forcedMove = false;
      } else {
        const distToB = Math.hypot(destB.x - u.x, destB.y - u.y);
        if (distToB <= destB.radius + 20) {
          u.insideBuildingId = destB.id;
          u.enterBuildingId = null;
          u.waypoints = [];
          u.forcedMove = false;
          spawnGatePulse(destB.x, destB.y, 'enter');
          spawnParticles(destB.x, destB.y, u.team === 'blue' ? '#38bdf8' : '#f87171', 9);
          if (u.team === 'blue') {
            SFX.enter();
            addFloatingText(destB.x, destB.y - destB.radius - 14, 'MASUK ⬇', '#38bdf8');
            if (popupBuildingId === destB.id) buildPopupDOM(destB.id);
          }
          continue;
        } else if (u.waypoints.length > 0) {
          followWaypoints(u, simDt);
          continue;
        } else {
          moveToward(u, destB.x, destB.y, simDt);
          continue;
        }
      }
    }

    let targetUnit = u.targetUnitId ? units.find(t => t.id === u.targetUnitId && t.insideBuildingId === null) : null;
    if (!targetUnit) u.targetUnitId = null;

    let targetBuilding = u.targetBuildingId !== null ? buildings.find(b => b.id === u.targetBuildingId) : null;
    if (!targetBuilding || targetBuilding.team === u.team) {
      u.targetBuildingId = null;
      targetBuilding = null;
    }

    // Sikap: Tahan posisi hanya menyerang yang masuk jangkauan & kembali ke titik awal
    const isHold = u.stance === 'hold';
    if (isHold) {
      if (u.waypoints.length > 0 || u.forcedMove || u.targetUnitId || u.targetBuildingId !== null) {
        u.holdSet = false;
      } else if (!u.holdSet) {
        u.holdX = u.x;
        u.holdY = u.y;
        u.holdSet = true;
      }
    }
    const aggroRadius = Math.max(u.range + 120, 270);

    if (!targetUnit && !u.forcedMove) {
      let closestEnemy = null;
      let closestDist = Infinity;
      for (const other of units) {
        if (other.team !== u.team && other.insideBuildingId === null) {
          const d = Math.hypot(other.x - u.x, other.y - u.y);
          const limit = isHold ? u.range + other.radius : aggroRadius;
          if (d < limit && d < closestDist) {
            closestDist = d;
            closestEnemy = other;
          }
        }
      }
      if (closestEnemy) {
        targetUnit = closestEnemy;
      } else if (!targetBuilding && u.waypoints.length === 0) {
        let closestB = null;
        let bestBDist = isHold ? u.range + 12 : u.range + 180;
        for (const b of buildings) {
          if (b.team !== u.team) {
            const d = Math.hypot(b.x - u.x, b.y - u.y) - b.radius;
            if (d < bestBDist) {
              bestBDist = d;
              closestB = b;
            }
          }
        }
        if (closestB) targetBuilding = closestB;
      }
    }

    const aliveCount = getAliveMemberCount(u);
    const effectiveDmg = getEffectiveDamage(u);

    if (targetUnit) {
      const dist = Math.hypot(targetUnit.x - u.x, targetUnit.y - u.y);
      if (dist <= u.range + targetUnit.radius + (u.type === 'archer' ? 0 : 75)) {
        u.combatT = 1.4; u.fx = targetUnit.x; u.fy = targetUnit.y; u.fr = 10;
      }
      if (dist <= u.range + targetUnit.radius) {
        if (u.attackTimer <= 0) {
          u.attackTimer = u.cooldown;
          if (u.type === 'archer') {
            // Panah utama membawa damage kelompok + panah voli visual sesuai sisa pemanah
            projectiles.push({
              x: u.x,
              y: u.y - 6,
              originX: u.x,
              originY: u.y,
              targetUnitId: targetUnit.id,
              targetBuildingId: null,
              speed: 415,
              damage: effectiveDmg,
              team: u.team,
              isBoulder: false,
              isVisualOnly: false
            });
            const extraArrows = Math.min(3, Math.max(0, aliveCount - 1));
            for (let a = 0; a < extraArrows; a++) {
              projectiles.push({
                x: u.x + (Math.random() - 0.5) * 22,
                y: u.y + (Math.random() - 0.5) * 14,
                originX: u.x,
                originY: u.y,
                targetUnitId: targetUnit.id,
                targetBuildingId: null,
                speed: 390 + Math.random() * 45,
                damage: 0,
                team: u.team,
                isBoulder: false,
                isVisualOnly: true
              });
            }
            if (u.team === 'blue') SFX.arrow();
          } else if (u.type === 'catapult') {
            projectiles.push({
              x: u.x,
              y: u.y - 6,
              originX: u.x,
              originY: u.y,
              targetUnitId: targetUnit.id,
              targetBuildingId: null,
              speed: 300,
              damage: effectiveDmg,
              team: u.team,
              isBoulder: true,
              isVisualOnly: false
            });
            if (u.team === 'blue') SFX.catapult();
          } else {
            applyDamageToSquad(targetUnit, effectiveDmg);
            const slashCount = aliveCount >= 5 ? 3 : (aliveCount >= 2 ? 2 : 1);
            spawnSwordSlash(u.x, u.y, targetUnit.x, targetUnit.y, u.team, slashCount);
            spawnParticles(targetUnit.x, targetUnit.y, '#f87171', 5);
            addFloatingText(targetUnit.x, targetUnit.y - 22, `-${effectiveDmg}`, '#fca5a5');
            if (u.team === 'blue') SFX.hit();
          }
        }
      } else {
        u.charging = true;
        moveToward(u, targetUnit.x, targetUnit.y, simDt);
      }
    } else if (targetBuilding) {
      const dist = Math.hypot(targetBuilding.x - u.x, targetBuilding.y - u.y);
      if (dist <= u.range + targetBuilding.radius + 12) {
        u.combatT = 1.4; u.fx = targetBuilding.x; u.fy = targetBuilding.y; u.fr = targetBuilding.radius + 4;
        u.waypoints = [];
        if (u.attackTimer <= 0) {
          u.attackTimer = u.cooldown;
          const bDmg = Math.max(1, Math.round(effectiveDmg * u.buildingMult));
          if (u.type === 'archer') {
            projectiles.push({
              x: u.x,
              y: u.y - 6,
              originX: u.x,
              originY: u.y,
              targetUnitId: null,
              targetBuildingId: targetBuilding.id,
              speed: 415,
              damage: bDmg,
              team: u.team,
              isBoulder: false,
              isVisualOnly: false
            });
            const extraArrows = Math.min(3, Math.max(0, aliveCount - 1));
            for (let a = 0; a < extraArrows; a++) {
              projectiles.push({
                x: u.x + (Math.random() - 0.5) * 22,
                y: u.y + (Math.random() - 0.5) * 14,
                originX: u.x,
                originY: u.y,
                targetUnitId: null,
                targetBuildingId: targetBuilding.id,
                speed: 390 + Math.random() * 45,
                damage: 0,
                team: u.team,
                isBoulder: false,
                isVisualOnly: true
              });
            }
            if (u.team === 'blue') SFX.arrow();
          } else if (u.type === 'catapult') {
            projectiles.push({
              x: u.x,
              y: u.y - 6,
              originX: u.x,
              originY: u.y,
              targetUnitId: null,
              targetBuildingId: targetBuilding.id,
              speed: 300,
              damage: bDmg,
              team: u.team,
              isBoulder: true,
              isVisualOnly: false
            });
            if (u.team === 'blue') SFX.catapult();
          } else {
            damageBuilding(targetBuilding, bDmg, u.team, { x: u.x, y: u.y });
            const slashCount = aliveCount >= 5 ? 3 : (aliveCount >= 2 ? 2 : 1);
            spawnSwordSlash(u.x, u.y, targetBuilding.x, targetBuilding.y, u.team, slashCount);
            spawnParticles(
              targetBuilding.x + (u.x - targetBuilding.x) * 0.55,
              targetBuilding.y + (u.y - targetBuilding.y) * 0.55,
              '#fbbf24',
              6
            );
            if (u.team === 'blue') SFX.hit();
          }
        }
      } else if (u.waypoints.length > 0) {
        u.charging = true;
        followWaypoints(u, simDt);
      } else {
        u.charging = true;
        moveToward(u, targetBuilding.x, targetBuilding.y, simDt);
      }
    } else if (u.waypoints.length > 0) {
      followWaypoints(u, simDt);
    } else if (isHold && u.holdSet && Math.hypot(u.holdX - u.x, u.holdY - u.y) > 8) {
      moveToward(u, u.holdX, u.holdY, simDt);
    }
  }

  for (const u of units) {
    if (u.charging && UNIT_TYPES[u.type].chargeMult && u.stance !== 'hold' && Math.random() < simDt * 9) {
      spawnParticles(u.x, u.y + 12, '#fde68a', 1);
    }
  }

  units = units.filter(u => u.hp > 0);

  // Update Proyektil
  for (const p of projectiles) {
    let tx = null;
    let ty = null;
    let tUnit = null;
    let tBuild = null;

    if (p.targetUnitId) {
      tUnit = units.find(u => u.id === p.targetUnitId && u.insideBuildingId === null);
      if (tUnit) {
        tx = tUnit.x;
        ty = tUnit.y;
      }
    } else if (p.targetBuildingId !== null) {
      tBuild = buildings.find(b => b.id === p.targetBuildingId);
      if (tBuild) {
        tx = tBuild.x;
        ty = tBuild.y;
      }
    }

    if (tx === null) {
      p.dead = true;
      continue;
    }

    const dx = tx - p.x;
    const dy = ty - p.y;
    const dist = Math.hypot(dx, dy);
    p.angle = Math.atan2(dy, dx);

    if (dist <= p.speed * simDt + 12) {
      p.dead = true;
      if (p.isVisualOnly) continue;

      if (tUnit) {
        applyDamageToSquad(tUnit, p.damage);
        spawnParticles(tUnit.x, tUnit.y, p.isBoulder ? '#f97316' : '#fef08a', p.isBoulder ? 12 : 5);
        addFloatingText(tUnit.x, tUnit.y - 22, `-${p.damage}`, p.isBoulder ? '#fb923c' : '#fef08a');
        if (p.isBoulder) spawnGatePulse(tUnit.x, tUnit.y, 'impact');
      } else if (tBuild && tBuild.team !== p.team) {
        const attackerOrigin = p.originX !== undefined ? { x: p.originX, y: p.originY } : { x: p.x, y: p.y };
        damageBuilding(tBuild, p.damage, p.team, attackerOrigin);
        spawnParticles(tBuild.x, tBuild.y, p.isBoulder ? '#f97316' : '#fef08a', p.isBoulder ? 14 : 6);
        if (p.isBoulder) spawnGatePulse(tBuild.x, tBuild.y, 'impact');
      }
    } else {
      p.x += (dx / dist) * p.speed * simDt;
      p.y += (dy / dist) * p.speed * simDt;
    }
  }
  projectiles = projectiles.filter(p => !p.dead);

  for (const pt of particles) {
    pt.x += pt.vx * simDt;
    pt.y += pt.vy * simDt;
    pt.life -= simDt;
  }
  particles = particles.filter(pt => pt.life > 0);

  for (const ft of floatingTexts) {
    ft.y -= 28 * simDt;
    ft.life -= simDt;
  }
  floatingTexts = floatingTexts.filter(ft => ft.life > 0);

  for (const wp of waypointsVisual) {
    wp.alpha -= 1.4 * simDt;
  }
  waypointsVisual = waypointsVisual.filter(wp => wp.alpha > 0);

  for (const sl of slashEffects) {
    sl.life -= simDt;
  }
  slashEffects = slashEffects.filter(sl => sl.life > 0);

  for (const ge of gateEffects) {
    ge.life -= simDt;
  }
  gateEffects = gateEffects.filter(ge => ge.life > 0);

  checkWinCondition();
  updateTopHUD();
  syncPopupState();
}

function drawProjectilesAndFX(ctx) {
  for (const ge of gateEffects) {
    const progress = 1 - ge.life / ge.maxLife;
    const radius = 16 + progress * (ge.type === 'impact' ? 58 : 44);
    const alpha = Math.max(0, ge.life / ge.maxLife);

    ctx.save();
    ctx.strokeStyle =
      ge.type === 'enter'
        ? `rgba(56, 189, 248, ${alpha})`
        : ge.type === 'exit'
        ? `rgba(52, 211, 153, ${alpha})`
        : `rgba(249, 115, 22, ${alpha})`;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(ge.x, ge.y, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  for (const sl of slashEffects) {
    const alpha = Math.max(0, sl.life / sl.maxLife);
    ctx.save();
    ctx.translate(sl.x, sl.y);
    ctx.rotate(sl.angle);
    ctx.strokeStyle = sl.color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 3.8;
    ctx.beginPath();
    ctx.arc(0, 0, 17, -0.85, 0.85);
    ctx.stroke();
    ctx.restore();
  }

  for (const wp of waypointsVisual) {
    ctx.strokeStyle =
      wp.mode === 'attack'
        ? `rgba(248, 113, 113, ${wp.alpha})`
        : wp.mode === 'build'
        ? `rgba(250, 204, 21, ${wp.alpha})`
        : `rgba(74, 222, 128, ${wp.alpha})`;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(wp.x, wp.y, (1.2 - wp.alpha) * 30, 0, Math.PI * 2);
    ctx.stroke();
  }

  for (const p of projectiles) {
    ctx.save();
    ctx.translate(p.x, p.y);
    if (p.angle !== undefined) ctx.rotate(p.angle);

    if (p.isBoulder) {
      ctx.fillStyle = 'rgba(249, 115, 22, 0.45)';
      ctx.beginPath();
      ctx.arc(-6, 0, 8, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-11, 0);
      ctx.lineTo(8, 0);
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(5, -2);
      ctx.lineTo(5, 2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  for (const pt of particles) {
    ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  ctx.font = 'bold 14px sans-serif';
  ctx.textAlign = 'center';
  for (const ft of floatingTexts) {
    ctx.globalAlpha = Math.min(1, ft.life);
    ctx.fillStyle = '#0f172a';
    ctx.fillText(ft.text, ft.x + 1, ft.y + 1);
    ctx.fillStyle = ft.color;
    ctx.fillText(ft.text, ft.x, ft.y);
  }
  ctx.globalAlpha = 1;

  const dragDist = Math.hypot(dragCurrent.x - dragStart.x, dragCurrent.y - dragStart.y);

  // 1. RENDER KOTAK SELEKSI SAAT MEMILIH KELOMPOK
  if (isBoxSelecting && dragDist >= 14) {
    const box = getBoxBounds(dragStart, dragCurrent);
    const bw = box.maxX - box.minX;
    const bh = box.maxY - box.minY;
    const previewSquads = units.filter(u => u.team === 'blue' && isUnitInsideSelectionBox(u, box));

    for (const u of previewSquads) {
      ctx.save();
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(u.x, u.y, (u.insideBuildingId !== null ? 15 : u.radius + 5), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.fillStyle = 'rgba(74, 222, 128, 0.16)';
    ctx.fillRect(box.minX, box.minY, bw, bh);

    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(box.minX, box.minY, bw, bh);

    const cornerLen = Math.min(16, bw * 0.25, bh * 0.25);
    ctx.strokeStyle = '#bbf7d0';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(box.minX, box.minY + cornerLen);
    ctx.lineTo(box.minX, box.minY);
    ctx.lineTo(box.minX + cornerLen, box.minY);
    ctx.moveTo(box.maxX - cornerLen, box.minY);
    ctx.lineTo(box.maxX, box.minY);
    ctx.lineTo(box.maxX, box.minY + cornerLen);
    ctx.moveTo(box.minX, box.maxY - cornerLen);
    ctx.lineTo(box.minX, box.maxY);
    ctx.lineTo(box.minX + cornerLen, box.maxY);
    ctx.moveTo(box.maxX - cornerLen, box.maxY);
    ctx.lineTo(box.maxX, box.maxY);
    ctx.lineTo(box.maxX, box.maxY - cornerLen);
    ctx.stroke();

    const label = `⬚ Pilih: ${previewSquads.length} Kelompok`;
    const labelX = (box.minX + box.maxX) / 2;
    const labelY = Math.max(24, box.minY - 8);
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#0f172a';
    ctx.fillText(label, labelX + 1, labelY + 1);
    ctx.fillStyle = '#4ade80';
    ctx.fillText(label, labelX, labelY);
    ctx.restore();
  }

  // 2. RENDER PANAH SERET PERINTAH SAAT MEMINDAHKAN KELOMPOK TERPILIH
  if (isCommandDragging && dragDist >= 14) {
    const selectedSquads = units.filter(u => u.team === 'blue' && u.selected);
    if (selectedSquads.length > 0) {
      let cx = 0;
      let cy = 0;
      selectedSquads.forEach(u => {
        cx += u.x;
        cy += u.y;
      });
      cx /= selectedSquads.length;
      cy /= selectedSquads.length;

      const hoverB = buildings.find(b => Math.hypot(b.x - dragCurrent.x, b.y - dragCurrent.y) <= b.radius + 18);
      const hoverEnemy = units.find(
        u => u.team === 'red' && u.insideBuildingId === null && Math.hypot(u.x - dragCurrent.x, u.y - dragCurrent.y) <= u.radius + 16
      );

      let lineColor = '#4ade80';
      let label = `🚩 GERAK (${selectedSquads.length} Klp)`;
      let targetX = dragCurrent.x;
      let targetY = dragCurrent.y;

      if ((hoverB && hoverB.team !== 'blue') || hoverEnemy) {
        lineColor = '#f87171';
        label = `⚔️ SERANG! (${selectedSquads.length} Klp)`;
        targetX = hoverB ? hoverB.x : hoverEnemy.x;
        targetY = hoverB ? hoverB.y : hoverEnemy.y;
      } else if (hoverB && hoverB.team === 'blue') {
        if (hoverB.isConstructing || hoverB.hp < hoverB.maxHp) {
          lineColor = '#fbbf24';
          label = `🏰 MASUK / BANGUN (${selectedSquads.length} Klp)`;
        } else {
          lineColor = '#38bdf8';
          label = `💚 PULIHKAN DI CASTLE (${selectedSquads.length} Klp)`;
        }
        targetX = hoverB.x;
        targetY = hoverB.y;
      }

      ctx.save();
      ctx.strokeStyle = lineColor;
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 1.6;
      selectedSquads.forEach(u => {
        ctx.beginPath();
        ctx.moveTo(u.x, u.y);
        ctx.lineTo(targetX, targetY);
        ctx.stroke();
      });
      ctx.restore();

      const ang = Math.atan2(targetY - cy, targetX - cx);
      ctx.save();
      ctx.strokeStyle = lineColor;
      ctx.fillStyle = lineColor;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(targetX, targetY);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(targetX, targetY);
      ctx.lineTo(targetX - Math.cos(ang - 0.4) * 18, targetY - Math.sin(ang - 0.4) * 18);
      ctx.lineTo(targetX - Math.cos(ang + 0.4) * 18, targetY - Math.sin(ang + 0.4) * 18);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.arc(targetX, targetY, hoverB ? hoverB.radius + 14 : 26, 0, Math.PI * 2);
      ctx.stroke();

      ctx.font = 'bold 14.5px sans-serif';
      ctx.textAlign = 'center';
      const labelY = targetY - (hoverB ? hoverB.radius + 26 : 34);
      ctx.fillStyle = '#0f172a';
      ctx.fillText(label, targetX + 1, labelY + 1);
      ctx.fillStyle = lineColor;
      ctx.fillText(label, targetX, labelY);
      ctx.restore();
    }
  }
}

let lastTime = performance.now();
function gameLoop(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  if (inStartMenu) {
    animTime += dt;
  } else {
    update(dt);
    syncSkillBar();
    if (!paused) for (const u of units) updateSquadScatter(u, dt * gameSpeed);
  }

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  const vs = getViewScale() * viewDpr;
  ctx.setTransform(vs, 0, 0, vs, (viewW / 2) * viewDpr - (WORLD_W / 2 + cameraPanX) * vs, (viewH / 2) * viewDpr - (WORLD_H / 2 + cameraPanY) * vs);

  drawMap(ctx);
  drawBuildings(ctx);
  drawUnits(ctx);
  drawSkillEffects(ctx);
  drawProjectilesAndFX(ctx);

  ctx.restore();

  requestAnimationFrame(gameLoop);
}

window.addEventListener('resize', () => {
  fitCanvasToContainer();
  if (popupBuildingId !== null) {
    const b = buildings.find(item => item.id === popupBuildingId);
    if (b) positionBuildingPopup(b);
  }
});

window.onload = function () {
  fitCanvasToContainer();
  setupInputHandlers();
  populateStatsMenu();
  refreshDifficultyUI();
  initSkillsUI();
  loadLevel(0, true);
  lastTime = performance.now();
  requestAnimationFrame(gameLoop);
};

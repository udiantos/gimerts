// ===========================================================================
// SISTEM SKILL & MANA: Hujan Panah, Berkat Penyembuh, Seruan Perang
// - Mana +1/dtk (maks 200), tanpa cooldown. Skill terbuka sesuai level Castle tertinggi
// - Pemain: ketuk ikon lalu ketuk/seret di peta, ATAU seret langsung dari ikon ke peta
//   dan lepas. Ikon berubah jadi ✕ saat membidik; lepas di ikon ✕ = batal.
// - AI (Medium & Hard) memakai mana & aturan yang sama (tanpa bonus)
// ===========================================================================
let skillState = null;   // { blue: { mana }, red: { mana } }
let skillZones = [];     // area aktif: hujan panah / penyembuh
let skillFx = [];        // efek visual (anak panah jatuh, cincin kejut)
let teamBuffs = { blue: { warCry: 0 }, red: { warCry: 0 } };
let skillAiming = null;       // key skill yang sedang dibidik pemain
let skillAimPos = null;       // posisi bidik (koordinat dunia)
let skillAimDragging = false; // sedang menyeret di peta (mode ketuk-lalu-bidik)
let skillAimOverCancel = false; // pointer sedang di atas ikon ✕
let skillAimLastClient = { x: 0, y: 0 };
let skillBtnDrag = null;      // { key, sx, sy, moved } saat menekan/menyeret dari ikon
let skillHintTimer = null;
let skillSyncCache = {};
const SKILL_DRAG_THRESHOLD = 10; // px sebelum dianggap menyeret, bukan mengetuk

function resetSkills() {
  skillState = { blue: { mana: MANA_START }, red: { mana: MANA_START } };
  skillZones = [];
  skillFx = [];
  teamBuffs = { blue: { warCry: 0 }, red: { warCry: 0 } };
  skillAiming = null;
  skillAimPos = null;
  skillAimDragging = false;
  skillAimOverCancel = false;
  skillBtnDrag = null;
  skillSyncCache = {};
  hideSkillHint();
  syncSkillBar();
}

// ---------------------------------------------------------------------------
// STATUS & SYARAT
// ---------------------------------------------------------------------------
function getTeamMaxCastleLevel(team) {
  let lv = 0;
  for (const b of buildings) {
    if (b.team === team && !b.isConstructing) lv = Math.max(lv, b.level);
  }
  return lv;
}

function isSkillUnlocked(team, key) {
  return getTeamMaxCastleLevel(team) >= SKILLS[key].unlockLevel;
}

// Toleransi kecil agar galat pembulatan desimal tidak menahan skill saat mana pas
function hasEnoughMana(team, key) {
  return skillState[team].mana + 1e-6 >= SKILLS[key].cost;
}

function canCastSkill(team, key) {
  return !!skillState && !gameOver && isSkillUnlocked(team, key) && hasEnoughMana(team, key);
}

function getWarCryDamageMult(u) {
  return u.insideBuildingId === null && teamBuffs[u.team] && teamBuffs[u.team].warCry > 0
    ? SKILLS.warCry.damageMult
    : 1;
}

function hasPlayerUnitsOutside() {
  return units.some(u => u.team === 'blue' && u.insideBuildingId === null);
}

// ---------------------------------------------------------------------------
// MENJALANKAN SKILL
// ---------------------------------------------------------------------------
function castSkill(team, key, x = 0, y = 0) {
  if (!canCastSkill(team, key)) return false;
  const S = SKILLS[key];
  skillState[team].mana -= S.cost;
  const mine = team === 'blue';

  if (key === 'arrowRain') {
    skillZones.push({ type: 'rain', team, x, y, radius: S.radius, wavesLeft: S.waves, timer: S.delay, total: S.waves });
    addFloatingText(x, y - S.radius - 10, mine ? '🏹 HUJAN PANAH!' : '⚠️ HUJAN PANAH MUSUH!', mine ? '#fdba74' : '#f87171');
    SFX.skillRain();
  } else if (key === 'heal') {
    skillZones.push({ type: 'heal', team, x, y, radius: S.radius, life: S.duration, maxLife: S.duration, elapsed: 0, ticksDone: 0 });
    addFloatingText(x, y - S.radius - 10, mine ? '💚 BERKAT PENYEMBUH' : '💚 Musuh memulihkan pasukan', '#4ade80');
    SFX.skillHeal();
  } else if (key === 'warCry') {
    teamBuffs[team].warCry = S.duration;
    let fx = 0, fy = 0, n = 0;
    for (const u of units) {
      if (u.team !== team || u.insideBuildingId !== null) continue;
      skillFx.push({ type: 'ring', x: u.x, y: u.y, r0: u.radius, r1: u.radius + 50, life: 0.55, maxLife: 0.55, color: '#fbbf24' });
      fx += u.x; fy += u.y; n++;
    }
    if (n > 0) {
      addFloatingText(fx / n, fy / n - 46, mine ? '📣 SERUAN PERANG!' : '📣 Musuh menyerbu!', mine ? '#fde047' : '#f87171');
    }
    SFX.skillCry();
  }
  syncSkillBar();
  return true;
}

function updateSkills(dt) {
  if (!skillState) return;

  for (const team of ['blue', 'red']) {
    const st = skillState[team];
    st.mana = Math.min(MANA_MAX, st.mana + MANA_REGEN * dt);
    teamBuffs[team].warCry = Math.max(0, teamBuffs[team].warCry - dt);
  }

  for (const z of skillZones) {
    if (z.type === 'rain') {
      const S = SKILLS.arrowRain;
      z.timer -= dt;
      while (z.timer <= 0 && z.wavesLeft > 0) {
        z.wavesLeft--;
        z.timer += S.waveInterval;
        // Gelombang: semua pasukan musuh di area terkena damage (Castle tidak terkena)
        for (const u of units) {
          if (u.team === z.team || u.insideBuildingId !== null || u.hp <= 0) continue;
          if (Math.hypot(u.x - z.x, u.y - z.y) <= z.radius + u.radius * 0.6) {
            applyDamageToSquad(u, S.damage);
          }
        }
        const arrows = Math.round(z.radius / 9);
        for (let i = 0; i < arrows; i++) {
          const a = Math.random() * Math.PI * 2;
          const r = Math.sqrt(Math.random()) * z.radius;
          const life = 0.3 + Math.random() * 0.12;
          skillFx.push({ type: 'arrow', x: z.x + Math.cos(a) * r, y: z.y + Math.sin(a) * r, life, maxLife: life });
        }
        SFX.arrow();
      }
    } else if (z.type === 'heal') {
      const S = SKILLS.heal;
      z.life -= dt;
      z.elapsed += dt;
      // Tiap tick (0,5 dtk): semua kelompok sendiri di area pulih sejumlah tetap.
      // Dihitung dari waktu berjalan agar jumlah tick tepat (20 tick = 10 dtk) walau ada galat desimal.
      const totalTicks = Math.round(S.duration / S.tickInterval);
      const dueTicks = Math.min(totalTicks, Math.floor(z.elapsed / S.tickInterval + 1e-6));
      while (z.ticksDone < dueTicks) {
        z.ticksDone++;
        for (const u of units) {
          if (u.team !== z.team || u.insideBuildingId !== null || u.hp <= 0) continue;
          if (Math.hypot(u.x - z.x, u.y - z.y) <= z.radius + u.radius * 0.6) {
            u.hp = Math.min(u.maxHp, u.hp + S.healPerTick);
            spawnParticles(u.x, u.y - 6, '#4ade80', 2);
          }
        }
      }
    }
  }
  skillZones = skillZones.filter(z => (z.type === 'rain' ? z.wavesLeft > 0 : z.elapsed + 1e-6 < SKILLS.heal.duration));

  for (const f of skillFx) f.life -= dt;
  skillFx = skillFx.filter(f => f.life > 0);
}

// ---------------------------------------------------------------------------
// PETUNJUK, BIDIK & TOMBOL PEMAIN
// ---------------------------------------------------------------------------
function showSkillHint(text, ms = 0) {
  const hint = document.getElementById('skill-hint');
  if (!hint) return;
  hint.textContent = text;
  hint.style.display = 'block';
  if (skillHintTimer) clearTimeout(skillHintTimer);
  if (ms > 0) {
    skillHintTimer = setTimeout(() => {
      if (!skillAiming) hint.style.display = 'none';
    }, ms);
  }
}

function hideSkillHint() {
  const hint = document.getElementById('skill-hint');
  if (hint) hint.style.display = 'none';
}

function updateAimHint() {
  if (!skillAiming) return;
  const S = SKILLS[skillAiming];
  if (skillAimOverCancel) {
    showSkillHint('✕ Lepas di ikon untuk membatalkan');
  } else if (S.needsTarget) {
    showSkillHint(`${S.icon} ${S.name}: lepas di peta untuk memakai • kembali ke ikon ✕ untuk batal`);
  } else {
    showSkillHint(`${S.icon} ${S.name}: lepas di luar ikon untuk mengaktifkan • kembali ke ikon ✕ untuk batal`);
  }
}

function isPointerOverSkillBtn(key, clientX, clientY) {
  const btn = document.getElementById('skill-btn-' + key);
  if (!btn) return false;
  const r = btn.getBoundingClientRect();
  const pad = 8;
  return clientX >= r.left - pad && clientX <= r.right + pad && clientY >= r.top - pad && clientY <= r.bottom + pad;
}

function setAimOverCancel(over) {
  if (skillAimOverCancel === over) return;
  skillAimOverCancel = over;
  updateAimHint();
  syncSkillBar();
}

window.cancelSkillAim = function () {
  skillAiming = null;
  skillAimPos = null;
  skillAimDragging = false;
  skillAimOverCancel = false;
  skillBtnDrag = null;
  hideSkillHint();
  syncSkillBar();
};

// Cek apakah skill boleh dipakai pemain sekarang; jika tidak, tampilkan alasannya
function checkSkillUsable(key) {
  const S = SKILLS[key];
  if (!isSkillUnlocked('blue', key)) {
    showSkillHint(`🔒 ${S.name}: butuh Castle Lv.${S.unlockLevel}`, 1800);
    return false;
  }
  const mana = skillState.blue.mana;
  if (!hasEnoughMana('blue', key)) {
    showSkillHint(`🔷 Mana kurang untuk ${S.name} (butuh ${S.cost}, ada ${Math.floor(mana)})`, 1700);
    return false;
  }
  if (key === 'warCry' && !hasPlayerUnitsOutside()) {
    showSkillHint('📣 Tidak ada pasukan di luar Castle', 1600);
    return false;
  }
  return true;
}

// Ketukan biasa pada ikon: pakai langsung (tanpa bidikan) / masuk mode bidik / batal
window.onSkillButton = function (key) {
  if (inStartMenu || gameOver || paused || !skillState) return;
  const S = SKILLS[key];
  if (!S) return;

  if (skillAiming === key) { cancelSkillAim(); return; } // ikon sedang ✕: ketuk = batal
  if (!checkSkillUsable(key)) return;

  if (!S.needsTarget) {
    castSkill('blue', key);
    return;
  }

  hideBuildingPopup();
  skillAiming = key;
  skillAimOverCancel = false;
  // Cincin awal di tengah layar supaya langsung terlihat; ketuk / seret di peta untuk memilih lokasi
  skillAimPos = { x: WORLD_W / 2 + cameraPanX, y: WORLD_H / 2 + cameraPanY };
  showSkillHint(`${S.icon} ${S.name}: ketuk atau seret di peta • ketuk ikon ✕ untuk batal`);
  syncSkillBar();
};

// --- Mode ketuk-lalu-bidik: ketuk / seret di peta (dipanggil dari input.js) ---
function skillAimStart(clientX, clientY) {
  skillAimDragging = true;
  skillAimLastClient = { x: clientX, y: clientY };
  const over = isPointerOverSkillBtn(skillAiming, clientX, clientY);
  if (!over) skillAimPos = getCanvasCoords(clientX, clientY);
  setAimOverCancel(over);
}

function skillAimMove(clientX, clientY) {
  skillAimLastClient = { x: clientX, y: clientY };
  const over = isPointerOverSkillBtn(skillAiming, clientX, clientY);
  if (!over) skillAimPos = getCanvasCoords(clientX, clientY);
  setAimOverCancel(over);
}

function skillAimRelease() {
  skillAimDragging = false;
  const key = skillAiming;
  if (!key) return;
  // Dilepas di atas ikon ✕ = batal
  if (isPointerOverSkillBtn(key, skillAimLastClient.x, skillAimLastClient.y) || !skillAimPos) {
    cancelSkillAim();
    return;
  }
  castSkill('blue', key, skillAimPos.x, skillAimPos.y);
  cancelSkillAim();
}

// --- Mode seret dari ikon: tekan ikon, seret ke peta, lepas ---
function skillBtnDown(key, clientX, clientY) {
  if (inStartMenu || gameOver || paused || !skillState) return;
  skillBtnDrag = { key, sx: clientX, sy: clientY, moved: false };
}

function skillBtnMove(clientX, clientY) {
  const d = skillBtnDrag;
  if (!d) return;
  if (!d.moved) {
    if (Math.hypot(clientX - d.sx, clientY - d.sy) < SKILL_DRAG_THRESHOLD) return;
    if (!checkSkillUsable(d.key)) { skillBtnDrag = null; return; }
    hideBuildingPopup();
    skillAiming = d.key;
    skillAimPos = null;
    skillAimOverCancel = true;
    d.moved = true;
    updateAimHint();
    syncSkillBar();
  }
  skillAimLastClient = { x: clientX, y: clientY };
  const over = isPointerOverSkillBtn(d.key, clientX, clientY);
  if (!over) skillAimPos = getCanvasCoords(clientX, clientY);
  setAimOverCancel(over);
}

function skillBtnUp(clientX, clientY) {
  const d = skillBtnDrag;
  skillBtnDrag = null;
  if (!d) return;
  if (!d.moved) { // hanya mengetuk
    onSkillButton(d.key);
    return;
  }
  // Lepas setelah menyeret: di atas ikon = batal, di luar = pakai di titik itu
  if (isPointerOverSkillBtn(d.key, clientX, clientY)) {
    cancelSkillAim();
    return;
  }
  const S = SKILLS[d.key];
  if (S.needsTarget) {
    const pos = getCanvasCoords(clientX, clientY);
    castSkill('blue', d.key, pos.x, pos.y);
  } else {
    castSkill('blue', d.key);
  }
  cancelSkillAim();
}

function initSkillsUI() {
  Object.keys(SKILLS).forEach(key => {
    const btn = document.getElementById('skill-btn-' + key);
    if (!btn) return;
    btn.addEventListener('mousedown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      skillBtnDown(key, e.clientX, e.clientY);
    });
    btn.addEventListener('touchstart', e => {
      e.preventDefault(); // cegah klik bayangan & gulir
      if (e.touches.length !== 1) return;
      skillBtnDown(key, e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: false });
  });

  window.addEventListener('mousemove', e => {
    if (skillBtnDrag) { skillBtnMove(e.clientX, e.clientY); return; }
    // Desktop: cincin bidik mengikuti kursor
    if (skillAiming && !skillAimDragging && e.target === canvas) {
      skillAimPos = getCanvasCoords(e.clientX, e.clientY);
    }
  });
  window.addEventListener('mouseup', e => {
    if (e.button === 0 && skillBtnDrag) skillBtnUp(e.clientX, e.clientY);
  });
  window.addEventListener('touchmove', e => {
    if (skillBtnDrag && e.touches.length >= 1) {
      e.preventDefault();
      skillBtnMove(e.touches[0].clientX, e.touches[0].clientY);
    }
  }, { passive: false });
  window.addEventListener('touchend', e => {
    if (skillBtnDrag && e.changedTouches.length > 0) {
      skillBtnUp(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
    }
  });
  window.addEventListener('touchcancel', () => {
    if (skillBtnDrag) cancelSkillAim();
  });
  syncSkillBar();
}

// ---------------------------------------------------------------------------
// HUD: LENCANA MANA & TOMBOL SKILL
// ---------------------------------------------------------------------------
function syncSkillBar() {
  if (!skillState) return;
  const mana = skillState.blue.mana;

  const manaTxt = `${Math.floor(mana)}/${MANA_MAX}`;
  if (skillSyncCache.mana !== manaTxt) {
    skillSyncCache.mana = manaTxt;
    const md = document.getElementById('mana-display');
    const mf = document.getElementById('mana-fill');
    if (md) md.textContent = manaTxt;
    if (mf) mf.style.width = `${(mana / MANA_MAX) * 100}%`;
  }

  for (const key of Object.keys(SKILLS)) {
    const S = SKILLS[key];
    const btn = document.getElementById('skill-btn-' + key);
    if (!btn) continue;

    const unlocked = isSkillUnlocked('blue', key);
    const state = !unlocked ? 'locked' : hasEnoughMana('blue', key) ? 'ready' : 'nomana';
    const aiming = skillAiming === key;
    const over = aiming && skillAimOverCancel;
    const text = state === 'locked' ? `Lv.${S.unlockLevel}` : String(S.cost);
    const pct = state === 'locked' ? 100 : state === 'nomana' ? (1 - mana / S.cost) * 100 : 0;
    const sig = `${state}|${aiming}|${over}|${text}|${Math.round(pct)}`;
    if (skillSyncCache[key] === sig) continue;
    skillSyncCache[key] = sig;

    btn.className = `skill-btn ${state}${aiming ? ' aiming' : ''}${over ? ' cancel-hover' : ''}`;
    const ico = btn.querySelector('.skill-ico');
    const fill = btn.querySelector('.skill-cd-fill');
    const txt = btn.querySelector('.skill-cd-txt');
    if (ico) ico.textContent = aiming ? '✕' : S.icon; // saat membidik, ikon jadi ✕ (batal)
    if (fill) fill.style.height = `${pct}%`;
    if (txt) txt.textContent = text;
  }
}

// ---------------------------------------------------------------------------
// RENDER EFEK SKILL
// ---------------------------------------------------------------------------
function drawSkillEffects(ctx) {
  if (!skillState) return;

  // Aura Seruan Perang di bawah pasukan yang terkena buff
  for (const team of ['blue', 'red']) {
    if (teamBuffs[team].warCry <= 0) continue;
    const pulse = 0.55 + 0.25 * Math.sin(animTime * 7);
    for (const u of units) {
      if (u.team !== team || u.insideBuildingId !== null) continue;
      ctx.save();
      ctx.strokeStyle = `rgba(251, 191, 36, ${pulse})`;
      ctx.fillStyle = 'rgba(251, 191, 36, 0.12)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(u.x, u.y + u.radius * 0.55, u.radius * 1.05, u.radius * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // Area aktif
  for (const z of skillZones) {
    ctx.save();
    if (z.type === 'rain') {
      const warning = z.wavesLeft === z.total && z.timer > 0; // belum gelombang pertama
      const flash = warning ? 0.5 + 0.4 * Math.sin(animTime * 16) : 0.55;
      ctx.fillStyle = `rgba(251, 146, 60, ${warning ? 0.1 : 0.16})`;
      ctx.strokeStyle = `rgba(${z.team === 'blue' ? '251, 146, 60' : '248, 113, 113'}, ${flash})`;
      ctx.lineWidth = 3.5;
      ctx.setLineDash([14, 10]);
      ctx.lineDashOffset = -animTime * 40;
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (z.type === 'heal') {
      const fade = Math.min(1, z.life / 0.8);
      ctx.fillStyle = `rgba(74, 222, 128, ${0.13 * fade})`;
      ctx.strokeStyle = `rgba(134, 239, 172, ${0.85 * fade})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      const wave = (animTime * 0.9) % 1;
      ctx.strokeStyle = `rgba(187, 247, 208, ${(1 - wave) * 0.7 * fade})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius * wave, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Efek visual sesaat
  for (const f of skillFx) {
    const t = f.life / f.maxLife; // 1 -> 0
    ctx.save();
    if (f.type === 'arrow') {
      const hx = f.x - 38 * t;
      const hy = f.y - 170 * t;
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(hx - 7, hy - 24);
      ctx.lineTo(hx, hy);
      ctx.stroke();
      if (t < 0.15) {
        ctx.fillStyle = 'rgba(253, 230, 138, 0.8)';
        ctx.beginPath();
        ctx.arc(f.x, f.y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (f.type === 'ring') {
      const r = f.r0 + (f.r1 - f.r0) * (1 - t);
      ctx.strokeStyle = f.color;
      ctx.globalAlpha = t;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(f.x, f.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Cincin bidik pemain (disembunyikan saat pointer di atas ikon ✕ = akan batal)
  if (skillAiming && skillAimPos && !skillAimOverCancel && SKILLS[skillAiming].needsTarget) {
    const S = SKILLS[skillAiming];
    const color = skillAiming === 'heal' ? '74, 222, 128' : '251, 146, 60';
    ctx.save();
    ctx.fillStyle = `rgba(${color}, 0.14)`;
    ctx.strokeStyle = `rgba(${color}, 0.95)`;
    ctx.lineWidth = 3.5;
    ctx.setLineDash([16, 10]);
    ctx.lineDashOffset = -animTime * 30;
    ctx.beginPath();
    ctx.arc(skillAimPos.x, skillAimPos.y, S.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(skillAimPos.x - 12, skillAimPos.y);
    ctx.lineTo(skillAimPos.x + 12, skillAimPos.y);
    ctx.moveTo(skillAimPos.x, skillAimPos.y - 12);
    ctx.lineTo(skillAimPos.x, skillAimPos.y + 12);
    ctx.stroke();
    // Sorot pasukan yang akan terkena
    ctx.lineWidth = 3;
    for (const u of units) {
      if (u.insideBuildingId !== null) continue;
      const hitsEnemy = skillAiming === 'arrowRain' && u.team === 'red';
      const hitsAlly = skillAiming === 'heal' && u.team === 'blue';
      if (!hitsEnemy && !hitsAlly) continue;
      if (Math.hypot(u.x - skillAimPos.x, u.y - skillAimPos.y) <= S.radius + u.radius * 0.6) {
        ctx.strokeStyle = hitsEnemy ? 'rgba(248, 113, 113, 0.95)' : 'rgba(134, 239, 172, 0.95)';
        ctx.beginPath();
        ctx.arc(u.x, u.y, u.radius + 6, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// AI MEMAKAI SKILL (dipanggil dari updateEnemyAI; hanya sesuai D.aiSkills)
// Memakai mana yang sama dengan pemain, tanpa bonus.
// ---------------------------------------------------------------------------
function aiUseSkills(D, seenBlue, redOutside) {
  if (!skillState || !D.aiSkills || D.aiSkills.length === 0) return;
  if (Math.random() < D.mistake) return; // lengah
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const ok = k => D.aiSkills.includes(k) && canCastSkill('red', k);
  const redAnchors = redOutside.concat(buildings.filter(b => b.team === 'red'));

  // Seruan Perang (100 mana): saat gelombang serbuan (>=3 kelompok) sudah dekat dengan musuh.
  // Dicek lebih dulu agar mana tidak habis duluan oleh skill 50 mana.
  if (ok('warCry')) {
    const blueIds = new Set(buildings.filter(b => b.team === 'blue').map(b => b.id));
    const attackers = redOutside.filter(
      u => (u.targetBuildingId !== null && blueIds.has(u.targetBuildingId)) || u.targetUnitId !== null
    );
    if (attackers.length >= 3) {
      const cx = attackers.reduce((s, u) => s + u.x, 0) / attackers.length;
      const cy = attackers.reduce((s, u) => s + u.y, 0) / attackers.length;
      const engaged =
        seenBlue.some(e => dist(e, { x: cx, y: cy }) < 520) ||
        buildings.some(b => b.team === 'blue' && dist(b, { x: cx, y: cy }) < 520);
      if (engaged) {
        castSkill('red', 'warCry');
        return;
      }
    }
  }

  // Hujan Panah: gerombolan pasukan biru yang terlihat & dekat dengan pertempuran / Castle merah
  if (ok('arrowRain') && seenBlue.length > 0) {
    const S = SKILLS.arrowRain;
    let best = null;
    let bestScore = 0;
    for (const c of seenBlue) {
      const group = seenBlue.filter(u => dist(u, c) <= S.radius * 0.8);
      let score = 0;
      group.forEach(u => { score += u.type === 'catapult' ? 1.5 : 1; });
      const nearFight = redAnchors.some(a => dist(a, c) < 550);
      if (!nearFight) continue;
      if ((group.length >= 2 || score >= 1.5) && score > bestScore) {
        bestScore = score;
        best = group;
      }
    }
    if (best) {
      const cx = best.reduce((s, u) => s + u.x, 0) / best.length;
      const cy = best.reduce((s, u) => s + u.y, 0) / best.length;
      castSkill('red', 'arrowRain', cx, cy);
      return;
    }
  }

  // Berkat Penyembuh: beberapa kelompok sendiri terluka & berdekatan saat ada musuh terlihat di dekatnya
  if (ok('heal')) {
    const S = SKILLS.heal;
    const hurt = redOutside.filter(u => u.hp < u.maxHp * 0.65);
    let best = null;
    for (const c of hurt) {
      const group = hurt.filter(u => dist(u, c) <= S.radius * 0.8);
      const enemiesNear = seenBlue.some(e => dist(e, c) < 420);
      if (group.length >= 2 && enemiesNear && (!best || group.length > best.length)) best = group;
    }
    if (best) {
      const cx = best.reduce((s, u) => s + u.x, 0) / best.length;
      const cy = best.reduce((s, u) => s + u.y, 0) / best.length;
      castSkill('red', 'heal', cx, cy);
    }
  }
}

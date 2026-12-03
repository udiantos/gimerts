// ===========================================================================
// LOGIKA KELOMPOK PASUKAN (SQUAD), CASTLE, PERTAHANAN OTOMATIS, AI & RENDER
// ===========================================================================

// Hitung jumlah anggota kelompok yang masih hidup berdasarkan sisa HP
function getAliveMemberCount(u) {
  if (!u || u.hp <= 0) return 0;
  const size = u.squadSize || 1;
  return Math.max(1, Math.min(size, Math.ceil((u.hp / u.maxHp) * size)));
}

// Hitung damage efektif kelompok sesuai sisa anggota yang masih hidup
function getEffectiveDamage(u) {
  const size = u.squadSize || 1;
  const alive = getAliveMemberCount(u);
  return Math.max(1, Math.round(u.damage * (alive / size) * getWarCryDamageMult(u)));
}

// Laju pembangunan Castle oleh sebuah kelompok (proporsional dengan anggota)
function getSquadBuildRate(u) {
  const size = u.squadSize || 1;
  const alive = getAliveMemberCount(u);
  const ratio = alive / size;
  return Math.round(BUILD_HP_PER_SQUAD_SEC * (0.4 + 0.6 * ratio));
}

// Terapkan damage ke kelompok target & tampilkan partikel jika ada anggota gugur
function applyDamageToSquad(targetSquad, amount) {
  if (!targetSquad || targetSquad.hp <= 0) return;
  const prevAlive = getAliveMemberCount(targetSquad);
  targetSquad.hp -= amount;
  const newAlive = getAliveMemberCount(targetSquad);

  if (newAlive < prevAlive) {
    const lost = prevAlive - newAlive;
    spawnParticles(targetSquad.x, targetSquad.y, '#ef4444', Math.min(14, 4 + lost * 3));
  }
}

// ---------------------------------------------------------------------------
// LIMIT PASUKAN (SLOT) & KUNCI REKRUT
// ---------------------------------------------------------------------------
function getTeamSlotLimit(team) {
  return buildings.filter(b => b.team === team && !b.isConstructing).length * SLOTS_PER_BUILDING;
}

function getTeamSlotsUsed(team) {
  let used = 0;
  for (const u of units) {
    if (u.team === team) used += UNIT_TYPES[u.type].slots || 1;
  }
  return used;
}

// Pemanah Castle: jangkauan & damage naik seiring level Castle
function getTowerRange(b) {
  const arr = BUILDING_TYPES[b.type].towerRange;
  return arr[Math.min(Math.max(b.level, 1), arr.length) - 1];
}

function getTowerDamage(b) {
  const arr = BUILDING_TYPES[b.type].towerDamage;
  return arr[Math.min(Math.max(b.level, 1), arr.length) - 1];
}

// Mengembalikan null jika boleh rekrut, atau 'level' / 'cap' jika terkunci
function getRecruitBlockReason(unitKey, building) {
  const cfg = UNIT_TYPES[unitKey];
  if (!cfg || !building) return 'level';
  if (building.level < (cfg.unlockLevel || 1)) return 'level';
  if (getTeamSlotsUsed(building.team) + (cfg.slots || 1) > getTeamSlotLimit(building.team)) return 'cap';
  return null;
}

function getUnitsInsideBuilding(buildingId, team = null) {
  return units.filter(
    u => u.insideBuildingId === buildingId && (team === null || u.team === team)
  );
}

function getCourtyardSlotPosition(building, slotIdx, totalInBuilding) {
  if (totalInBuilding <= 1) {
    return { x: building.x, y: building.y + 8 };
  }
  const ringRadius = Math.min(building.radius * 0.45, 22);
  const angle = (slotIdx / totalInBuilding) * Math.PI * 2 - Math.PI / 2;
  return {
    x: building.x + Math.cos(angle) * ringRadius,
    y: building.y + 8 + Math.sin(angle) * ringRadius * 0.78
  };
}

function spawnGatePulse(x, y, type) {
  gateEffects.push({
    x,
    y,
    type,
    life: 0.65,
    maxLife: 0.65
  });
}

function spawnParticles(x, y, color, count = 8) {
  for (let i = 0; i < count; i++) {
    const ang = Math.random() * Math.PI * 2;
    const spd = 30 + Math.random() * 85;
    particles.push({
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      life: 0.35 + Math.random() * 0.25,
      maxLife: 0.6,
      color,
      size: 2.5 + Math.random() * 3
    });
  }
}

function addFloatingText(x, y, text, color) {
  floatingTexts.push({ x, y, text, color, life: 1.15 });
}

function spawnSwordSlash(attackerX, attackerY, targetX, targetY, team, count = 1) {
  const baseAngle = Math.atan2(targetY - attackerY, targetX - attackerX);
  const perpX = -Math.sin(baseAngle);
  const perpY = Math.cos(baseAngle);

  for (let i = 0; i < count; i++) {
    const spread = (i - (count - 1) / 2) * 14;
    slashEffects.push({
      x: attackerX + Math.cos(baseAngle) * 22 + perpX * spread,
      y: attackerY + Math.sin(baseAngle) * 22 + perpY * spread,
      angle: baseAngle + (i - (count - 1) / 2) * 0.14,
      color: team === 'blue' ? '#60a5fa' : '#f87171',
      life: 0.24,
      maxLife: 0.24
    });
  }
}

// ===========================================================================
// REKRUT KELOMPOK UNIT (1x REKRUT = 1 ENTITAS KELOMPOK DI DALAM CASTLE)
// ===========================================================================
window.recruitUnit = function (unitKey, team = 'blue', targetBuildingId = null) {
  if (gameOver) return false;
  const uCfg = UNIT_TYPES[unitKey];
  if (!uCfg) return false;

  let spawnBuilding = null;
  if (team === 'blue') {
    const bId = targetBuildingId !== null ? targetBuildingId : popupBuildingId;
    spawnBuilding = buildings.find(
      b => b.id === bId && b.team === 'blue' && !b.isConstructing
    );
  } else {
    spawnBuilding = buildings.find(
      b => b.id === targetBuildingId && b.team === 'red' && !b.isConstructing
    );
  }
  if (!spawnBuilding) return false;

  // Kunci: level Castle belum cukup, atau slot pasukan sudah penuh
  const block = getRecruitBlockReason(unitKey, spawnBuilding);
  if (block) {
    if (team === 'blue') {
      addFloatingText(
        spawnBuilding.x,
        spawnBuilding.y - spawnBuilding.radius - 16,
        block === 'level' ? `🔒 Butuh Castle Lv.${uCfg.unlockLevel}` : '⛔ Pasukan penuh',
        '#fca5a5'
      );
    }
    return false;
  }

  if (team === 'blue') {
    if (coins < uCfg.cost) return false;
    coins -= uCfg.cost;
    SFX.recruit();
  } else {
    if (enemyCoins < uCfg.cost) return false;
    enemyCoins -= uCfg.cost;
  }

  const insideBefore = getUnitsInsideBuilding(spawnBuilding.id, team);
  const slotPos = getCourtyardSlotPosition(spawnBuilding, insideBefore.length, insideBefore.length + 1);

  const newSquad = {
    id: nextUnitId++,
    type: unitKey,
    team,
    squadSize: uCfg.squadSize,
    x: slotPos.x,
    y: slotPos.y,
    hp: uCfg.maxHp,
    maxHp: uCfg.maxHp,
    speed: uCfg.speed,
    damage: uCfg.damage,
    buildingMult: uCfg.buildingMult,
    range: uCfg.range,
    cooldown: uCfg.cooldown,
    attackTimer: 0,
    radius: uCfg.radius,
    selected: false,
    laneOffset: (Math.random() - 0.5) * 28,
    waypoints: [],
    targetUnitId: null,
    targetBuildingId: null,
    enterBuildingId: null,
    insideBuildingId: spawnBuilding.id,
    forcedMove: false,
    stance: 'aggressive',
    holdSet: false,
    holdX: 0,
    holdY: 0
  };

  units.push(newSquad);
  spawnGatePulse(spawnBuilding.x, spawnBuilding.y, 'enter');
  spawnParticles(slotPos.x, slotPos.y, team === 'blue' ? '#38bdf8' : '#f87171', 10);

  if (team === 'blue') {
    addFloatingText(
      spawnBuilding.x,
      spawnBuilding.y - spawnBuilding.radius - 16,
      `+${uCfg.squadSize} ${uCfg.name}`,
      '#7dd3fc'
    );
    if (popupBuildingId === spawnBuilding.id) {
      buildPopupDOM(spawnBuilding.id);
    }
  }

  updateTopHUD();
  syncPopupState();
  return true;
};

window.upgradeBuilding = function (buildingId) {
  const b = buildings.find(item => item.id === buildingId);
  if (!b || b.team !== 'blue' || b.isConstructing || b.level >= 3) return;
  const cost = b.level * 100;
  if (coins < cost) return;

  coins -= cost;
  b.level += 1;
  const hpBonus = Math.round(BUILDING_TYPES[b.type].maxHp * 0.35);
  b.maxHp += hpBonus;
  b.hp = Math.min(b.maxHp, b.hp + hpBonus);
  SFX.upgrade();
  spawnParticles(b.x, b.y, '#fbbf24', 18);
  addFloatingText(b.x, b.y - b.radius - 18, `CASTLE LV.${b.level}!`, '#fbbf24');
  updateTopHUD();
  buildPopupDOM(b.id);
};

window.ejectAllFromBuilding = function (buildingId) {
  const b = buildings.find(item => item.id === buildingId);
  if (!b) return;
  const inside = getUnitsInsideBuilding(buildingId);
  if (inside.length === 0) return;

  inside.forEach((u, idx) => {
    const ang = (idx / Math.max(1, inside.length)) * Math.PI * 2 + (b.team === 'blue' ? 0 : Math.PI);
    const dist = b.radius + 32;
    u.insideBuildingId = null;
    u.enterBuildingId = null;
    u.x = Math.max(50, Math.min(WORLD_W - 50, b.x + Math.cos(ang) * dist));
    u.y = Math.max(50, Math.min(WORLD_H - 50, b.y + Math.sin(ang) * dist));
    u.selected = b.team === 'blue';
    u.waypoints = [];
    u.forcedMove = false;
  });

  spawnGatePulse(b.x, b.y, 'exit');
  if (b.team === 'blue') {
    SFX.exit();
    addFloatingText(b.x, b.y - b.radius - 16, `KELUAR ⬆ (${inside.length} Klp)`, '#34d399');
    if (popupBuildingId === b.id) buildPopupDOM(b.id);
  }
  updateTopHUD();
};

window.selectAllPlayerUnits = function () {
  units.forEach(u => {
    if (u.team === 'blue') u.selected = true;
  });
  updateTopHUD();
  SFX.order();
};

window.deselectAllUnits = function () {
  units.forEach(u => {
    if (u.team === 'blue') u.selected = false;
  });
  buildings.forEach(b => { b.expandedType = null; });
  updateTopHUD();
};

// ===========================================================================
// PERTAHANAN OTOMATIS: KELUARKAN 30% - 50% KELOMPOK SAAT CASTLE DISERANG
// ===========================================================================
function triggerBuildingDefenseSortie(building, attackerPos = null) {
  if (!building || building.team === 'neutral' || building.hp <= 0) return;
  if (building.sortieCooldown > 0) return;

  const allInside = getUnitsInsideBuilding(building.id, building.team);
  if (allInside.length === 0) return;

  // Kelompok bersikap Bertahan (🛡️) tetap di dalam Castle saat diserang
  const insideSquads = allInside.filter(u => u.stance !== 'hold');
  if (insideSquads.length === 0) {
    if (animTime - (building.holdMsgAt || -99) > 4) {
      building.holdMsgAt = animTime;
      addFloatingText(
        building.x,
        building.y - building.radius - 18,
        '🛡️ BERTAHAN DI DALAM',
        building.team === 'blue' ? '#38bdf8' : '#f87171'
      );
    }
    return;
  }

  const randomPct = 0.30 + Math.random() * 0.20;
  let sortieCount = Math.round(insideSquads.length * randomPct);
  sortieCount = Math.max(1, Math.min(insideSquads.length, sortieCount));

  const shuffled = [...insideSquads];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = shuffled[i];
    shuffled[i] = shuffled[j];
    shuffled[j] = tmp;
  }

  const chosenSquads = shuffled.slice(0, sortieCount);
  const enemyTeam = building.team === 'blue' ? 'red' : 'blue';

  let primaryTarget = null;
  let bestTargetDist = 380;
  const refX = attackerPos ? attackerPos.x : building.x;
  const refY = attackerPos ? attackerPos.y : building.y;

  for (const enemy of units) {
    if (enemy.team === enemyTeam && enemy.insideBuildingId === null) {
      const d = Math.hypot(enemy.x - refX, enemy.y - refY);
      if (d < bestTargetDist) {
        bestTargetDist = d;
        primaryTarget = enemy;
      }
    }
  }

  const baseAngle = primaryTarget
    ? Math.atan2(primaryTarget.y - building.y, primaryTarget.x - building.x)
    : (attackerPos
        ? Math.atan2(attackerPos.y - building.y, attackerPos.x - building.x)
        : (building.team === 'blue' ? 0 : Math.PI));

  chosenSquads.forEach((u, idx) => {
    const spread = (idx - (chosenSquads.length - 1) / 2) * 0.45 + (Math.random() - 0.5) * 0.25;
    const outAng = baseAngle + spread;
    const outDist = building.radius + 30 + Math.random() * 8;

    u.insideBuildingId = null;
    u.enterBuildingId = null;
    u.forcedMove = false;
    u.x = Math.max(50, Math.min(WORLD_W - 50, building.x + Math.cos(outAng) * outDist));
    u.y = Math.max(50, Math.min(WORLD_H - 50, building.y + Math.sin(outAng) * outDist));

    if (primaryTarget) {
      u.targetUnitId = primaryTarget.id;
      u.targetBuildingId = null;
      u.waypoints = [{ x: primaryTarget.x, y: primaryTarget.y }];
    } else if (attackerPos) {
      u.targetUnitId = null;
      u.targetBuildingId = null;
      u.waypoints = [{ x: attackerPos.x, y: attackerPos.y }];
    } else {
      u.waypoints = [];
    }
  });

  building.sortieCooldown = SORTIE_COOLDOWN_SEC;
  spawnGatePulse(building.x, building.y, 'exit');

  const labelColor = building.team === 'blue' ? '#38bdf8' : '#f87171';
  addFloatingText(
    building.x,
    building.y - building.radius - 18,
    `⚔️ MEMBELA (${chosenSquads.length}/${insideSquads.length})`,
    labelColor
  );

  if (building.team === 'blue') {
    SFX.exit();
    if (popupBuildingId === building.id) {
      buildPopupDOM(building.id);
    }
  }
}

function damageBuilding(building, amount, attackerTeam, attackerPos = null) {
  if (building.team === attackerTeam) return;
  building.hp -= amount;
  building.lastDamageTime = 0;
  building.hitFlash = 1.0;
  building.hitShake = 1.0;

  addFloatingText(
    building.x + (Math.random() - 0.5) * 24,
    building.y - building.radius - 12,
    `-${amount}`,
    '#f87171'
  );

  if (building.hp > 0) {
    triggerBuildingDefenseSortie(building, attackerPos);
  } else {
    const prevTeam = building.team;
    if (getUnitsInsideBuilding(building.id).length > 0) {
      ejectAllFromBuilding(building.id);
    }

    building.team = attackerTeam;
    building.hp = 0;
    building.level = 1;
    building.maxHp = BUILDING_TYPES[building.type].maxHp;
    building.isConstructing = true;
    building.lastDamageTime = 0;
    building.sortieCooldown = 0;

    if (prevTeam === 'blue' && popupBuildingId === building.id) {
      hideBuildingPopup();
    }

    units.forEach(u => {
      if (u.targetBuildingId === building.id) {
        u.targetBuildingId = null;
        u.waypoints = [];
      }
    });

    const color = attackerTeam === 'blue' ? '#38bdf8' : '#f87171';
    spawnGatePulse(building.x, building.y, 'enter');
    spawnParticles(building.x, building.y, color, 28);
    addFloatingText(
      building.x,
      building.y - building.radius - 22,
      attackerTeam === 'blue' ? 'CASTLE DIREBUT!' : 'CASTLE DIREBUT MUSUH!',
      color
    );

    if (attackerTeam === 'blue') {
      SFX.capture();
    }
  }
}

// ===========================================================================
// KECERDASAN BUATAN MUSUH (AI)
// ===========================================================================
// Keluarkan sebagian kelompok dari Castle (dipakai AI agar sebagian bisa tetap berjaga)
function aiEjectSquads(b, squads) {
  if (!squads.length) return;
  squads.forEach((u, idx) => {
    const ang = (idx / Math.max(1, squads.length)) * Math.PI * 2 + Math.PI;
    const dist = b.radius + 32;
    u.insideBuildingId = null;
    u.enterBuildingId = null;
    u.x = Math.max(50, Math.min(WORLD_W - 50, b.x + Math.cos(ang) * dist));
    u.y = Math.max(50, Math.min(WORLD_H - 50, b.y + Math.sin(ang) * dist));
    u.waypoints = [];
    u.forcedMove = false;
  });
  spawnGatePulse(b.x, b.y, 'exit');
}

function aiSendTo(u, building) {
  u.targetBuildingId = building.id;
  u.targetUnitId = null;
  u.enterBuildingId = null;
  u.forcedMove = false;
  u.waypoints = findRoadPath(u.x, u.y, building.x, building.y, u.laneOffset);
}

function updateEnemyAI(dt) {
  const D = getDiff();
  aiTimer -= dt;
  if (aiTimer > 0) return;
  // Jeda keputusan sedikit diacak agar tidak terasa seperti robot
  aiTimer = D.aiInterval * (0.85 + Math.random() * 0.3);

  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const slip = () => Math.random() < D.mistake; // lengah / salah langkah

  const redBuildings = buildings.filter(b => b.team === 'red');
  const redReady = redBuildings.filter(b => !b.isConstructing);
  const blues = buildings.filter(b => b.team === 'blue');
  const slotLimit = getTeamSlotLimit('red');
  const slotUsed = getTeamSlotsUsed('red');
  const slotFill = slotLimit > 0 ? slotUsed / slotLimit : 1;
  const income = getIncomePerSecond('red') * D.enemyIncomeMult;

  // ---- 0. PENGLIHATAN: AI hanya tahu posisi pasukan biru dalam jangkauan pandang Castle/pasukannya ----
  const redOutside = units.filter(u => u.team === 'red' && u.insideBuildingId === null);
  const spotters = redBuildings.concat(redOutside);
  const canSee = p => spotters.some(s => dist(s, p) <= D.vision);
  const seenBlue = units.filter(u => u.team === 'blue' && u.insideBuildingId === null && canSee(u));

  // ---- 0b. SKILL: dipakai sesuai tingkat kesulitan, berdasarkan apa yang terlihat ----
  aiUseSkills(D, seenBlue, redOutside);

  // Taksiran kekuatan (akar dari HP x DPS) untuk menimbang menyerbu atau menunggu
  const unitPower = u => {
    const c = UNIT_TYPES[u.type];
    return Math.sqrt(Math.max(1, u.hp) * (c.damage / c.cooldown));
  };
  const AVG_SQUAD_POWER = 90; // taksiran 1 kelompok Prajurit penuh
  const defenseAt = t => {
    let p = 0;
    for (const u of seenBlue) if (dist(u, t) < 420) p += unitPower(u);
    if (canSee(t)) {
      getUnitsInsideBuilding(t.id, 'blue').forEach(u => { p += unitPower(u); });
    } else if (!t.isConstructing) {
      p += AVG_SQUAD_POWER; // tidak terlihat: taksir ada 1 kelompok berjaga
    }
    if (!t.isConstructing) {
      p += Math.sqrt(500 * (getTowerDamage(t) / BUILDING_TYPES.castle.fireRate));
    }
    return p;
  };

  // ---- 1. UPGRADE: sesuai tingkat kesulitan (Hard upgrade lebih awal, Easy hampir tidak pernah) ----
  const upgradable = redReady.filter(b => b.level < 3).sort((x, y) => x.level - y.level);
  if (upgradable.length > 0) {
    const upB = upgradable[0];
    const upCost = upB.level * 100;
    if (enemyCoins >= upCost && slotFill >= D.upgradeFill[upB.level - 1]) {
      enemyCoins -= upCost;
      upB.level += 1;
      const hpBonus = Math.round(BUILDING_TYPES[upB.type].maxHp * 0.35);
      upB.maxHp += hpBonus;
      upB.hp = Math.min(upB.maxHp, upB.hp + hpBonus);
      spawnParticles(upB.x, upB.y, '#fbbf24', 12);
    }
  }

  // ---- 2. REKRUT: pilih unit berbobot yang boleh & terjangkau (Hard menyesuaikan dgn pasukan biru yg terlihat) ----
  if (redReady.length > 0) {
    // Sebar rekrutan: pilih Castle yang paling sedikit berisi pasukan
    const spawnB = redReady
      .map(b => ({ b, n: getUnitsInsideBuilding(b.id, 'red').length + Math.random() * 0.5 }))
      .sort((x, y) => x.n - y.n)[0].b;

    const weights = { swordsman: 4, archer: 3, knight: 2, catapult: 1 };
    if (D.adapt && seenBlue.length > 0) {
      const cnt = t => seenBlue.filter(u => u.type === t).length;
      if (cnt('catapult') > 0) weights.knight += 3;    // Ksatria cepat memburu Ketapel
      if (cnt('archer') >= 2) weights.knight += 2;     // Ksatria cepat menutup jarak ke Pemanah
      if (cnt('knight') >= 1) weights.archer += 2;     // Pemanah menembak sambil Ksatria mendekat
      if (cnt('swordsman') >= 3) weights.archer += 1;  // banyak jarak dekat: tambah jarak jauh
    }
    const allowed = Object.keys(weights).filter(k => !getRecruitBlockReason(k, spawnB));
    if (allowed.length > 0) {
      const affordable = allowed.filter(k => UNIT_TYPES[k].cost <= enemyCoins);
      let pick;
      if (affordable.length > 0 && slip()) {
        // beli impulsif (lengah): unit apa saja yang terjangkau
        pick = affordable[Math.floor(Math.random() * affordable.length)];
      } else {
        const total = allowed.reduce((s, k) => s + weights[k], 0);
        let r = Math.random() * total;
        pick = allowed[0];
        for (const k of allowed) {
          r -= weights[k];
          if (r <= 0) { pick = k; break; }
        }
      }
      const cost = UNIT_TYPES[pick].cost;
      if (enemyCoins >= cost) {
        recruitUnit(pick, 'red', spawnB.id);
      } else if (cost - enemyCoins > 15 + income * 4) {
        // Terlalu jauh untuk ditabung: beli unit termahal yang terjangkau
        const cheap = affordable.sort((x, y) => UNIT_TYPES[y].cost - UNIT_TYPES[x].cost)[0];
        if (cheap) recruitUnit(cheap, 'red', spawnB.id);
      }
      // selain itu: sengaja menabung untuk unit pilihan
    }
  }

  // ---- 3. KELUAR DARI CASTLE: kelompok serbu / ekspansi; 1 penjaga tetap bila ada musuh terlihat di dekat ----
  const freeNeutrals = buildings.filter(
    n => n.team === 'neutral' && !units.some(u => u.team === 'red' && u.targetBuildingId === n.id)
  );
  let expandEjected = false;
  redReady.forEach(b => {
    const inside = getUnitsInsideBuilding(b.id, 'red');
    const healthy = inside.filter(u => u.hp >= u.maxHp * Math.max(0.9, D.healHp));
    if (healthy.length === 0) return;
    const threatened = seenBlue.some(u => dist(u, b) < 480);
    const avail = healthy.length - (threatened ? 1 : 0);
    if (avail <= 0) return;
    let n = 0;
    if (avail >= D.attackGroup || (slotFill >= 0.85 && avail >= 2)) {
      n = avail; // cukup untuk kelompok serbu
    } else if (freeNeutrals.length > 0 && !expandEjected) {
      n = Math.min(D.expandSquads, avail); // kirim kelompok merebut Castle netral
      expandEjected = true;
    }
    if (n > 0) aiEjectSquads(b, healthy.slice(0, n));
  });

  // ---- 3b. MUNDUR: kelompok yang terluka parah di medan perang pulang ke Castle terdekat ----
  if (D.retreatHp > 0) {
    redOutside.forEach(u => {
      if (u.enterBuildingId != null || u.hp >= u.maxHp * D.retreatHp) return;
      const home = redReady.slice().sort((x, y) => dist(u, x) - dist(u, y))[0];
      if (!home || dist(u, home) > 900 || slip()) return;
      u.targetUnitId = null;
      u.targetBuildingId = null;
      u.enterBuildingId = home.id;
      u.forcedMove = true;
      u.waypoints = findRoadPath(u.x, u.y, home.x, home.y, u.laneOffset);
    });
  }

  // ---- 4. PERINTAH PASUKAN YANG MENGANGGUR ----
  const isIdle = u =>
    u.team === 'red' &&
    u.insideBuildingId === null &&
    u.waypoints.length === 0 &&
    !u.targetBuildingId &&
    !u.targetUnitId &&
    !u.enterBuildingId;
  let idleReds = units.filter(isIdle);
  if (idleReds.length === 0) return;

  const refBuilding = redReady[0] || redBuildings[0];
  if (!refBuilding) return;

  // 4a. Pasukan terluka pulang ke Castle terdekat untuk pulih
  idleReds.filter(u => u.hp < u.maxHp * D.healHp).forEach(u => {
    const home = redReady.slice().sort((x, y) => dist(u, x) - dist(u, y))[0];
    if (home) {
      u.enterBuildingId = home.id;
      u.forcedMove = true;
      u.waypoints = findRoadPath(u.x, u.y, home.x, home.y, u.laneOffset);
    }
  });
  idleReds = idleReds.filter(isIdle);
  if (idleReds.length === 0) return;

  // 4b. Bantu bangun Castle yang baru direbut (maks. 2 kelompok, yang terdekat)
  const unbuilt = redBuildings.find(b => b.isConstructing && getUnitsInsideBuilding(b.id, 'red').length < 2);
  if (unbuilt) {
    const builders = idleReds.slice().sort((x, y) => dist(x, unbuilt) - dist(y, unbuilt)).slice(0, 2);
    builders.forEach(u => {
      u.enterBuildingId = unbuilt.id;
      u.forcedMove = true;
      u.waypoints = findRoadPath(u.x, u.y, unbuilt.x, unbuilt.y, u.laneOffset);
    });
    idleReds = idleReds.filter(isIdle);
    if (idleReds.length === 0) return;
  }

  // 4c. Bela Castle yang sedang diserang (hanya kelompok yang cukup dekat; kadang lengah)
  const attacked = redReady.find(b => b.lastDamageTime < 4);
  if (attacked && !slip()) {
    const helpers = idleReds.filter(u => dist(u, attacked) < 1100);
    if (helpers.length > 0) {
      helpers.forEach(u => {
        u.waypoints = findRoadPath(u.x, u.y, attacked.x, attacked.y, u.laneOffset);
      });
      return;
    }
  }

  // 4d. Ekspansi: rebut Castle netral terdekat
  const neutrals = buildings.filter(
    b => b.team === 'neutral' && !units.some(u => u.team === 'red' && u.targetBuildingId === b.id)
  );
  if (neutrals.length > 0 && !slip() && (redBuildings.length <= blues.length + 1 || Math.random() < 0.5)) {
    neutrals.sort((x, y) => dist(x, refBuilding) - dist(y, refBuilding));
    const target = neutrals[0];
    idleReds
      .slice()
      .sort((x, y) => dist(x, target) - dist(y, target))
      .slice(0, D.expandSquads)
      .forEach(u => aiSendTo(u, target));
    idleReds = idleReds.filter(isIdle);
    if (idleReds.length === 0) return;
  }

  // 4e. Serangan: kumpulkan dulu pasukan, pilih target, dan serbu bersama bila cukup kuat
  const enough = idleReds.length >= D.attackGroup || (slotFill >= 0.85 && idleReds.length >= 2);
  if (blues.length > 0 && enough) {
    let targetB;
    if (slip()) {
      targetB = blues[Math.floor(Math.random() * blues.length)]; // salah pilih target
    } else {
      const cx = idleReds.reduce((s, u) => s + u.x, 0) / idleReds.length;
      const cy = idleReds.reduce((s, u) => s + u.y, 0) / idleReds.length;
      const S = D.smartTarget;
      const score = t => {
        let sc = dist(t, { x: cx, y: cy });
        if (S > 0) {
          sc += S * defenseAt(t) * 2;                 // hindari yang dijaga ketat
          if (t.isConstructing) sc -= S * 500;        // Castle baru direbut = rentan
          sc -= S * (1 - t.hp / t.maxHp) * 300;       // Castle yang sudah rusak
        }
        return sc;
      };
      targetB = blues.slice().sort((x, y) => score(x) - score(y))[0];
      if (D.minPowerRatio > 0) {
        const mine = idleReds.reduce((sum, u) => sum + unitPower(u), 0);
        // Belum cukup kuat: tunggu tambahan (kecuali slot sudah hampir penuh sehingga tak bisa bertambah)
        if (mine < D.minPowerRatio * defenseAt(targetB) && slotFill < 0.9) return;
      }
    }
    idleReds.forEach(u => aiSendTo(u, targetB));
  }
}

// ===========================================================================
// RENDER CASTLE ABAD PERTENGAHAN
// ===========================================================================
function drawBuildings(ctx) {
  for (const b of buildings) {
    const teamPrimary = b.team === 'blue' ? '#2563eb' : (b.team === 'red' ? '#dc2626' : '#64748b');
    const teamRoof = b.team === 'blue' ? '#1d4ed8' : (b.team === 'red' ? '#b91c1c' : '#475569');
    const teamBanner = b.team === 'blue' ? '#60a5fa' : (b.team === 'red' ? '#f87171' : '#cbd5e1');
    const stoneWall = b.team === 'blue' ? '#cbd5e1' : (b.team === 'red' ? '#e2e8f0' : '#94a3b8');
    const stoneDark = '#475569';
    const insideSquads = getUnitsInsideBuilding(b.id, b.team);

    const shakeX = b.hitShake > 0 ? Math.sin(animTime * 55) * 4 * b.hitShake : 0;

    // Lingkaran putus-putus = batas jangkauan pemanah Castle yang dipilih (naik tiap level)
    if (b.id === popupBuildingId && !b.isConstructing) {
      const rangeR = getTowerRange(b);
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.fillStyle = 'rgba(134, 239, 172, 0.06)';
      ctx.strokeStyle = 'rgba(134, 239, 172, 0.85)';
      ctx.lineWidth = 3;
      ctx.setLineDash([14, 12]);
      ctx.lineDashOffset = -animTime * 18;
      ctx.beginPath();
      ctx.arc(0, 0, rangeR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    ctx.save();
    ctx.translate(b.x + shakeX, b.y);
    ctx.scale(1.22, 1.22);

    if (b.id === popupBuildingId) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, b.radius + 14, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.beginPath();
    ctx.ellipse(0, b.radius * 0.74, b.radius * 1.12, b.radius * 0.46, 0, 0, Math.PI * 2);
    ctx.fill();

    if (b.isConstructing) {
      ctx.fillStyle = 'rgba(30, 41, 59, 0.88)';
      ctx.strokeStyle = teamPrimary;
      ctx.lineWidth = 3.5;
      ctx.setLineDash([8, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, b.radius * 0.94, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(-b.radius * 0.75, 20);
      ctx.lineTo(-b.radius * 0.55, -28);
      ctx.moveTo(b.radius * 0.75, 20);
      ctx.lineTo(b.radius * 0.55, -28);
      ctx.moveTo(-b.radius * 0.65, -24);
      ctx.lineTo(b.radius * 0.65, -24);
      ctx.stroke();

      if (insideSquads.length > 0) {
        const swing = Math.sin(animTime * 11) * 0.45;
        ctx.save();
        ctx.translate(0, -b.radius - 36);
        ctx.rotate(swing);
        ctx.font = '20px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('🔨', 0, 0);
        ctx.restore();
      }
    } else {
      // 1. Menara Utama Tengah
      ctx.fillStyle = stoneWall;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.roundRect(-22, -44, 44, 34, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = teamRoof;
      ctx.beginPath();
      ctx.moveTo(-25, -44);
      ctx.lineTo(0, -64);
      ctx.lineTo(25, -44);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Tiang & Bendera Panji Kerajaan
      const wave = Math.sin(animTime * 6 + b.id) * 3.5;
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(0, -64);
      ctx.lineTo(0, -82);
      ctx.stroke();

      ctx.fillStyle = teamBanner;
      ctx.beginPath();
      ctx.moveTo(0, -82);
      ctx.quadraticCurveTo(11, -80 + wave, 22, -76 + wave * 0.6);
      ctx.lineTo(0, -70);
      ctx.closePath();
      ctx.fill();

      // 2. Dinding Benteng Utama & Halaman Dalam
      ctx.fillStyle = stoneWall;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(-38, -22, 76, 54, 8);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = teamPrimary;
      ctx.fillRect(-36, -10, 72, 10);

      ctx.fillStyle = 'rgba(15, 23, 42, 0.56)';
      ctx.beginPath();
      ctx.roundRect(-24, -6, 48, 34, 6);
      ctx.fill();

      // 3. Menara Penjaga Kiri & Kanan
      [-38, 22].forEach(tx => {
        ctx.fillStyle = stoneWall;
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2.5;
        ctx.fillRect(tx, -34, 16, 66);
        ctx.strokeRect(tx, -34, 16, 66);

        ctx.fillStyle = teamPrimary;
        ctx.fillRect(tx + 1, -18, 14, 7);

        ctx.fillStyle = teamRoof;
        ctx.beginPath();
        ctx.moveTo(tx - 3, -34);
        ctx.lineTo(tx + 8, -49);
        ctx.lineTo(tx + 19, -34);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      });

      // 4. Gerbang Lengkungan Castle
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = stoneDark;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 22, 10, Math.PI, 0);
      ctx.lineTo(10, 32);
      ctx.lineTo(-10, 32);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 5. Gigi Benteng
      ctx.fillStyle = stoneWall;
      for (let mx = -18; mx <= 12; mx += 10) {
        ctx.fillRect(mx, -26, 6, 5);
      }

      if (b.level >= 2) {
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2;
        ctx.strokeRect(-39, -23, 78, 56);
      }

      if (b.hitFlash > 0) {
        ctx.fillStyle = `rgba(239, 68, 68, ${b.hitFlash * 0.45})`;
        ctx.beginPath();
        ctx.arc(0, 0, b.radius + 4, 0, Math.PI * 2);
        ctx.fill();
      }

    }

    const hpRatio = Math.max(0, b.hp / b.maxHp);

    // Label jumlah kelompok & total prajurit di dalam Castle
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    const totalMembersInside = insideSquads.reduce((sum, sq) => sum + getAliveMemberCount(sq), 0);
    const totalBuildRate = insideSquads.reduce((sum, sq) => sum + getSquadBuildRate(sq), 0);

    if (b.isConstructing) {
      const pct = Math.round(hpRatio * 100);
      ctx.fillStyle = '#0f172a';
      ctx.fillText(`${pct}% (+${totalBuildRate}/dtk) • 🔨 ${insideSquads.length} Klp`, 1, b.radius + 19);
      ctx.fillStyle = insideSquads.length > 0 ? '#fde047' : '#cbd5e1';
      ctx.fillText(`${pct}% (+${totalBuildRate}/dtk) • 🔨 ${insideSquads.length} Klp`, 0, b.radius + 18);
    }

    ctx.restore();
  }

  // HUD castle (bar HP, level, chip kelompok) digambar terakhir agar tidak tertutup castle lain
  for (const b of buildings) drawCastleHud(ctx, b);
}


// ===========================================================================
// HUD CASTLE: bar HP bulat + lingkaran level, dan chip kelompok di atas castle
// Chip = 1 jenis unit (ikon + jumlah kelompok di bawahnya + garis HP).
// Ketuk chip = rincian per kelompok, seret dari chip = perintah ke semua kelompok jenis itu.
// ===========================================================================
const CHIP_TYPE_ORDER = ['swordsman', 'archer', 'knight', 'catapult'];

function getCastleGroups(b) {
  const inside = getUnitsInsideBuilding(b.id, b.team);
  const map = {};
  inside.forEach(u => { (map[u.type] = map[u.type] || []).push(u); });
  return CHIP_TYPE_ORDER.filter(k => map[k]).map(k => {
    const sq = map[k];
    const hp = sq.reduce((s, u) => s + u.hp, 0);
    const mx = sq.reduce((s, u) => s + u.maxHp, 0);
    return { type: k, squads: sq, hpPct: mx > 0 ? hp / mx : 1 };
  });
}

function getHpLineColor(p) { return p > 0.6 ? '#4ade80' : (p > 0.3 ? '#f59e0b' : '#ef4444'); }

// Tata letak HUD satu castle (koordinat dunia). Dipakai untuk menggambar sekaligus uji sentuh.
function getCastleHudLayout(b) {
  const hs = getBadgeScale();
  const hsB = Math.max(1, hs * 0.8);
  const L = {
    hs, hsB, chips: [], badges: [], box: null, boxH: 0, lift: b.hudLift || 0, targetLift: 0,
    chipW: 26 * hs, chipH: 40 * hs, gap: 4 * hs, hpH: 3.5 * hs
  };
  const anchorY = b.y - 106;

  let items = null;
  if (b.team === 'blue') {
    const groups = getCastleGroups(b);
    if (b.expandedType && !groups.some(g => g.type === b.expandedType)) b.expandedType = null;
    if (groups.length > 0) items = { groups, enemyCount: 0 };
  } else if (b.team === 'red') {
    const n = getUnitsInsideBuilding(b.id, 'red').length;
    if (n > 0) items = { groups: [], enemyCount: n };
  }

  if (items) {
    const { chipW, chipH, gap, hpH } = L;
    const badgeR = 11 * hs, badgeGap = 4 * hs;
    const exp = items.groups.find(g => g.type === b.expandedType);
    let totalW, contentH = chipH;
    let cols = 0, rows = 0;
    if (exp) {
      cols = Math.min(4, exp.squads.length);
      rows = Math.ceil(exp.squads.length / 4);
      totalW = chipW + gap * 2 + cols * badgeR * 2 + (cols - 1) * badgeGap;
      contentH = Math.max(chipH, rows * (badgeR * 2 + badgeGap) - badgeGap);
    } else {
      const n = Math.max(1, items.groups.length);
      totalW = n * chipW + (n - 1) * gap;
    }
    const boxH = contentH + hpH + 3 * hs;
    const top = anchorY - boxH;
    const x0 = b.x - totalW / 2;
    L.boxH = boxH;
    L.box = { x: x0 - 4 * hs, y: top - 3 * hs, w: totalW + 8 * hs, h: boxH + 6 * hs };
    L.targetLift = boxH + 7 * hs;

    if (items.enemyCount > 0) {
      L.chips.push({ enemy: true, count: items.enemyCount, x: x0, y: top, w: chipW, h: chipH });
    } else if (exp) {
      L.chips.push({ type: exp.type, g: exp, b, x: x0, y: top + (contentH - chipH) / 2, w: chipW, h: chipH, expanded: true });
      const bx0 = x0 + chipW + gap * 2 + badgeR;
      exp.squads.forEach((u, i) => {
        const c = i % 4, r = Math.floor(i / 4);
        const rowsH = rows * (badgeR * 2 + badgeGap) - badgeGap;
        L.badges.push({
          u, b, r: badgeR,
          cx: bx0 + c * (badgeR * 2 + badgeGap),
          cy: top + (contentH - rowsH) / 2 + badgeR + r * (badgeR * 2 + badgeGap)
        });
      });
    } else {
      items.groups.forEach((g, i) => {
        L.chips.push({ type: g.type, g, b, x: x0 + i * (chipW + gap), y: top, w: chipW, h: chipH });
      });
    }
  }
  L.anchorY = anchorY;
  return L;
}

// Uji sentuh chip / lingkaran kelompok milik pemain (koordinat dunia)
function hitCastleHud(pos) {
  const vs = getViewScale();
  const pad = 6 / vs;
  for (const b of buildings) {
    if (b.team !== 'blue') continue;
    const L = getCastleHudLayout(b);
    for (const it of L.badges) {
      if (Math.hypot(pos.x - it.cx, pos.y - it.cy) <= Math.max(it.r + pad, 15 / vs)) return { kind: 'badge', b, u: it.u };
    }
    for (const it of L.chips) {
      if (it.enemy) continue;
      if (pos.x >= it.x - L.gap / 2 - pad * 0.3 && pos.x <= it.x + it.w + L.gap / 2 + pad * 0.3 &&
          pos.y >= it.y - pad && pos.y <= it.y + it.h + L.hpH + 3 * L.hs + pad) {
        return { kind: 'chip', b, type: it.type, squads: it.g.squads };
      }
    }
  }
  return null;
}

function hudRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}

function drawCastleHud(ctx, b) {
  const L = getCastleHudLayout(b);
  const { hs, hsB } = L;

  // Gerak halus bar HP naik/turun saat chip muncul / hilang
  b.hudLift = (b.hudLift || 0) + (L.targetLift - (b.hudLift || 0)) * 0.25;
  if (Math.abs(b.hudLift - L.targetLift) < 0.3) b.hudLift = L.targetLift;

  // --- Bar HP bulat + lingkaran level di kiri ---
  const barW = 84 * hsB, barH = 11 * hsB, lvR = 11.5 * hsB;
  const barLeft = b.x - barW / 2 + lvR / 2;
  const barBottom = L.anchorY - b.hudLift;
  const barTop = barBottom - barH;
  const hpRatio = Math.max(0, Math.min(1, b.hp / b.maxHp));
  const fillCol = b.isConstructing ? '#f59e0b'
    : (b.team === 'blue' ? '#38bdf8' : (b.team === 'red' ? '#ef4444' : '#cbd5e1'));

  ctx.save();
  ctx.fillStyle = '#0f172a';
  hudRoundRect(ctx, barLeft - 1.5 * hsB, barTop - 1.5 * hsB, barW + 3 * hsB, barH + 3 * hsB, barH);
  ctx.fill();
  if (hpRatio > 0) {
    ctx.save();
    hudRoundRect(ctx, barLeft, barTop, barW, barH, barH);
    ctx.clip();
    ctx.fillStyle = fillCol;
    ctx.fillRect(barLeft, barTop, barW * hpRatio, barH);
    ctx.restore();
  }

  const lvX = barLeft, lvY = barTop + barH / 2;
  ctx.beginPath();
  ctx.arc(lvX, lvY, lvR, 0, Math.PI * 2);
  ctx.fillStyle = '#0f172a';
  ctx.fill();
  ctx.lineWidth = 2.2 * hsB;
  ctx.strokeStyle = b.level >= 3 ? '#fbbf24' : (b.level === 2 ? '#e2e8f0' : '#64748b');
  ctx.stroke();
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold ' + Math.round(13 * hsB) + 'px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(b.level), lvX, lvY + 0.5 * hsB);

  // --- Chip kelompok ---
  if (L.box) {
    const exp = L.chips.length > 0 && L.chips[0].expanded;
    if (exp) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
      hudRoundRect(ctx, L.box.x, L.box.y, L.box.w, L.box.h - L.hpH - 2 * hs, 14 * hs);
      ctx.fill();
    }
    const pulse = 0.45 + Math.sin(animTime * 7) * 0.25;
    const healing = !b.isConstructing && b.hp >= b.maxHp;

    for (const c of L.chips) {
      const enemy = !!c.enemy;
      const squads = enemy ? [] : c.g.squads;
      const selCount = squads.filter(u => u.selected).length;

      if (selCount > 0) {
        ctx.save();
        ctx.strokeStyle = '#4ade80';
        ctx.lineWidth = 2.2 * hs;
        if (selCount < squads.length) ctx.setLineDash([4 * hs, 3 * hs]);
        hudRoundRect(ctx, c.x - 2.6 * hs, c.y - 2.6 * hs, c.w + 5.2 * hs, c.h + 5.2 * hs, c.w);
        ctx.stroke();
        ctx.restore();
      }

      ctx.fillStyle = enemy ? '#64748b' : '#0ea5e9';
      ctx.strokeStyle = '#0b1220';
      ctx.lineWidth = 2.2 * hs;
      hudRoundRect(ctx, c.x, c.y, c.w, c.h, c.w);
      ctx.fill();
      ctx.stroke();

      if (!enemy && healing && c.g.hpPct < 1) {
        ctx.strokeStyle = `rgba(74, 222, 128, ${pulse + 0.25})`;
        ctx.lineWidth = 1.8 * hs;
        hudRoundRect(ctx, c.x + 1.5 * hs, c.y + 1.5 * hs, c.w - 3 * hs, c.h - 3 * hs, c.w);
        ctx.stroke();
      }

      const cx = c.x + c.w / 2;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.font = Math.round(15 * hs) + 'px sans-serif';
      ctx.fillText(enemy ? '🛡️' : UNIT_TYPES[c.type].icon, cx, c.y + c.h * 0.34);

      const num = String(enemy ? c.count : squads.length);
      ctx.font = 'bold ' + Math.round(14 * hs) + 'px sans-serif';
      ctx.lineWidth = 3 * hs;
      ctx.strokeStyle = '#0b1220';
      ctx.strokeText(num, cx, c.y + c.h * 0.77);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(num, cx, c.y + c.h * 0.77);

      if (!enemy) {
        const ly = c.y + c.h + 3.5 * hs;
        ctx.fillStyle = '#0f172a';
        hudRoundRect(ctx, c.x + 1 * hs, ly, c.w - 2 * hs, L.hpH, L.hpH);
        ctx.fill();
        ctx.fillStyle = getHpLineColor(c.g.hpPct);
        hudRoundRect(ctx, c.x + 1 * hs, ly, Math.max(L.hpH, (c.w - 2 * hs) * c.g.hpPct), L.hpH, L.hpH);
        ctx.fill();
      }
    }

    // Rincian: lingkaran per kelompok (isi menurun mengikuti HP, seperti lingkaran HP di lapangan)
    for (const bd of L.badges) {
      const u = bd.u;
      const pct = Math.max(0, Math.min(1, u.hp / u.maxHp));
      if (u.selected) {
        ctx.strokeStyle = '#4ade80';
        ctx.lineWidth = 2.2 * hs;
        ctx.beginPath();
        ctx.arc(bd.cx, bd.cy, bd.r + 3 * hs, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(bd.cx, bd.cy, bd.r, 0, Math.PI * 2);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
      ctx.save();
      ctx.clip();
      const topY = bd.cy + bd.r - 2 * bd.r * pct;
      ctx.fillStyle = '#0ea5e9';
      ctx.fillRect(bd.cx - bd.r, topY, bd.r * 2, bd.cy + bd.r - topY + 1);
      ctx.restore();
      ctx.lineWidth = 2.6 * hs;
      ctx.strokeStyle = '#0b1220';
      ctx.beginPath();
      ctx.arc(bd.cx, bd.cy, bd.r - 1.3 * hs, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = Math.round(12 * hs) + 'px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(UNIT_TYPES[u.type].icon, bd.cx, bd.cy + 0.5 * hs);
    }
  }
  ctx.restore();
  ctx.textBaseline = 'alphabetic';
}

// ===========================================================================
// RENDER FORMASI PASUKAN BERKELOMPOK (ANGGOTA BERKURANG SESUAI SISA HP)
// ===========================================================================
function getSquadFormationOffsets(squadSize) {
  if (squadSize === 8) {
    // 2 baris x 4 kolom formasi pasukan sedikit lebih besar & rapi
    return [
      { dx: -19.5, dy: -9 },
      { dx: -6.5,  dy: -9 },
      { dx: 6.5,   dy: -9 },
      { dx: 19.5,  dy: -9 },
      { dx: -19.5, dy: 9 },
      { dx: -6.5,  dy: 9 },
      { dx: 6.5,   dy: 9 },
      { dx: 19.5,  dy: 9 }
    ];
  }
  if (squadSize === 4) {
    // Formasi 2 x 2 Ksatria
    return [
      { dx: -13.5, dy: -11 },
      { dx: 13.5,  dy: -11 },
      { dx: -13.5, dy: 11 },
      { dx: 13.5,  dy: 11 }
    ];
  }
  return [{ dx: 0, dy: 0 }];
}

function drawSingleSoldier(ctx, x, y, unitType, team, colorAccent, r) {
  // Bayangan kaki prajurit
  const capsule = unitType !== 'knight';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
  ctx.beginPath();
  ctx.ellipse(x, y + (capsule ? r * 1.05 : r * 0.78), r, r * 0.48, 0, 0, Math.PI * 2);
  ctx.fill();

  // Badan prajurit
  ctx.fillStyle = team === 'blue' ? '#3b82f6' : '#ef4444';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  if (capsule) {
    const cw = r * 1.5, ch = r * 2.3;
    ctx.roundRect(x - cw / 2, y - ch / 2, cw, ch, cw / 2);
  } else {
    ctx.arc(x, y, r, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.stroke();

  // Senjata / emblem khas jenis unit
  ctx.fillStyle = colorAccent;
  if (unitType === 'swordsman') {
    ctx.fillRect(x - 1.4, y - r * 0.62, 2.8, r * 1.24);
  } else if (unitType === 'archer') {
    ctx.beginPath();
    ctx.arc(x, y, r * 0.42, 0, Math.PI * 2);
    ctx.fill();
  } else if (unitType === 'knight') {
    ctx.beginPath();
    ctx.moveTo(x, y - r * 0.68);
    ctx.lineTo(x + r * 0.6, y + r * 0.52);
    ctx.lineTo(x - r * 0.6, y + r * 0.52);
    ctx.closePath();
    ctx.fill();
  }
}

function drawCatapultMachine(ctx, x, y, team, colorAccent, r) {
  ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
  ctx.beginPath();
  ctx.ellipse(x, y + r * 0.75, r * 1.05, r * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = team === 'blue' ? '#2563eb' : '#dc2626';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.roundRect(x - r * 0.85, y - r * 0.68, r * 1.7, r * 1.36, 5);
  ctx.fill();
  ctx.stroke();

  // Roda kayu samping
  ctx.fillStyle = '#451a03';
  ctx.fillRect(x - r * 0.95, y - r * 0.52, 4, r * 1.04);
  ctx.fillRect(x + r * 0.95 - 4, y - r * 0.52, 4, r * 1.04);

  // Lengan pelontar batu
  ctx.fillStyle = colorAccent;
  ctx.fillRect(x - 3, y - r * 0.75, 6, r * 1.35);
  ctx.beginPath();
  ctx.arc(x, y - r * 0.55, 4.5, 0, Math.PI * 2);
  ctx.fill();
}

// Perang tanpa barisan: anggota pasukan jarak dekat berpencar dan menyerbu musuh masing-masing
// (mengerumuni dari sisi yang menghadap mereka). Pemanah hanya merenggang. Saat tidak bertempur, kembali berbaris.
function updateSquadScatter(u, dt) {
  if (u.type === 'catapult' || u.insideBuildingId !== null) return;
  if (!u.mem) {
    u.mem = getSquadFormationOffsets(u.squadSize).map(o => ({
      bx: o.dx, by: o.dy, x: o.dx, y: o.dy,
      ang: 0, rr: 0, spd: 1, delay: 0,
      jx: (Math.random() * 2 - 1) * 8, jy: (Math.random() * 2 - 1) * 6
    }));
  }
  u.combatT = Math.max(0, (u.combatT || 0) - dt);
  const fighting = u.combatT > 0 && u.fx !== undefined;
  if (fighting && !u.fightOn) {
    u.fightOn = true; // barisan pecah: tiap anggota memilih posisi serang, berangkat dengan jeda & kecepatan berbeda
    for (const m of u.mem) {
      m.ang = (Math.random() * 2 - 1) * 1.9;
      m.rr = Math.random();
      m.spd = 0.8 + Math.random() * 0.5;
      m.delay = Math.random() * 0.45;
    }
  }
  if (!fighting && u.fightOn) {
    u.fightOn = false; // selesai bertempur: tiap anggota kembali ke barisan satu per satu, pelan-pelan
    for (const m of u.mem) m.rdelay = 0.35 + Math.random() * 0.9;
  }
  const melee = u.type !== 'archer';
  const toUs = fighting ? Math.atan2(u.y - u.fy, u.x - u.fx) : 0;
  for (const m of u.mem) {
    if (fighting && melee) {
      m.delay -= dt;
      if (m.delay > 0) continue;
      const a = toUs + m.ang;
      const rad = u.fr + m.rr * 14;
      const dx = (u.fx - u.x) + Math.cos(a) * rad - m.x;
      const dy = (u.fy - u.y) + Math.sin(a) * rad - m.y;
      const d = Math.hypot(dx, dy);
      if (d > 0.5) {
        const step = Math.min(d, 125 * m.spd * dt);
        m.x += (dx / d) * step;
        m.y += (dy / d) * step;
      }
    } else {
      if (!fighting && m.rdelay > 0) { m.rdelay -= dt; continue; }
      const tx = fighting ? m.bx * 1.7 + m.jx : m.bx;
      const ty = fighting ? m.by * 1.7 + m.jy : m.by;
      const dx = tx - m.x, dy = ty - m.y, d = Math.hypot(dx, dy);
      if (d > 0.3) {
        const v = Math.min(34 * m.spd, 6 + d * 1.1); // melambat saat mendekati posisi barisan
        const step = Math.min(d, v * dt);
        m.x += (dx / d) * step;
        m.y += (dy / d) * step;
      }
    }
  }
}

// Geometri lingkaran HP (dipakai untuk gambar, seleksi & seret perintah)
function getBadgeScale() { return Math.min(2.4, Math.max(1, 0.8 / getViewScale())); }
function getBadgeGeom(u) {
  const hs = getBadgeScale(), r = 17 * hs;
  return { x: u.x, y: u.y - 30 - r, r, hs };
}
// Apakah titik dunia 'pos' mengenai lingkaran HP unit (atau token unit di dalam Castle)
function unitHit(u, pos, pad = 1.3) {
  if (u.insideBuildingId !== null) return Math.hypot(u.x - pos.x, u.y - pos.y) <= u.radius + 24;
  const g = getBadgeGeom(u);
  return Math.hypot(g.x - pos.x, g.y - pos.y) <= Math.max(g.r * pad, 24 / getViewScale());
}

// Lingkaran HP: isi warna tim turun ke bawah seiring HP berkurang, ikon tipe unit di tengah
function drawHpBadge(ctx, u, hs) {
  const cfg = UNIT_TYPES[u.type];
  const { x: cx, y: cy, r } = getBadgeGeom(u);
  const pct = Math.max(0, Math.min(1, u.hp / u.maxHp));
  const col = u.team === 'blue' ? '#0ea5e9' : '#ef4444';
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.save();
  ctx.clip();
  const top = cy + r - 2 * r * pct;
  ctx.fillStyle = col;
  ctx.fillRect(cx - r, top, 2 * r, cy + r - top + 1);
  ctx.restore();

  const bw = 3.4 * hs;
  ctx.lineWidth = bw;
  ctx.strokeStyle = '#0b1220';
  ctx.beginPath();
  ctx.arc(cx, cy, r - bw / 2, 0, Math.PI * 2);
  ctx.stroke();

  if (u.selected && u.team === 'blue') {
    ctx.lineWidth = 1.5 * hs;
    ctx.strokeStyle = 'rgba(74, 222, 128, ' + (0.75 + Math.sin(animTime * 6) * 0.25) + ')';
    ctx.beginPath();
    ctx.arc(cx, cy, r + 1.6 * hs, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.font = Math.round(r * 1.0) + 'px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(cfg.icon, cx, cy + 1);

  if (u.stance === 'hold') {
    ctx.font = Math.round(13 * hs) + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('🛡️', cx + r * 0.85, cy + r * 0.85);
  } else if (u.squadSize > 1) {
    const cnt = String(getAliveMemberCount(u));
    ctx.font = 'bold ' + Math.round(11.5 * hs) + 'px sans-serif';
    ctx.lineWidth = 2.6 * hs;
    ctx.strokeStyle = '#0b1220';
    ctx.strokeText(cnt, cx + r * 0.85, cy + r * 0.85);
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(cnt, cx + r * 0.85, cy + r * 0.85);
  }
  ctx.restore();
}

function drawUnits(ctx) {
  const badgeList = [];
  for (const u of units) {
    const cfg = UNIT_TYPES[u.type];
    const isInside = u.insideBuildingId !== null;
    const aliveCount = getAliveMemberCount(u);

    // Lingkaran seleksi hijau di bawah kelompok terpilih
    if (u.selected && u.team === 'blue') {
      const selR = isInside ? 14 : u.radius + 4;
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 2.6;

      if (!isInside && u.waypoints.length > 0) {
        ctx.strokeStyle = 'rgba(74, 222, 128, 0.26)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(u.x, u.y);
        ctx.lineTo(u.waypoints[0].x, u.waypoints[0].y);
        ctx.stroke();
      }
    }

    // Unit di dalam Castle ditampilkan sebagai chip di atas Castle (lihat drawCastleHud)
    if (isInside) continue;

    // Di lapangan: gambar formasi pasukan sebanyak aliveCount (berkurang saat HP turun)
    const isMoving = u.waypoints.length > 0;
    const offsets = getSquadFormationOffsets(u.squadSize);

    if (u.type === 'catapult') {
      const bob = isMoving ? Math.sin(animTime * 10 + u.id) * 1.2 : 0;
      drawCatapultMachine(ctx, u.x, u.y + bob, u.team, cfg.colorAccent, 22);
    } else {
      const memberR = u.type === 'knight' ? 9.8 : 7.8;
      for (let i = 0; i < aliveCount; i++) {
        const mm = u.mem && u.mem[i];
        const off = mm ? { dx: mm.x, dy: mm.y } : (offsets[i] || { dx: 0, dy: 0 });
        let stepBob = isMoving ? Math.sin(animTime * 13 + i * 1.3 + u.id) * 1.4 : 0;
        let lx = 0;
        if (!isMoving && u.combatT > 0 && u.fx !== undefined && u.type !== 'archer') {
          const ddx = u.fx - (u.x + off.dx), ddy = u.fy - (u.y + off.dy), dd = Math.hypot(ddx, ddy) || 1;
          const lg = Math.max(0, Math.sin(animTime * 9 + i * 2.1 + u.id)) * 3.2;
          lx = (ddx / dd) * lg;
          stepBob = (ddy / dd) * lg;
        }
        drawSingleSoldier(
          ctx,
          u.x + off.dx + lx,
          u.y + off.dy + stepBob,
          u.type,
          u.team,
          cfg.colorAccent,
          memberR
        );
      }
    }

    badgeList.push(u);
  }

  // Lingkaran HP digambar terakhir agar tidak tertutup unit lain; membesar sedikit saat peta di-zoom out
  const hs = getBadgeScale();
  for (const u of badgeList) drawHpBadge(ctx, u, hs);
}

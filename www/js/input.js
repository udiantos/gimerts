// ===========================================================================
// SELECT KOTAK UNTUK PILIH KELOMPOK + SERET PERINTAH + ZOOM & PAN KAMERA
// ===========================================================================
function getCanvasCoords(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const vs = getViewScale();
  const wx = (clientX - rect.left - rect.width / 2) / vs + WORLD_W / 2 + cameraPanX;
  const wy = (clientY - rect.top - rect.height / 2) / vs + WORLD_H / 2 + cameraPanY;
  return {
    x: Math.max(0, Math.min(WORLD_W, wx)),
    y: Math.max(0, Math.min(WORLD_H, wy))
  };
}

function worldToContainerPixels(wx, wy) {
  const cRect = canvas.getBoundingClientRect();
  const pRect = document.getElementById('game-container').getBoundingClientRect();
  const vs = getViewScale();
  return {
    px: (cRect.left - pRect.left) + cRect.width / 2 + (wx - WORLD_W / 2 - cameraPanX) * vs,
    py: (cRect.top - pRect.top) + cRect.height / 2 + (wy - WORLD_H / 2 - cameraPanY) * vs,
    containerW: pRect.width,
    containerH: pRect.height
  };
}

function getBoxBounds(p1, p2) {
  return {
    minX: Math.min(p1.x, p2.x),
    maxX: Math.max(p1.x, p2.x),
    minY: Math.min(p1.y, p2.y),
    maxY: Math.max(p1.y, p2.y)
  };
}

function isUnitInsideSelectionBox(u, box) {
  if (u.insideBuildingId === null) { // unit di lapangan dipilih lewat lingkaran HP-nya
    const g = getBadgeGeom(u);
    const gp = g.r * 0.6;
    return g.x >= box.minX - gp && g.x <= box.maxX + gp && g.y >= box.minY - gp && g.y <= box.maxY + gp;
  }
  if (u.team === 'blue') { // unit di dalam Castle: kena juga bila kotak mencakup chip jenisnya
    const hb = buildings.find(x => x.id === u.insideBuildingId);
    if (hb) {
      const L = getCastleHudLayout(hb);
      for (const c of L.chips) {
        if (c.type === u.type) {
          const ccx = c.x + c.w / 2, ccy = c.y + c.h / 2;
          if (ccx >= box.minX && ccx <= box.maxX && ccy >= box.minY && ccy <= box.maxY) return true;
        }
      }
    }
  }
  const pad = u.insideBuildingId !== null ? 12 : u.radius * 0.75;
  return (
    u.x >= box.minX - pad &&
    u.x <= box.maxX + pad &&
    u.y >= box.minY - pad &&
    u.y <= box.maxY + pad
  );
}

// ===========================================================================
// PERINTAH GERAK, SERANG & MASUK/KELUAR CASTLE UNTUK KELOMPOK TERPILIH
// ===========================================================================
function issueCommand(tx, ty) {
  const selected = units.filter(u => u.team === 'blue' && u.selected);
  if (selected.length === 0) return false;
  buildings.forEach(b => { b.expandedType = null; });

  const clickedBuilding = buildings.find(b => Math.hypot(b.x - tx, b.y - ty) <= b.radius + 18);
  const clickedEnemy = units.find(
    u => u.team === 'red' && u.insideBuildingId === null && (Math.hypot(u.x - tx, u.y - ty) <= u.radius + 16 || unitHit(u, { x: tx, y: ty }))
  );

  const cols = Math.ceil(Math.sqrt(selected.length));
  let anyExitedBuilding = false;
  let exitSourceBuilding = null;

  selected.forEach((u, index) => {
    if (u.insideBuildingId !== null) {
      if (clickedBuilding && clickedBuilding.id === u.insideBuildingId) {
        return;
      }
      const prevB = buildings.find(b => b.id === u.insideBuildingId);
      u.insideBuildingId = null;
      if (prevB) {
        anyExitedBuilding = true;
        exitSourceBuilding = prevB;
        const outAng = Math.atan2(ty - prevB.y, tx - prevB.x) + (Math.random() - 0.5) * 0.5;
        u.x = prevB.x + Math.cos(outAng) * (prevB.radius + 32);
        u.y = prevB.y + Math.sin(outAng) * (prevB.radius + 32);
      }
    }

    const row = Math.floor(index / cols);
    const col = index % cols;
    const offsetX = (col - (cols - 1) / 2) * 38;
    const offsetY = (row - (cols - 1) / 2) * 38;

    if (clickedBuilding && clickedBuilding.team === 'blue') {
      u.enterBuildingId = clickedBuilding.id;
      u.targetBuildingId = null;
      u.targetUnitId = null;
      u.forcedMove = true;
      u.waypoints = findRoadPath(u.x, u.y, clickedBuilding.x, clickedBuilding.y, u.laneOffset);
    } else if (clickedBuilding && clickedBuilding.team !== 'blue') {
      u.targetBuildingId = clickedBuilding.id;
      u.enterBuildingId = null;
      u.targetUnitId = null;
      u.forcedMove = false;
      u.waypoints = findRoadPath(
        u.x,
        u.y,
        clickedBuilding.x + offsetX * 0.35,
        clickedBuilding.y + offsetY * 0.35,
        u.laneOffset
      );
    } else if (clickedEnemy) {
      u.targetUnitId = clickedEnemy.id;
      u.targetBuildingId = null;
      u.enterBuildingId = null;
      u.forcedMove = false;
      u.waypoints = [{ x: clickedEnemy.x, y: clickedEnemy.y }];
    } else {
      u.targetUnitId = null;
      u.targetBuildingId = null;
      u.enterBuildingId = null;
      u.forcedMove = true;
      const destX = Math.max(46, Math.min(WORLD_W - 46, tx + offsetX));
      const destY = Math.max(46, Math.min(WORLD_H - 46, ty + offsetY));
      u.waypoints = findRoadPath(u.x, u.y, destX, destY, u.laneOffset);
    }
  });

  if (anyExitedBuilding && exitSourceBuilding) {
    spawnGatePulse(exitSourceBuilding.x, exitSourceBuilding.y, 'exit');
    addFloatingText(exitSourceBuilding.x, exitSourceBuilding.y - exitSourceBuilding.radius - 14, 'KELUAR ⬆', '#34d399');
    SFX.exit();
  } else {
    SFX.order();
  }

  const isEnter = clickedBuilding && clickedBuilding.team === 'blue';
  const isAttack = (clickedBuilding && clickedBuilding.team !== 'blue') || !!clickedEnemy;

  waypointsVisual.push({
    x: clickedBuilding ? clickedBuilding.x : (clickedEnemy ? clickedEnemy.x : tx),
    y: clickedBuilding ? clickedBuilding.y : (clickedEnemy ? clickedEnemy.y : ty),
    mode: isEnter ? 'build' : (isAttack ? 'attack' : 'move'),
    alpha: 1.0
  });

  return true;
}

// ===========================================================================
// HANDLER MOUSE, SENTUHAN, ZOOM & GESER KAMERA
// ===========================================================================
function setupInputHandlers() {
  canvas.addEventListener('contextmenu', e => e.preventDefault());

  let isPanDragging = false;
  let panLastClient = { x: 0, y: 0 };
  let pinchStartDist = 0;
  let pinchStartZoom = 1;
  let pinchLastCenter = { x: 0, y: 0 };
  let chipDown = null;

  function isTouchingSelectedUnitOrSquad(pos) {
    const selectedUnits = units.filter(u => u.team === 'blue' && u.selected);
    if (selectedUnits.length === 0) return false;

    for (const u of selectedUnits) {
      if (unitHit(u, pos)) {
        return true;
      }
    }

    for (const b of buildings) {
      if (b.team === 'blue' && Math.hypot(b.x - pos.x, b.y - pos.y) <= b.radius + 16) {
        const hasSelectedInside = selectedUnits.some(u => u.insideBuildingId === b.id);
        if (hasSelectedInside) return true;
      }
    }

    return false;
  }

  function handlePointerDown(clientX, clientY, button = 0) {
    if (gameOver || inStartMenu || paused) return;

    // Klik tengah (middle click) untuk menggeser tampilan peta saat sedang di-zoom
    if (button === 1) {
      isPanDragging = true;
      panLastClient = { x: clientX, y: clientY };
      return;
    }

    // Mode bidik skill: ketuk/seret untuk memilih lokasi, klik kanan untuk batal
    if (skillAiming) {
      if (button === 2) { cancelSkillAim(); return; }
      if (button === 0) { skillAimStart(clientX, clientY); return; }
    }

    const pos = getCanvasCoords(clientX, clientY);

    if (button === 2) {
      hideBuildingPopup();
      issueCommand(pos.x, pos.y);
      return;
    }

    dragStart = pos;
    dragCurrent = pos;

    // Chip / lingkaran kelompok di atas Castle: seret = perintah, ketuk = rincian
    const hudHit = hitCastleHud(pos);
    if (hudHit) {
      chipDown = hudHit;
      units.forEach(u => { if (u.team === 'blue') u.selected = false; });
      if (hudHit.kind === 'chip') hudHit.squads.forEach(u => { u.selected = true; });
      else hudHit.u.selected = true;
      updateTopHUD();
      isCommandDragging = true;
      isBoxSelecting = false;
      return;
    }
    chipDown = null;

    const hitBadge = !isTouchingSelectedUnitOrSquad(pos) &&
      units.find(u => u.team === 'blue' && u.insideBuildingId === null && unitHit(u, pos));
    if (hitBadge) { // seret langsung dari lingkaran HP unit yang belum terpilih
      units.forEach(u => { if (u.team === 'blue') u.selected = false; });
      hitBadge.selected = true;
      updateTopHUD();
    }
    if (hitBadge || isTouchingSelectedUnitOrSquad(pos)) {
      isCommandDragging = true;
      isBoxSelecting = false;
    } else {
      isBoxSelecting = true;
      isCommandDragging = false;
    }
  }

  function handlePointerMove(clientX, clientY) {
    if (skillAimDragging) {
      skillAimMove(clientX, clientY);
      return;
    }
    if (isPanDragging) {
      const rect = canvas.getBoundingClientRect();
      const dxWorld = (clientX - panLastClient.x) / getViewScale();
      const dyWorld = (clientY - panLastClient.y) / getViewScale();
      panLastClient = { x: clientX, y: clientY };
      setCameraZoom(cameraZoom, cameraPanX - dxWorld, cameraPanY - dyWorld);
      return;
    }

    if (!isBoxSelecting && !isCommandDragging) return;
    dragCurrent = getCanvasCoords(clientX, clientY);

    const dragDist = Math.hypot(dragCurrent.x - dragStart.x, dragCurrent.y - dragStart.y);
    if (dragDist >= 14) {
      hideBuildingPopup();
    }
  }

  function handlePointerUp(shiftKey = false) {
    if (skillAimDragging) {
      skillAimRelease();
      return;
    }
    if (isPanDragging) {
      isPanDragging = false;
      return;
    }
    if (!isBoxSelecting && !isCommandDragging) return;

    const wasCommandDragging = isCommandDragging;
    const wasBoxSelecting = isBoxSelecting;
    isCommandDragging = false;
    isBoxSelecting = false;

    const dragDist = Math.hypot(dragCurrent.x - dragStart.x, dragCurrent.y - dragStart.y);
    const tappedHud = chipDown;
    chipDown = null;

    if (dragDist < 14 && tappedHud) {
      if (tappedHud.kind === 'chip') {
        const was = tappedHud.b.expandedType === tappedHud.type;
        buildings.forEach(x => { x.expandedType = null; });
        if (!was) tappedHud.b.expandedType = tappedHud.type;
      }
      SFX.order();
      return;
    }

    if (dragDist >= 14) {
      hideBuildingPopup();

      if (wasCommandDragging) {
        issueCommand(dragCurrent.x, dragCurrent.y);
      } else if (wasBoxSelecting) {
        const box = getBoxBounds(dragStart, dragCurrent);
        const boxedUnits = units.filter(u => u.team === 'blue' && isUnitInsideSelectionBox(u, box));

        if (!shiftKey) {
          units.forEach(u => {
            if (u.team === 'blue') u.selected = false;
          });
        }

        boxedUnits.forEach(u => {
          u.selected = true;
        });

        if (boxedUnits.length > 0) {
          SFX.order();
        }
        updateTopHUD();
      }
      return;
    }

    const clickedBuilding = buildings.find(
      b => Math.hypot(b.x - dragStart.x, b.y - dragStart.y) <= b.radius + 10
    );
    const clickedBlueUnit = units.find(
      u => u.team === 'blue' && u.insideBuildingId === null && unitHit(u, dragStart)
    );
    const clickedRedUnit = units.find(
      u => u.team === 'red' && u.insideBuildingId === null && (Math.hypot(u.x - dragStart.x, u.y - dragStart.y) <= u.radius + 14 || unitHit(u, dragStart))
    );

    if (clickedBuilding && clickedBuilding.team === 'blue') {
      openBuildingPopup(clickedBuilding.id);
      SFX.order();
    } else if (clickedBlueUnit) {
      hideBuildingPopup();
      if (!shiftKey) {
        units.forEach(u => {
          if (u.team === 'blue') u.selected = false;
        });
      }
      clickedBlueUnit.selected = true;
      updateTopHUD();
      SFX.order();
    } else if ((clickedBuilding && clickedBuilding.team !== 'blue') || clickedRedUnit) {
      hideBuildingPopup();
      const hasSel = units.some(u => u.team === 'blue' && u.selected);
      if (hasSel) {
        issueCommand(dragStart.x, dragStart.y);
      }
    } else {
      hideBuildingPopup();
      deselectAllUnits();
    }
  }

  // Zoom halus menggunakan roda mouse (berpusat pada posisi kursor)
  canvas.addEventListener('wheel', e => {
    if (inStartMenu) return;
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.1 : -0.1;
    const focusWorld = getCanvasCoords(e.clientX, e.clientY);
    setCameraZoom(cameraZoom + step, null, null, focusWorld);
  }, { passive: false });

  canvas.addEventListener('mousedown', e => {
    handlePointerDown(e.clientX, e.clientY, e.button);
  });
  window.addEventListener('mousemove', e => handlePointerMove(e.clientX, e.clientY));
  window.addEventListener('mouseup', e => {
    if (e.button === 1) isPanDragging = false;
    else if (e.button === 0) handlePointerUp(e.shiftKey);
  });

  // Dukungan 1 jari (pilih/perintah) & 2 jari (pinch zoom + geser kamera)
  canvas.addEventListener('touchstart', e => {
    if (inStartMenu) return;
    if (e.touches.length === 2) {
      e.preventDefault();
      isBoxSelecting = false;
      isCommandDragging = false;
      skillAimDragging = false;
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      pinchStartDist = Math.max(10, Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY));
      pinchStartZoom = cameraZoom;
      pinchLastCenter = {
        x: (t1.clientX + t2.clientX) * 0.5,
        y: (t1.clientY + t2.clientY) * 0.5
      };
      return;
    }
    if (e.touches.length === 1) {
      e.preventDefault();
      handlePointerDown(e.touches[0].clientX, e.touches[0].clientY, 0);
    }
  }, { passive: false });

  canvas.addEventListener('touchmove', e => {
    if (inStartMenu) return;
    if (e.touches.length === 2) {
      e.preventDefault();
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const curDist = Math.max(10, Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY));
      const center = {
        x: (t1.clientX + t2.clientX) * 0.5,
        y: (t1.clientY + t2.clientY) * 0.5
      };

      const ratio = curDist / Math.max(10, pinchStartDist);
      const nextZoom = pinchStartZoom * ratio;

      const rect = canvas.getBoundingClientRect();
      const dxWorld = (center.x - pinchLastCenter.x) / getViewScale();
      const dyWorld = (center.y - pinchLastCenter.y) / getViewScale();
      pinchLastCenter = center;

      setCameraZoom(nextZoom, cameraPanX - dxWorld, cameraPanY - dyWorld);
      return;
    }
    if (e.touches.length === 1) {
      e.preventDefault();
      handlePointerMove(e.touches[0].clientX, e.touches[0].clientY);
    }
  }, { passive: false });

  window.addEventListener('touchend', e => {
    if (e.touches.length === 0) {
      pinchStartDist = 0;
      handlePointerUp(false);
    }
  });

  window.addEventListener('keydown', e => {
    if (inStartMenu) return;
    if (e.key === 'Escape' && paused) { togglePause(false); return; }
    if (e.key === 'p' || e.key === 'P') { togglePause(); return; }
    if (paused) return;
    if (e.key === '1') recruitUnit('swordsman');
    else if (e.key === '2') recruitUnit('archer');
    else if (e.key === '3') recruitUnit('knight');
    else if (e.key === '4') recruitUnit('catapult');
    else if (e.key === 'q' || e.key === 'Q') onSkillButton('arrowRain');
    else if (e.key === 'w' || e.key === 'W') onSkillButton('heal');
    else if (e.key === 'e' || e.key === 'E') onSkillButton('warCry');
    else if (e.key === '=' || e.key === '+') adjustZoom(0.15);
    else if (e.key === '-' || e.key === '_') adjustZoom(-0.15);
    else if (e.key === '0') resetZoom();
    else if (e.key === 'Escape') {
      cancelSkillAim();
      hideBuildingPopup();
      deselectAllUnits();
    } else if (e.code === 'Space') {
      e.preventDefault();
      hideBuildingPopup();
      selectAllPlayerUnits();
    }
  });
}

// ===========================================================================
// POP-UP MENU CASTLE SEDERHANA
// ===========================================================================
function openBuildingPopup(buildingId) {
  popupBuildingId = buildingId;
  buildPopupDOM(buildingId);
}

function hideBuildingPopup() {
  popupBuildingId = null;
  const popupEl = document.getElementById('building-popup');
  if (popupEl) popupEl.classList.remove('open');
  const gc = document.getElementById('game-container');
  if (gc) gc.classList.remove('dock-open');
}

window.closePopupBtn = function () {
  hideBuildingPopup();
};

// Status tombol rekrut: ok / locked (level) / full (slot penuh) / poor (koin kurang)
function getRecruitBtnState(key, b) {
  const u = UNIT_TYPES[key];
  const reason = getRecruitBlockReason(key, b);
  if (reason === 'level') return { state: 'locked', disabled: false, costText: `🔒 Lv.${u.unlockLevel}` };
  if (reason === 'cap') return { state: 'full', disabled: false, costText: 'Penuh' };
  if (coins < u.cost) return { state: 'poor', disabled: true, costText: `${u.cost} 🪙` };
  return { state: 'ok', disabled: false, costText: `${u.cost} 🪙` };
}

function getHpClass(pct) {
  return pct > 60 ? 'hp-good' : pct > 30 ? 'hp-warn' : 'hp-bad';
}

function getUpgradeInfo(b) {
  const cost = b.level * 100;
  const unlocks = Object.values(UNIT_TYPES)
    .filter(u => u.unlockLevel === b.level + 1)
    .map(u => u.name);
  const hpBonus = Math.round(BUILDING_TYPES[b.type].maxHp * 0.35);
  const tc = BUILDING_TYPES[b.type];
  const parts = [];
  if (unlocks.length) parts.push(`Buka ${unlocks.join(' & ')}`);
  parts.push(`+${hpBonus} HP`);
  parts.push(`Menara ${tc.towerDamage[b.level]} DMG • ${tc.towerRange[b.level]}px`);
  return { cost, sub: parts.join(' · ') };
}

function buildPopupDOM(buildingId) {
  const popupEl = document.getElementById('building-popup');
  const b = buildings.find(item => item.id === buildingId);
  if (!b || b.team !== 'blue') {
    hideBuildingPopup();
    return;
  }

  const hpNow = Math.ceil(b.hp);
  const pct = Math.min(100, Math.round((b.hp / b.maxHp) * 100));
  const insideSquads = getUnitsInsideBuilding(b.id, 'blue');
  const buildRate = insideSquads.reduce((sum, sq) => sum + getSquadBuildRate(sq), 0);

  // Chip info di sisi kiri dock: level + bar HP + angka HP
  let html = `
    <div class="dock-chip" title="HP Castle">
      <span class="dock-title">🏰 Lv.${b.level}</span>
      <div class="dock-hpbar"><div class="dock-hpfill ${getHpClass(pct)}" id="pop-hp-fill" style="width:${pct}%"></div></div>
      <span class="dock-hptxt" id="pop-hp-sub">${hpNow}/${b.maxHp}</span>
    </div>
  `;

  if (b.isConstructing) {
    html += `
      <div class="dock-construct">
        <div class="dock-construct-row">
          <span>🚧 Sedang dibangun</span>
          <span><strong id="pop-builders-cnt">${insideSquads.length} Kelompok</strong> · <span id="pop-build-rate">+${buildRate}/dtk</span></span>
        </div>
        <div class="construct-bar-bg"><div class="construct-bar-fill" id="pop-construct-fill" style="width:${pct}%"></div></div>
      </div>
    `;
  } else {
    Object.keys(UNIT_TYPES).forEach(key => {
      const u = UNIT_TYPES[key];
      const st = getRecruitBtnState(key, b);
      html += `
        <div class="dock-col" id="pop-unit-${key}" data-state="${st.state}">
          <button class="dock-btn dock-unit" ${st.disabled ? 'disabled' : ''}
                  title="${u.name}: ${u.squadSize} ${u.memberLabel} • ${u.slots} slot" onclick="recruitUnit('${key}', 'blue', ${b.id})">
            <span class="dock-ico">${u.icon}</span>
            <span class="dock-txt"><span class="dock-name">${u.name}</span><span class="dock-price pu-cost">${st.costText}</span></span>
          </button>
        </div>
      `;
    });

    // Slot upgrade selalu ada (Lv.3 = MAX) agar ukuran tombol tidak berubah
    if (b.level < 3) {
      const up = getUpgradeInfo(b);
      const upPct = Math.min(100, (coins / up.cost) * 100);
      html += `
        <div class="dock-col dock-upgrade-col${coins >= up.cost ? ' ready' : ''}" id="pop-upgrade-col">
          <button class="dock-btn dock-upgrade${coins >= up.cost ? ' ready' : ''}" id="pop-upgrade-btn" data-cost="${up.cost}" ${coins < up.cost ? 'disabled' : ''}
                  title="Upgrade ke Lv.${b.level + 1}: ${up.sub}" onclick="upgradeBuilding(${b.id})">
            <span class="dock-up-fill" id="pop-up-fill" style="height:${upPct}%"></span>
            <span class="dock-ico">⬆</span>
            <span class="dock-txt"><span class="dock-name">Upgrade</span><span class="dock-price">${up.cost} 🪙</span></span>
          </button>
        </div>
      `;
    } else {
      html += `
        <div class="dock-col dock-max-col">
          <button class="dock-btn dock-upgrade dock-max" disabled title="Level maksimum">
            <span class="dock-ico">⭐</span>
            <span class="dock-txt"><span class="dock-name">Upgrade</span><span class="dock-price">MAX</span></span>
          </button>
        </div>
      `;
    }
  }

  // Slot keluarkan pasukan selalu ada (redup saat kosong) agar ukuran tombol tidak berubah
  const nIn = insideSquads.length;
  html += `
    <div class="dock-col dock-eject-col${nIn === 0 ? ' empty' : ''}" id="pop-eject-col">
      <button class="dock-btn dock-eject${nIn === 0 ? ' empty' : ''}" id="pop-eject-btn" ${nIn === 0 ? 'disabled' : ''}
              title="Keluarkan semua pasukan dari Castle" onclick="ejectAllFromBuilding(${b.id})">
        <span class="dock-ico">⤴</span>
        <span class="dock-txt"><span class="dock-name">Keluar</span><span class="dock-price" id="pop-eject-cnt">${nIn} Klp</span></span>
      </button>
    </div>
  `;

  popupEl.innerHTML = html;
  popupEl.classList.add('open');
  const gc = document.getElementById('game-container');
  if (gc) gc.classList.add('dock-open');
}

// Dock menempel di bawah layar, jadi tidak perlu posisi dinamis (fungsi dipertahankan agar pemanggil lama tetap aman)
function positionBuildingPopup() {}

function syncPopupState() {
  if (popupBuildingId === null) return;
  const b = buildings.find(item => item.id === popupBuildingId);
  if (!b || b.team !== 'blue') {
    hideBuildingPopup();
    return;
  }

  const hpNow = Math.ceil(b.hp);
  const pct = Math.min(100, Math.round((b.hp / b.maxHp) * 100));
  const insideSquads = getUnitsInsideBuilding(b.id, 'blue');
  const buildRate = insideSquads.reduce((sum, sq) => sum + getSquadBuildRate(sq), 0);

  const hpSub = document.getElementById('pop-hp-sub');
  if (hpSub) hpSub.textContent = `${hpNow}/${b.maxHp}`;
  const hpFill = document.getElementById('pop-hp-fill');
  if (hpFill) {
    hpFill.style.width = `${pct}%`;
    hpFill.className = `dock-hpfill ${getHpClass(pct)}`;
  }

  const cFill = document.getElementById('pop-construct-fill');
  if (cFill) cFill.style.width = `${pct}%`;
  const bCnt = document.getElementById('pop-builders-cnt');
  if (bCnt) bCnt.textContent = `${insideSquads.length} Kelompok`;
  const bRate = document.getElementById('pop-build-rate');
  if (bRate) bRate.textContent = `+${buildRate}/dtk`;

  Object.keys(UNIT_TYPES).forEach(key => {
    const col = document.getElementById(`pop-unit-${key}`);
    if (col) {
      const st = getRecruitBtnState(key, b);
      const btn = col.querySelector('.dock-btn');
      if (btn) btn.disabled = st.disabled;
      if (col.getAttribute('data-state') !== st.state) col.setAttribute('data-state', st.state);
      const costEl = col.querySelector('.pu-cost');
      if (costEl && costEl.textContent !== st.costText) costEl.textContent = st.costText;
    }
  });

  const ejBtn = document.getElementById('pop-eject-btn');
  if (ejBtn) {
    const n = insideSquads.length;
    ejBtn.disabled = n === 0;
    ejBtn.classList.toggle('empty', n === 0);
    const ejCol = document.getElementById('pop-eject-col');
    if (ejCol) ejCol.classList.toggle('empty', n === 0);
    const ejCnt = document.getElementById('pop-eject-cnt');
    const txt = `${n} Klp`;
    if (ejCnt && ejCnt.textContent !== txt) ejCnt.textContent = txt;
  }

  const upBtn = document.getElementById('pop-upgrade-btn');
  if (upBtn) {
    const cost = parseInt(upBtn.getAttribute('data-cost') || '9999', 10);
    const ready = coins >= cost;
    upBtn.disabled = !ready;
    upBtn.classList.toggle('ready', ready);
    const upCol = document.getElementById('pop-upgrade-col');
    if (upCol) upCol.classList.toggle('ready', ready);
    const upFill = document.getElementById('pop-up-fill');
    if (upFill) upFill.style.height = `${Math.min(100, (coins / cost) * 100)}%`;
  }
}

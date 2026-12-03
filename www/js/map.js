// ===========================================================================
// GENERATOR JALAN ACAK BERKELOK, JEMBATAN OTOMATIS, PATHFINDING & RENDER PETA
// ===========================================================================
function sampleQuadraticBezier(p0, p1, p2, segments = 22) {
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const mt = 1 - t;
    const x = mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x;
    const y = mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y;
    pts.push({ x, y });
  }
  return pts;
}

// Sungai vertikal: posisi X sungai pada ketinggian y (kurva kubik dengan titik kontrol di 1/3 dan 2/3 tinggi dunia)
function getRiverXAtY(y, baseRiverX, amp = 56) {
  const t = Math.max(0, Math.min(1, y / WORLD_H));
  const mt = 1 - t;
  return (
    mt * mt * mt * baseRiverX +
    3 * mt * mt * t * (baseRiverX - amp) +
    3 * mt * t * t * (baseRiverX + amp) +
    t * t * t * baseRiverX
  );
}

// ---------------------------------------------------------------------------
// JARINGAN JALAN REALISTIK: lengkung halus, tidak paralel/ganda, tidak saling silang,
// satu jembatan per titik penyeberangan sungai.
// ---------------------------------------------------------------------------
function clampN(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

// Satu lengkung kubik lembut dari Castle A ke B (belokan hanya 3-11% panjang jalan)
function makeRoadPoints(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.max(1, Math.hypot(dx, dy));
  const nx = -dy / len, ny = dx / len;
  const sgn = Math.random() < 0.5 ? -1 : 1;
  const bend1 = sgn * len * (0.04 + Math.random() * 0.07);
  const bend2 = (Math.random() < 0.35 ? -sgn : sgn) * len * (0.03 + Math.random() * 0.06);
  const c1 = {
    x: clampN(a.x + dx * 0.33 + nx * bend1, 70, WORLD_W - 70),
    y: clampN(a.y + dy * 0.33 + ny * bend1, 70, WORLD_H - 70)
  };
  const c2 = {
    x: clampN(a.x + dx * 0.67 + nx * bend2, 70, WORLD_W - 70),
    y: clampN(a.y + dy * 0.67 + ny * bend2, 70, WORLD_H - 70)
  };
  const pts = [];
  const N = 48;
  const wobAmp = Math.min(7, len * 0.02);
  const wobFreq = 2 + Math.floor(Math.random() * 2);
  const wobPhase = Math.random() * Math.PI * 2;
  for (let i = 0; i <= N; i++) {
    const t = i / N, mt = 1 - t;
    const wob = Math.sin(t * Math.PI * wobFreq + wobPhase) * wobAmp * Math.sin(t * Math.PI);
    pts.push({
      x: mt * mt * mt * a.x + 3 * mt * mt * t * c1.x + 3 * mt * t * t * c2.x + t * t * t * b.x + nx * wob,
      y: mt * mt * mt * a.y + 3 * mt * mt * t * c1.y + 3 * mt * t * t * c2.y + t * t * t * b.y + ny * wob
    });
  }
  return pts;
}

// Titik di tepi Castle yang menghadap Castle tujuan (jalan berhenti di sini, tidak menembus bangunan)
function castleEdgePoint(from, to) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const len = Math.max(1, Math.hypot(dx, dy));
  const r = (from.radius || 64) * 0.95;
  return { x: from.x + (dx / len) * r, y: from.y + (dy / len) * r };
}

function segIntersectPt(p1, p2, p3, p4) {
  const d = (p2.x - p1.x) * (p4.y - p3.y) - (p2.y - p1.y) * (p4.x - p3.x);
  if (Math.abs(d) < 1e-9) return null;
  const t = ((p3.x - p1.x) * (p4.y - p3.y) - (p3.y - p1.y) * (p4.x - p3.x)) / d;
  const u = ((p3.x - p1.x) * (p2.y - p1.y) - (p3.y - p1.y) * (p2.x - p1.x)) / d;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { x: p1.x + t * (p2.x - p1.x), y: p1.y + t * (p2.y - p1.y) };
}

function minDistToPolyline(px, py, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = distPointToSegment(px, py, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);
    if (d < best) best = d;
  }
  return best;
}

// Jalan baru dianggap "ganda" bila berjalan berdampingan dengan jalan lain, atau bersilangan di luar Castle
function roadConflicts(points, a, b, roads) {
  let near = 0, total = 0;
  for (const p of points) {
    if (Math.hypot(p.x - a.x, p.y - a.y) < 150 || Math.hypot(p.x - b.x, p.y - b.y) < 150) continue;
    total++;
    for (const r of roads) {
      if (minDistToPolyline(p.x, p.y, r.points) < 90) { near++; break; }
    }
  }
  if (total > 0 && near / total > 0.15) return true;

  for (const r of roads) {
    for (let i = 0; i < points.length - 1; i++) {
      for (let j = 0; j < r.points.length - 1; j++) {
        const hit = segIntersectPt(points[i], points[i + 1], r.points[j], r.points[j + 1]);
        if (!hit) continue;
        const nearCastle = [a, b, r.a, r.b].some(n => Math.hypot(n.x - hit.x, n.y - hit.y) < 120);
        if (!nearCastle) return true;
      }
    }
  }
  return false;
}

function angleAtNodeTooClose(a, b, roads) {
  const MIN = 40 * Math.PI / 180;
  const check = (node, other) => {
    const base = Math.atan2(other.y - node.y, other.x - node.x);
    for (const r of roads) {
      let o = null;
      if (r.a.id === node.id) o = r.b; else if (r.b.id === node.id) o = r.a;
      if (!o || o.id === other.id) continue;
      let diff = Math.abs(Math.atan2(o.y - node.y, o.x - node.x) - base);
      if (diff > Math.PI) diff = Math.PI * 2 - diff;
      if (diff < MIN) return true;
    }
    return false;
  };
  return check(a, b) || check(b, a);
}

function buildRandomizedRoads(lvl, nodeList) {
  const candidates = lvl.coreEdges.map(e => [...e]);

  if (lvl.optionalEdges && lvl.optionalEdges.length > 0) {
    const pool = [...lvl.optionalEdges];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const pick = lvl.optionalPick || [1, 2];
    const extraCount = pick[0] + Math.floor(Math.random() * (pick[1] - pick[0] + 1));
    for (let k = 0; k < Math.min(extraCount, pool.length); k++) candidates.push([...pool[k]]);
  }

  const result = [];
  const riverBridges = [];
  const baseRiverX = lvl.riverX || 990;
  const riverAmp = lvl.riverAmp !== undefined ? lvl.riverAmp : 56;

  // Union-find: jalan yang ditolak hanya bila kedua Castle sudah tersambung lewat jalan lain
  const parent = new Map(nodeList.map(n => [n.id, n.id]));
  const find = x => (parent.get(x) === x ? x : (parent.set(x, find(parent.get(x))), parent.get(x)));

  for (const [idA, idB] of candidates) {
    const a = nodeList.find(n => n.id === idA);
    const b = nodeList.find(n => n.id === idB);
    if (!a || !b) continue;

    const connected = find(idA) === find(idB);
    const ea = castleEdgePoint(a, b), eb = castleEdgePoint(b, a);
    let points = makeRoadPoints(ea, eb);

    if (connected) {
      if (angleAtNodeTooClose(a, b, result)) continue;
      if (roadConflicts(points, a, b, result)) {
        // coba sekali lagi dengan lengkung berbeda sebelum dibuang
        points = makeRoadPoints(ea, eb);
        if (roadConflicts(points, a, b, result)) continue;
      }
    }

    parent.set(find(idA), find(idB));
    result.push({ idA, idB, a, b, points });
  }

  // Jembatan: satu per titik penyeberangan sungai (yang berdekatan digabung)
  for (const r of result) {
    const pts = r.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const p1 = pts[i], p2 = pts[i + 1];
      const d1 = p1.x - getRiverXAtY(p1.y, baseRiverX, riverAmp);
      const d2 = p2.x - getRiverXAtY(p2.y, baseRiverX, riverAmp);
      if ((d1 <= 0 && d2 >= 0) || (d1 >= 0 && d2 <= 0)) {
        const ratio = Math.abs(d1) / Math.max(0.001, Math.abs(d1) + Math.abs(d2));
        const by = p1.y + (p2.y - p1.y) * ratio;
        const bx = getRiverXAtY(by, baseRiverX, riverAmp);
        if (riverBridges.some(br => Math.hypot(br.x - bx, br.y - by) < 125)) continue;
        riverBridges.push({ x: bx, y: by, angle: Math.atan2(p2.y - p1.y, p2.x - p1.x) });
      }
    }
  }

  return { roads: result, bridges: riverBridges };
}

function findNearestNode(x, y) {
  let best = null;
  let bestDist = Infinity;
  for (const b of buildings) {
    const d = Math.hypot(b.x - x, b.y - y);
    if (d < bestDist) {
      bestDist = d;
      best = b;
    }
  }
  return best;
}

function findRoadPath(startX, startY, endX, endY, laneOffset = 0) {
  const directDist = Math.hypot(endX - startX, endY - startY);
  if (directDist < 260) {
    return [{ x: endX, y: endY }];
  }

  const startNode = findNearestNode(startX, startY);
  const endNode = findNearestNode(endX, endY);
  if (!startNode || !endNode || startNode.id === endNode.id) {
    return [{ x: endX, y: endY }];
  }

  const queue = [[startNode.id]];
  const visited = new Set([startNode.id]);
  let nodePath = null;

  while (queue.length > 0) {
    const path = queue.shift();
    const curr = path[path.length - 1];
    if (curr === endNode.id) {
      nodePath = path;
      break;
    }
    for (const r of curvedRoads) {
      const next = r.idA === curr ? r.idB : (r.idB === curr ? r.idA : null);
      if (next !== null && !visited.has(next)) {
        visited.add(next);
        queue.push([...path, next]);
      }
    }
  }

  if (!nodePath || nodePath.length <= 1) {
    return [{ x: endX, y: endY }];
  }

  const curvedWaypoints = [];
  for (let i = 0; i < nodePath.length - 1; i++) {
    const uId = nodePath[i];
    const vId = nodePath[i + 1];
    const road = curvedRoads.find(
      r => (r.idA === uId && r.idB === vId) || (r.idA === vId && r.idB === uId)
    );
    if (road) {
      const pts = road.idA === uId ? road.points : [...road.points].reverse();
      for (let k = 4; k < pts.length; k += 4) {
        const currPt = pts[k];
        const prevPt = pts[Math.max(0, k - 2)];
        const segDx = currPt.x - prevPt.x;
        const segDy = currPt.y - prevPt.y;
        const segLen = Math.max(1, Math.hypot(segDx, segDy));
        const perpX = -segDy / segLen;
        const perpY = segDx / segLen;

        curvedWaypoints.push({
          x: Math.max(48, Math.min(WORLD_W - 48, currPt.x + perpX * laneOffset)),
          y: Math.max(48, Math.min(WORLD_H - 48, currPt.y + perpY * laneOffset))
        });
      }
    }
  }

  curvedWaypoints.push({ x: endX, y: endY });
  return curvedWaypoints;
}

function strokeRoadCurve(ctx, r) {
  const pts = r.points;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.stroke();
}

function drawMap(ctx) {
  const lvl = currentLevel;

  const grad = ctx.createLinearGradient(0, 0, WORLD_W, 0);
  grad.addColorStop(0, '#1e3f28');
  grad.addColorStop(0.5, '#2b5936');
  grad.addColorStop(1, '#1c3b24');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.02)';
  for (let x = 0; x < WORLD_W; x += 68) {
    for (let y = 0; y < WORLD_H; y += 68) {
      if ((x + y) % 136 === 0) ctx.fillRect(x, y, 68, 68);
    }
  }

  const rx = lvl.riverX || 990;
  const ramp = lvl.riverAmp !== undefined ? lvl.riverAmp : 56;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(rx, 0);
  ctx.bezierCurveTo(rx - ramp, WORLD_H / 3, rx + ramp, (WORLD_H * 2) / 3, rx, WORLD_H);
  ctx.lineWidth = 64;
  ctx.strokeStyle = '#1e3a5f';
  ctx.stroke();

  ctx.lineWidth = 48;
  ctx.strokeStyle = '#2563eb';
  ctx.stroke();

  ctx.setLineDash([28, 36]);
  ctx.lineDashOffset = -animTime * 28;
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = 'rgba(186, 230, 253, 0.45)';
  ctx.stroke();
  ctx.restore();

  // Jalan: digambar per lapisan untuk SEMUA jalan sekaligus agar persimpangan menyatu mulus
  // (tanpa garis tepi tebal; hanya bayangan tepi yang lembut). Palet mengikuti gaya jalan peta.
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const styleKey = (lvl && lvl.roadStyle) || 'dirt';
  const rs = ROAD_STYLES[styleKey] || ROAD_STYLES.dirt;
  const W = rs.width;
  const strokeAll = (w, col, dash, dashOffset, cap) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.lineCap = cap || 'round';
    ctx.setLineDash(dash || []);
    ctx.lineDashOffset = dashOffset || 0;
    for (const r of curvedRoads) strokeRoadCurve(ctx, r);
  };
  if (styleKey === 'stone') {
    strokeAll(W + 16, 'rgba(26, 30, 40, 0.16)');
    strokeAll(W + 7, 'rgba(48, 54, 66, 0.34)');
    strokeAll(W, '#7a7f89');
    strokeAll(W * 0.80, '#9097a2', [4, 12]);          // batu paving
    strokeAll(W * 0.52, '#848a95', [4, 12], 8);
    strokeAll(W * 0.20, 'rgba(190, 196, 206, 0.22)', [3, 14], 4);
  } else if (styleKey === 'grass') {
    strokeAll(W + 16, 'rgba(14, 44, 22, 0.16)');
    strokeAll(W + 6, 'rgba(30, 78, 38, 0.28)');
    strokeAll(W, '#4d8a46');
    strokeAll(W * 0.64, '#63a156');
    strokeAll(W * 0.22, 'rgba(165, 155, 98, 0.50)');   // jejak tanah di tengah
    strokeAll(W * 0.92, 'rgba(140, 205, 110, 0.30)', [2, 22], 6);   // rumpun rumput
  } else {
    strokeAll(W + 16, 'rgba(70, 52, 30, 0.14)');
    strokeAll(W + 8, 'rgba(96, 74, 46, 0.26)');
    strokeAll(W, '#9c7f58');
    strokeAll(W * 0.66, '#aa8e66');
    strokeAll(W * 0.30, 'rgba(206, 184, 148, 0.34)');
    strokeAll(W * 0.86, 'rgba(120, 92, 60, 0.22)', [2, 26], 10);   // kerikil kecil
  }
  ctx.setLineDash([]);
  ctx.lineCap = 'round';

  // Jembatan: lebar mengikuti jalan; kayu atau batu sesuai gaya
  const bh = W / 2 + 3;
  for (const br of mapBridges) {
    ctx.save();
    ctx.translate(br.x, br.y);
    ctx.rotate(br.angle - Math.PI / 2);
    ctx.fillStyle = 'rgba(8, 20, 40, 0.28)';
    ctx.fillRect(-bh - 2, -40, bh * 2 + 4, 84);
    if (rs.bridge === 'stone') {
      ctx.fillStyle = '#7d828c';
      ctx.fillRect(-bh, -46, bh * 2, 92);
      ctx.strokeStyle = 'rgba(30, 34, 44, 0.45)';
      ctx.lineWidth = 1.2;
      for (let py = -40; py <= 40; py += 12) {
        ctx.beginPath(); ctx.moveTo(-bh, py); ctx.lineTo(bh, py); ctx.stroke();
      }
      ctx.fillStyle = '#5d626c';
      ctx.fillRect(-bh - 2, -46, 5, 92);
      ctx.fillRect(bh - 3, -46, 5, 92);
    } else {
      ctx.fillStyle = '#8a6238';
      ctx.fillRect(-bh, -46, bh * 2, 92);
      ctx.strokeStyle = 'rgba(40, 24, 10, 0.55)';
      ctx.lineWidth = 1.2;
      for (let py = -40; py <= 40; py += 9) {
        ctx.beginPath(); ctx.moveTo(-bh, py); ctx.lineTo(bh, py); ctx.stroke();
      }
      ctx.fillStyle = '#5c4021';
      ctx.fillRect(-bh - 2, -46, 4, 92);
      ctx.fillRect(bh - 2, -46, 4, 92);
    }
    ctx.restore();
  }

  for (const d of decor) {
    if (d.type === 'hill') {
      ctx.fillStyle = '#1e462a';
      ctx.beginPath();
      ctx.ellipse(d.x, d.y, 72, 38, 0, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = '#265835';
      ctx.beginPath();
      ctx.ellipse(d.x - 12, d.y - 4, 48, 24, 0, Math.PI, 0);
      ctx.fill();
    } else if (d.type === 'tree') {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.beginPath();
      ctx.ellipse(d.x + 6, d.y + 18, 22, 11, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#4a3219';
      ctx.fillRect(d.x - 4.5, d.y, 9, 18);

      ctx.fillStyle = '#15803d';
      ctx.beginPath();
      ctx.arc(d.x, d.y - 8, 22, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.arc(d.x - 6, d.y - 12, 13, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#64748b';
      ctx.beginPath();
      ctx.ellipse(d.x, d.y, 20, 13, 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.ellipse(d.x - 4, d.y - 3, 11, 7, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}


// ===========================================================================
// GENERATOR PETA ACAK: posisi Castle, sungai, jalan & dekorasi berbeda tiap main
// ===========================================================================
function rand(a, b) { return a + Math.random() * (b - a); }

function distPointToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function generateRandomLevel(modeId = selectedMapMode) {
  let mode = MAP_MODES.find(m => m.id === modeId) || MAP_MODES[0];
  let styleKey = mode.style;
  if (mode.id === 'acak') {
    // Acak total: kerapatan jalur & jumlah Castle diundi dari mode lain, gaya jalan diundi terpisah
    const base = MAP_MODES.filter(m => m.id !== 'acak');
    mode = base[Math.floor(Math.random() * base.length)];
    const styles = Object.keys(ROAD_STYLES);
    styleKey = styles[Math.floor(Math.random() * styles.length)];
  }
  const riverX = Math.round(WORLD_W / 2 + rand(-90, 90));
  const riverAmp = (Math.random() < 0.5 ? -1 : 1) * rand(30, 90);
  const riverClear = 170;

  // Zona penempatan: [team, xMin, xMax, yMin, yMax]
  const W = WORLD_W;
  const zones = [
    ['blue', 140, 340, 250, 910],
    ['blue', 400, 620, 170, 980],
    ['red', W - 340, W - 140, 250, 910],
    ['red', W - 620, W - 400, 170, 980]
  ];
  const neutralCount = mode.neutral[0] + Math.floor(Math.random() * (mode.neutral[1] - mode.neutral[0] + 1));
  for (let i = 0; i < neutralCount; i++) zones.push(['neutral', 640, W - 640, 180, 970]);

  const pts = [];
  for (const [team, x0, x1, y0, y1] of zones) {
    let placed = null;
    for (let minD = 340; minD >= 200 && !placed; minD -= 20) {
      for (let tries = 0; tries < 80 && !placed; tries++) {
        const x = rand(x0, x1), y = rand(y0, y1);
        if (Math.abs(x - riverX) < riverClear) continue;
        if (pts.every(p => Math.hypot(p.x - x, p.y - y) >= minD)) placed = { x, y };
      }
    }
    if (!placed) {
      // Cadangan: ambil titik terjauh dari Castle lain (tetap jauh dari sungai)
      let bestScore = -1;
      for (let tries = 0; tries < 400; tries++) {
        let x = rand(x0, x1);
        const y = rand(y0, y1);
        if (Math.abs(x - riverX) < riverClear) x = x < riverX ? riverX - riverClear : riverX + riverClear;
        const score = pts.length ? Math.min(...pts.map(p => Math.hypot(p.x - x, p.y - y))) : 1e9;
        if (score > bestScore) { bestScore = score; placed = { x, y }; }
      }
    }
    pts.push({ team, x: Math.round(placed.x), y: Math.round(placed.y) });
  }

  // Urutkan agar id mengikuti posisi (barat -> timur): Castle biru dulu, merah terakhir
  pts.sort((a, b) => a.x - b.x);
  const nodes = pts.map((p, i) => ({ id: i, type: 'castle', team: p.team, x: p.x, y: p.y }));

  // Semua pasangan kandidat jalan, jangan lewat dekat Castle lain
  const all = [];
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j];
      const len = Math.hypot(a.x - b.x, a.y - b.y);
      const clean = nodes.every(n => n.id === a.id || n.id === b.id ||
        distPointToSegment(n.x, n.y, a.x, a.y, b.x, b.y) > 120);
      all.push({ i, j, len, clean });
    }
  }
  all.sort((p, q) => p.len - q.len);

  // Kruskal: jalan bersih dulu, lalu apa saja yang dibutuhkan agar semua Castle tersambung
  const parent = nodes.map((_, i) => i);
  const find = x => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const core = [];
  const used = new Set();
  for (const pass of [true, false]) {
    for (const e of all) {
      if (pass && !e.clean) continue;
      const ra = find(e.i), rb = find(e.j);
      if (ra !== rb) { parent[ra] = rb; core.push([e.i, e.j]); used.add(e.i + '-' + e.j); }
    }
  }

  // Jalan tambahan (loop) yang pendek jadi inti, sisanya opsional (dipilih acak saat main)
  const optional = [];
  for (const e of all) {
    const key = e.i + '-' + e.j;
    if (used.has(key) || !e.clean) continue;
    if (e.len < mode.coreMaxLen && Math.random() < mode.extraProb) core.push([e.i, e.j]);
    else if (e.len < mode.optMaxLen) optional.push([e.i, e.j]);
  }

  // Dekorasi acak, jauh dari Castle, sungai & jalan lurus antar-Castle
  const decor = [];
  const coreSegs = core.map(([i, j]) => [nodes[i], nodes[j]]);
  function freeSpot(minCastle, minRoad, minRiver) {
    for (let t = 0; t < 40; t++) {
      const x = rand(70, WORLD_W - 70), y = rand(90, WORLD_H - 90);
      if (nodes.some(n => Math.hypot(n.x - x, n.y - y) < minCastle)) continue;
      if (Math.abs(x - riverX) < minRiver) continue;
      if (coreSegs.some(([a, b]) => distPointToSegment(x, y, a.x, a.y, b.x, b.y) < minRoad)) continue;
      if (decor.some(d => Math.hypot(d.x - x, d.y - y) < 70)) continue;
      return { x: Math.round(x), y: Math.round(y) };
    }
    return null;
  }
  const plan = [['hill', 6, 170, 125, 120], ['tree', 20, 140, 105, 110], ['rock', 9, 130, 95, 100]];
  for (const [type, n, mc, mr, mv] of plan) {
    for (let k = 0; k < n; k++) {
      const s = freeSpot(mc, mr, mv);
      if (s) decor.push({ type, x: s.x, y: s.y });
    }
  }

  const names = ['Lembah Kerajaan', 'Dataran Senja', 'Perbatasan Utara', 'Hutan Perang', 'Sungai Perak', 'Bukit Karang'];
  return {
    name: names[Math.floor(Math.random() * names.length)],
    riverX,
    riverAmp,
    modeId: mode.id,
    roadStyle: styleKey,
    optionalPick: mode.optPick,
    nodes,
    coreEdges: core,
    optionalEdges: optional,
    decor
  };
}

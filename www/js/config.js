// ===========================================================================
// KONFIGURASI DUNIA LUAS, CASTLE & SISTEM PASUKAN BERKELOMPOK (SQUAD)
// ===========================================================================
// Dunia LANDSCAPE: Castle biru di sisi kiri, Castle merah di sisi kanan, sungai membentang vertikal di tengah.
// Tinggi dunia tetap; lebarnya mengikuti rasio layar saat peta dibuat, sehingga seluruh peta pas di layar
// (tanpa bagian yang terpotong) di HP layar lebar maupun di monitor 16:9.
const WORLD_BASE_H = 1140;
const WORLD_MIN_W = 1800;
const WORLD_MAX_W = 2600;
let WORLD_W = 1980;
let WORLD_H = WORLD_BASE_H;
function fitWorldToScreen(aspect) {
  const a = (isFinite(aspect) && aspect > 0) ? aspect : 1.74;
  WORLD_H = WORLD_BASE_H;
  WORLD_W = Math.round(Math.max(WORLD_MIN_W, Math.min(WORLD_MAX_W, WORLD_BASE_H * a)) / 10) * 10;
}

// Zoom relatif terhadap tampilan "pas layar" (100% = peta memenuhi layar, tidak bisa zoom-out lebih jauh)
const MIN_ZOOM = 1.0;
const MAX_ZOOM = 3.0;

// Semua bangunan menggunakan tipe dan nama "Castle"
const BUILDING_TYPES = {
  castle: {
    name: 'Castle',
    maxHp: 950,
    radius: 64,
    income: 2,     // koin/dtk per Castle yang sudah jadi (tetap di semua level)
    canSpawn: true,
    range: 240,    // = jangkauan Lv.1 (lihat towerRange)
    damage: 18,    // = damage Lv.1 (lihat towerDamage)
    fireRate: 1.2,
    // Pemanah Castle makin jauh & kuat tiap upgrade (indeks 0 = Lv.1, 1 = Lv.2, 2 = Lv.3)
    towerRange: [240, 265, 290],
    towerDamage: [18, 25, 33]
  }
};

// Sistem Pasukan Berkelompok:
// - 1x rekrut = 1 entitas kelompok dengan jumlah anggota sesuai jenis unit
// - Jumlah anggota hidup & total damage proporsional dengan sisa HP kelompok
// Limit pasukan: tiap Castle yang dimiliki memberi 2 slot. Tiap jenis unit memakai slot berbeda.
const SLOTS_PER_BUILDING = 2;

const UNIT_TYPES = {
  swordsman: {
    name: 'Prajurit',
    memberLabel: 'Orang',
    icon: '🗡️',
    squadSize: 8,
    slots: 1,
    cost: 40,
    maxHp: 240,        // 30 HP x 8 orang
    speed: 52,
    damage: 29,        // ~3,6 DMG x 8 orang saat lengkap
    buildingMult: 1.0,
    range: 42,
    cooldown: 0.9,
    radius: 31,
    colorAccent: '#e2e8f0'
  },
  archer: {
    name: 'Pemanah',
    memberLabel: 'Orang',
    icon: '🏹',
    squadSize: 8,
    slots: 1,
    cost: 60,
    maxHp: 160,        // 20 HP x 8 orang
    speed: 48,
    damage: 25,        // ~3,1 DMG x 8 orang saat lengkap
    buildingMult: 0.85,
    range: 205,
    cooldown: 1.15,
    radius: 31,
    colorAccent: '#86efac'
  },
  knight: {
    name: 'Ksatria',
    memberLabel: 'Orang',
    icon: '🐎',
    squadSize: 4,
    slots: 2,
    unlockLevel: 2,    // baru bisa direkrut di Castle Lv.2+
    cost: 95,
    maxHp: 360,        // 90 HP x 4 orang
    speed: 70,
    chargeMult: 1.4,   // mode serbu: kecepatan x1.4 saat mengejar target (sikap Agresif)
    damage: 40,        // 10 DMG x 4 orang saat lengkap
    buildingMult: 1.15,
    range: 44,
    cooldown: 0.95,
    radius: 29,
    colorAccent: '#fde047'
  },
  catapult: {
    name: 'Ketapel',
    memberLabel: 'Unit',
    icon: '☄️',
    squadSize: 1,
    slots: 2,
    unlockLevel: 2,    // baru bisa direkrut di Castle Lv.2+
    cost: 120,
    maxHp: 190,        // 190 HP x 1 ketapel
    speed: 28,
    damage: 25,
    buildingMult: 3.2, // ~80 DMG ke Castle
    range: 300,
    cooldown: 1.95,
    radius: 26,
    colorAccent: '#fdba74'
  }
};

// Laju bangun maksimal per kelompok penuh di dalam Castle (+25 HP/dtk)
const BUILD_HP_PER_SQUAD_SEC = 25;
// Laju regenerasi HP kelompok di dalam Castle yang sudah jadi (+34 HP/dtk)
const HEAL_HP_PER_SEC = 34;
// Jeda keluar otomatis saat Castle diserang (detik) agar keluar bertahap 30%-50%
const SORTIE_COOLDOWN_SEC = 3.0;

// ===========================================================================
// TINGKAT KESULITAN (dipilih di menu utama)
// - startCoins / enemyStartCoins : koin awal pemain / musuh
// - enemyIncomeMult  : pengali pendapatan musuh (hanya Easy yang dikurangi, tidak ada bonus curang)
// - aiInterval       : jeda antar keputusan AI (detik, diacak +-15%)
// - aiStartDelay     : jeda sebelum AI mulai bergerak
// - vision           : jarak pandang AI (px) dari Castle & pasukannya; musuh di luar itu tidak "terlihat"
// - mistake          : peluang AI lengah / salah langkah tiap keputusan
// - retreatHp        : kelompok musuh mundur ke Castle jika HP di bawah rasio ini (0 = tidak pernah)
// - healHp           : kelompok menganggur pulang pulih jika HP di bawah rasio ini
// - attackGroup      : jumlah kelompok menganggur minimal sebelum menyerbu bersama
// - minPowerRatio    : menyerbu hanya jika kekuatan >= rasio x taksiran pertahanan target (0 = nekat)
// - smartTarget      : 0..1, seberapa pintar memilih target (lemah / baru direbut / terluka)
// - adapt            : menyesuaikan jenis unit dengan pasukan biru yang terlihat
// - upgradeFill      : AI upgrade Lv.2 / Lv.3 saat slot pasukan terisi sekian
// - expandSquads     : jumlah kelompok yang dikirim merebut Castle netral
// - aiSkills         : skill yang dipakai AI (Easy tidak memakai skill)
// ===========================================================================
const DIFFICULTIES = {
  easy: {
    name: 'Easy',
    icon: '🌱',
    desc: 'Musuh lambat berpikir, sering lengah, tidak pernah mundur, dan pendapatannya 20% lebih kecil.',
    startCoins: 80, enemyStartCoins: 30, enemyIncomeMult: 0.8,
    aiInterval: 5.5, aiStartDelay: 8,
    vision: 520, mistake: 0.35,
    retreatHp: 0, healHp: 0.4,
    attackGroup: 4, minPowerRatio: 0, smartTarget: 0, adapt: false,
    upgradeFill: [0.9, 0.95], expandSquads: 1,
    aiSkills: []
  },
  medium: {
    name: 'Medium',
    icon: '⚔️',
    desc: 'Musuh seimbang: memilih target dengan cukup pintar, bela Castle, dan mundur saat terluka parah.',
    startCoins: 50, enemyStartCoins: 50, enemyIncomeMult: 1,
    aiInterval: 3.4, aiStartDelay: 3,
    vision: 700, mistake: 0.12,
    retreatHp: 0.35, healHp: 0.6,
    attackGroup: 3, minPowerRatio: 0.7, smartTarget: 0.5, adapt: false,
    upgradeFill: [0.5, 0.75], expandSquads: 2,
    aiSkills: ['arrowRain', 'heal']
  },
  hard: {
    name: 'Hard',
    icon: '🔥',
    desc: 'Musuh cepat & jarang salah: hanya menyerbu jika unggul, mengincar Castle yang lemah, mundur lebih awal, dan menyesuaikan jenis pasukan.',
    startCoins: 50, enemyStartCoins: 50, enemyIncomeMult: 1,
    aiInterval: 2.2, aiStartDelay: 1.6,
    vision: 950, mistake: 0.03,
    retreatHp: 0.5, healHp: 0.75,
    attackGroup: 3, minPowerRatio: 1.1, smartTarget: 1, adapt: true,
    upgradeFill: [0.35, 0.6], expandSquads: 2,
    aiSkills: ['arrowRain', 'heal', 'warCry']
  }
};

// ===========================================================================
// MANA & SKILL
// - Mana bertambah tetap per detik (tidak bergantung jumlah Castle), maksimum MANA_MAX
// - Skill tidak punya cooldown / jeda: asal mana cukup bisa langsung dipakai
// - Terbuka sesuai level Castle tertinggi yang dimiliki
// ===========================================================================
const MANA_MAX = 200;
const MANA_REGEN = 1;   // mana per detik
const MANA_START = 25;  // mana awal

const SKILLS = {
  arrowRain: {
    name: 'Hujan Panah',
    icon: '🏹',
    key: 'Q',
    needsTarget: true,
    unlockLevel: 1,
    cost: 50,
    radius: 150,        // px
    delay: 0.8,         // peringatan sebelum gelombang pertama (detik)
    waves: 4,
    waveInterval: 0.45,
    damage: 25,         // per gelombang ke tiap kelompok di area (Castle tidak terkena)
    desc: 'Hujan panah di area pilihan: 4 gelombang x 25 damage ke semua pasukan musuh di dalamnya.'
  },
  heal: {
    name: 'Berkat Penyembuh',
    icon: '💚',
    key: 'W',
    needsTarget: true,
    unlockLevel: 2,
    cost: 50,
    radius: 125,        // px (lebih sempit)
    duration: 10,       // detik
    tickInterval: 0.5,  // detik
    healPerTick: 5,     // HP ke tiap kelompok sendiri di area setiap tick
    desc: 'Area pemulihan kecil: pasukanmu di dalamnya pulih 5 HP tiap 0,5 detik selama 10 detik.'
  },
  warCry: {
    name: 'Seruan Perang',
    icon: '📣',
    key: 'E',
    needsTarget: false,
    unlockLevel: 3,
    cost: 100,
    duration: 8,
    speedMult: 1.25,
    damageMult: 1.2,
    desc: 'Semua pasukanmu di luar Castle: kecepatan +25% dan damage +20% selama 8 detik.'
  }
};


// ===========================================================================
// MODE PETA & GAYA JALAN
// ===========================================================================
// Gaya jalan: lebar (px dunia), warna swatch untuk kartu menu, dan jenis jembatan
const ROAD_STYLES = {
  dirt:  { name: 'Jalan Tanah',   width: 64, swatch: '#9c7f58', bridge: 'wood'  },
  stone: { name: 'Jalan Batu',    width: 66, swatch: '#7d828c', bridge: 'stone' },
  grass: { name: 'Jalan Rumput',  width: 60, swatch: '#5f9d52', bridge: 'wood'  }
};

// Mode peta. extraProb = peluang jalan pendek tambahan (loop) jadi jalan tetap,
// coreMaxLen / optMaxLen = panjang maks jalan tambahan, optPick = jumlah jalan opsional yang diundi,
// neutral = rentang jumlah Castle netral.
const MAP_MODES = [
  {
    id: 'klasik', icon: '🟫', name: 'Lembah Klasik', style: 'dirt',
    desc: 'Jalan tanah, jumlah jalur seimbang.',
    extraProb: 0.55, coreMaxLen: 470, optMaxLen: 720, optPick: [1, 2], neutral: [4, 6]
  },
  {
    id: 'benteng', icon: '🪨', name: 'Jalur Benteng', style: 'stone',
    desc: 'Jalan batu, jalur sedikit & sempit. Mudah dijaga, sulit ditembus.',
    extraProb: 0, coreMaxLen: 0, optMaxLen: 0, optPick: [0, 0], neutral: [3, 4]
  },
  {
    id: 'padang', icon: '🌿', name: 'Padang Terbuka', style: 'grass',
    desc: 'Jalan rumput, banyak jalur & jalan pintas. Pertempuran menyebar.',
    extraProb: 0.9, coreMaxLen: 620, optMaxLen: 850, optPick: [2, 3], neutral: [5, 6]
  },
  {
    id: 'acak', icon: '🎲', name: 'Acak Total', style: null,
    desc: 'Gaya jalan dan jumlah jalur diundi tiap main.',
    extraProb: 0.55, coreMaxLen: 470, optMaxLen: 720, optPick: [1, 2], neutral: [4, 6]
  }
];

let selectedMapMode = 'klasik';
try {
  const savedMode = localStorage.getItem('castle_map_mode');
  if (savedMode && MAP_MODES.some(m => m.id === savedMode)) selectedMapMode = savedMode;
} catch (e) {}

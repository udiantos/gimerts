// ===========================================================================
// MESIN EFEK SUARA PROSEDURAL (WEB AUDIO API - 100% OFFLINE)
// ===========================================================================
let audioCtx = null;
let soundEnabled = true;

function playTone(freq, type, duration, vol = 0.08, slideFreq = null) {
  if (!soundEnabled) return;
  try {
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) audioCtx = new AudioContextClass();
    }
    if (!audioCtx) return;
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});

    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideFreq), now + duration);
    }
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  } catch (err) {}
}

const SFX = {
  skillRain: () => { playTone(900, 'sine', 0.35, 0.05, 260); },
  skillHeal: () => {
    playTone(523, 'sine', 0.18, 0.08);
    setTimeout(() => playTone(784, 'sine', 0.28, 0.08), 120);
  },
  skillCry: () => {
    playTone(196, 'sawtooth', 0.32, 0.09, 262);
    setTimeout(() => playTone(262, 'sawtooth', 0.34, 0.09, 330), 160);
  },
  recruit: () => playTone(440, 'triangle', 0.14, 0.1, 660),
  order: () => playTone(520, 'sine', 0.08, 0.06, 740),
  hit: () => playTone(155, 'sawtooth', 0.06, 0.04, 80),
  arrow: () => playTone(720, 'sine', 0.07, 0.04, 310),
  catapult: () => playTone(125, 'sawtooth', 0.22, 0.09, 45),
  capture: () => {
    playTone(440, 'triangle', 0.14, 0.12);
    setTimeout(() => playTone(554, 'triangle', 0.14, 0.12), 110);
    setTimeout(() => playTone(659, 'triangle', 0.24, 0.14), 220);
  },
  upgrade: () => {
    playTone(380, 'sine', 0.12, 0.1);
    setTimeout(() => playTone(580, 'sine', 0.2, 0.12), 100);
  },
  enter: () => playTone(310, 'triangle', 0.11, 0.08, 510),
  exit: () => playTone(490, 'triangle', 0.11, 0.08, 300),
  hammer: () => playTone(215, 'square', 0.05, 0.03, 145),
  built: () => {
    playTone(392, 'triangle', 0.12, 0.11);
    setTimeout(() => playTone(493.88, 'triangle', 0.12, 0.11), 95);
    setTimeout(() => playTone(587.33, 'triangle', 0.24, 0.13), 190);
  }
};

window.toggleSound = function () {
  soundEnabled = !soundEnabled;
  const btn = document.getElementById('sound-btn');
  const label = soundEnabled ? '🔊 Suara: Nyala' : '🔇 Suara: Mati';
  if (btn) btn.textContent = label;
  const optBtn = document.getElementById('opt-sound-btn');
  if (optBtn) optBtn.textContent = label;
};

// audio.js - Web Audio cues, tổng hợp bằng oscillator (không cần file). Mặc định BẬT (phát từ lần chạm/click đầu tiên).
let ctx = null;
let master = null;
let enabled = true;
let musicOn = true;
let volume = 0.6;
let musicBus = null;          // gain của phiên nhạc đang chạy
let timer = null;

/** Lần bật đầu tiên phải được gọi trong handler của user (click/touch). */
export function setEnabled(on) {
    enabled = !!on;
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    if (enabled && !ctx) {
        ctx = new AC();
        master = ctx.createGain();
        master.connect(ctx.destination);
    }
    if (!ctx) return;
    master.gain.value = enabled ? 0.35 : 0;
    const resumed = enabled && ctx.state !== 'running' ? ctx.resume().catch(() => { }) : undefined;
    syncMusic();
    return resumed;
}

// Trình duyệt chặn tự phát tiếng: mở khóa ở tương tác đầu tiên (bỏ qua đĩa than, nó tự xử lý)
if (globalThis.addEventListener) {
    const unlock = (e) => {
        if (e.target?.closest?.('[data-vinyl]')) return;
        if (enabled && ctx?.state !== 'running') setEnabled(true);
    };
    ['pointerdown', 'pointerup', 'touchend', 'keydown'].forEach((n) => globalThis.addEventListener(n, unlock, true));
}

function envelope(t, dur, peak, attack = 0.01, dest = master) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(dest);
    return g;
}

function tone(freq, dur, { delay = 0, type = 'sine', gain = 0.3, to, attack = 0.01, at, dest } = {}) {
    const t = at ?? ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
    osc.connect(envelope(t, dur, gain, attack, dest));
    osc.start(t);
    osc.stop(t + dur + 0.02);
}

function noise(dur, gain, { filterType = 'lowpass', from = 2600, to = 500, attack = 0.03 } = {}) {
    const t = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + dur);
    src.buffer = buf;
    src.connect(filter);
    filter.connect(envelope(t, dur, gain, attack));
    src.start(t);
}

const arpeggio = (notes, step, dur, type) =>
    notes.forEach((f, i) => tone(f, dur, { delay: i * step, type, gain: 0.22 }));

const CUES = {
    gatherTick: () => tone(780 + Math.random() * 520, 0.09, { type: 'sine', gain: 0.055 }),
    burst: () => {
        // Tiếng gió tuyết & chuông pha lê lấp lánh (không thump như nổ bóng)
        noise(0.55, 0.16, { filterType: 'bandpass', from: 2200, to: 650, attack: 0.05 });
        [1318.5, 1568, 1975.5, 2349.3, 2637, 3136].forEach((f, i) => {
            tone(f + (Math.random() - 0.5) * 30, 0.48, {
                delay: i * 0.042,
                type: i % 2 ? 'triangle' : 'sine',
                gain: 0.13,
                attack: 0.012,
            });
        });
    },
    pickup: () => tone(440, 0.12, { to: 880, type: 'triangle' }),
    drop: () => tone(660, 0.18, { to: 330, type: 'triangle' }),
    lightUp: () => arpeggio([523, 659, 784, 1047, 1319], 0.11, 0.4, 'sine'),
    starTop: () => arpeggio([1047, 1319, 1568, 2093], 0.07, 0.8, 'triangle'),
    finale: () => arpeggio([523, 659, 784, 659, 784, 880, 1047, 1319], 0.22, 0.7, 'triangle'),
};

export function playCue(type) {
    if (!enabled || !ctx || !CUES[type]) return;
    CUES[type]();
}

// ---------- Nhạc nền: điệp khúc Jingle Bells (public domain), lặp vô hạn ----------
const C = 523.25, D = 587.33, E = 659.25, F = 698.46, G = 783.99;
const HEAD = [[E, 1], [E, 1], [E, 2], [E, 1], [E, 1], [E, 2], [E, 1], [G, 1], [C, 1.5], [D, .5], [E, 4],
[F, 1], [F, 1], [F, 1.5], [F, .5], [F, 1], [E, 1], [E, 1], [E, .5], [E, .5]];
const MELODY = [...HEAD, [E, 1], [D, 1], [D, 1], [E, 1], [D, 2], [G, 2], ...HEAD, [G, 1], [G, 1], [F, 1], [D, 1], [C, 4]];
const c = 130.81, f = 174.61, g = 196, d = 146.83;
const BASS = [c, c, c, c, f, c, d, g, c, c, c, c, f, c, g, c]; // mỗi ô nhịp 4 phách
const BEAT = 0.3;             // giây / phách

// Chuỗi sự kiện [phách, tần số, độ dài, âm lượng, kiểu sóng] đã sắp theo thời gian
let beats = 0;
const SONG = MELODY.map(([freq, len]) => {
    const ev = [beats, freq, len, 0.22, 'triangle'];
    beats += len;
    return ev;
}).concat(BASS.flatMap((freq, bar) => [0, 2].map((o) => [bar * 4 + o, freq, 1.5, 0.18, 'sine'])))
    .sort((a, b) => a[0] - b[0]);

function syncMusic() {
    const want = enabled && musicOn && !!ctx;
    if (want && !timer) {
        musicBus = ctx.createGain();
        musicBus.gain.value = volume;
        musicBus.connect(master);
        let index = 0, start = ctx.currentTime + 0.05;
        const schedule = () => {
            for (; ;) {
                const [beat, freq, len, gain, type] = SONG[index];
                let at = start + beat * BEAT;
                if (at > ctx.currentTime + 1.5) break; // đặt trước 1.5s để tab nền không bị ngắt
                at = Math.max(at, ctx.currentTime);
                tone(freq, len * BEAT * 0.95, { at, gain, type, dest: musicBus });
                if (++index === SONG.length) { index = 0; start += beats * BEAT; }
            }
        };
        schedule();
        timer = setInterval(schedule, 200);
    } else if (!want && timer) {
        clearInterval(timer);
        timer = null;
        musicBus.disconnect();    // tắt luôn các nốt đã đặt trước
    }
}

export function setMusic(on) {
    musicOn = !!on;
    syncMusic();
}

export function setMusicVolume(v) {
    volume = Math.max(0, Math.min(1, v));
    if (musicBus) musicBus.gain.value = volume;
}

export const getMusicVolume = () => volume;
export const isMusicPlaying = () => enabled && musicOn && ctx?.state === 'running';
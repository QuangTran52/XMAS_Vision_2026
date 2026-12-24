// scene.js - State machine + đồ họa 3D mềm mại (không tự clear canvas).

const TAU = Math.PI * 2;
const SMALL = Math.min(globalThis.innerWidth || 1280, globalThis.innerHeight || 720) < 600;
const REDUCED = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;
const MAX_PARTICLES = SMALL ? 320 : 680;
const SNOW_BASE = REDUCED ? 45 : (SMALL ? 90 : 150);
const SNOW_MAX = REDUCED ? 90 : (SMALL ? 220 : 380);
const AUTHOR = 'Quang Tran';
const AUTO_DECOR = 36;
const FLY_TIME = 0.9;
const BURST_COOLDOWN = 1.2;
const BURST_TIME = 1.6;
const LIGHT_TIME = 2.1;
const FINALE_TIME = 5.2;
const GREETING_TIME = 6;

const WARM = ['#ff4d4d', '#ffd166', '#3fbf7f'];
const PALETTES = {
    bauble: ['#e63946', '#f5c35b', '#2ec4b6', '#4361ee', '#c77dff', '#ff7b00'],
    gift: [['#d62f3f', '#ffd166'], ['#1b7f53', '#ff758f'], ['#2b6cb0', '#f5c35b'], ['#9b5de5', '#fff3dc'], ['#e07a5f', '#f4f1de']],
    stocking: [['#d62f3f', '#ffd166'], ['#1b7f53', '#ff4d6d'], ['#2b6cb0', '#fff3dc'], ['#9b5de5', '#ffd166']],
    candycane: [['#ffffff', '#e63946'], ['#ffffff', '#1b998b'], ['#fff3dc', '#d97706']],
    bell: ['#f5c35b', '#ff7b00', '#e63946', '#4cc9f0'],
    snowflake: ['#ffffff', '#bde0fe', '#90e0ef', '#e0aaff'],
    gingerbread: ['#c67c3b', '#a9602c', '#d8964f'],
    wreath: ['#1b7f53', '#2d9d62', '#146b45'],
    star: ['#ffd166'],
};
const TREE_TIERS = [
    [0.00, 0.25],
    [0.12, 0.40],
    [0.25, 0.56],
    [0.40, 0.72],
    [0.54, 0.87],
    [0.68, 1.00],
];

let W = 1280, H = 720, time = 0;
let state = 'IDLE', prevGesture = 'NONE';
let cooldown = 0, burstLeft = 0, tickLeft = 0;
let angle = 0, wind = 0;
let held = null;              // món đang gắp
let trayOn = false;           // chế độ tự trang trí, mặc định tắt

export function setTray(on) { trayOn = on; }
let falling = [];             // đồ đang rụng
let decorating = false;       // đồ đang tự bay lên cây
let starT = null;             // 0..1 sao bay lên đỉnh
let lightT = null;            // 0..LIGHT_TIME quấn đèn quanh cây
let hasTree = false, hasGathered = false;
let treePopT = null;          // 0..1 hiệu ứng popup cây thông ở lần bung đầu tiên
let hasLitTree = false;
let hasTopStar = false;       // sao đã lên đỉnh
let finaleT = null, greetingLeft = 0;
let showCursor = false, activeGesture = 'NONE';
const pointer = { x: 0.5, y: 0.5 };
const decor = [];             // { type, color, t, theta }
const particles = [];
const cueQueue = [];
const snow = Array.from({ length: SNOW_MAX }, (_, i) => ({
    x: Math.random(),
    y: Math.random(),
    r: 1 + Math.random() * 2.4,
    v: 0.025 + Math.random() * 0.055,
    phase: Math.random() * TAU,
    rot: Math.random() * TAU,
    vrot: (Math.random() - 0.5) * 1.4,
    crystal: i % 4 === 0,
}));
const STARS = Array.from({ length: SMALL ? 28 : 48 }, () => ({
    x: Math.random(),
    y: 0.03 + Math.random() * 0.55,
    r: 0.7 + Math.random() * 1.5,
    phase: Math.random() * TAU,
    speed: 1.2 + Math.random() * 2.2,
    sparkle: Math.random() > 0.78,
}));
const BOKEH = Array.from({ length: SMALL ? 10 : 16 }, (_, i) => ({
    x: i % 2 === 0 ? 0.04 + Math.random() * 0.28 : 0.68 + Math.random() * 0.28,
    y: 0.14 + Math.random() * 0.62,
    r: 22 + Math.random() * 38,
    color: ['#ffd166', '#ff758f', '#fff3dc', '#3fbf7f'][i % 4],
    alpha: 0.06 + Math.random() * 0.09,
    phase: Math.random() * TAU,
    vx: (Math.random() - 0.5) * 0.006,
}));

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const queueCue = (type) => { cueQueue.push(type); };

export function drainCues() {
    return cueQueue.length ? cueQueue.splice(0, cueQueue.length) : [];
}

// ---------- Hình học cây ----------
let zoom = 1, zoomTo = 1, zoomFrom = 1, zoomY = 0;
const limitZoom = (z) => Math.min(1.6, Math.max(0.8, z));
export function zoomBy(factor) { zoomTo = limitZoom(zoomTo * factor); }

function tree() {
    const top = H * 0.17, base = H * 0.77;
    const half = Math.min(W < 600 ? W * 0.27 : W * 0.30, H * 0.24);
    const mid = H * 0.55, at = (y) => mid + (y - mid) * zoom; // phóng quanh giữa cây
    return { cx: W / 2, top: at(top), base: at(base), h: (base - top) * zoom, half: half * zoom, u: Math.min(W, H) / 700 * zoom };
}

function treeRadius(t, g = tree()) {
    let ratio = 0;
    for (const [a, b] of TREE_TIERS) {
        if (t >= a && t <= b) {
            ratio = Math.max(ratio, ((t - a) / (b - a)) * b);
        }
    }
    return g.half * (ratio || t);
}

function onTree(t, theta) {
    const g = tree(), a = theta + angle;
    return { x: g.cx + Math.sin(a) * treeRadius(t, g), y: g.top + g.h * t, z: Math.cos(a) };
}

// ---------- Tự gắn đồ (👌) ----------
// Hai khay giống hệt nhau ở hai bên, sát cây: tay nào lấy bên đó, khỏi với chéo
const TYPES = ['bauble', 'gift', 'stocking', 'candycane', 'bell', 'snowflake', 'gingerbread', 'wreath'];
const TRAY = TYPES.map((type, n) => ({ type, right: n >= 4, y: 0.40 + (n % 4) * 0.105, color: null }));
const hitR = () => Math.max(26, Math.min(H * 0.062, W * 0.09));
const traySpot = (s) => {
    const g = tree();
    const x = Math.min(W * 0.32, Math.max(W * 0.13, g.cx - g.half - hitR() * 1.5));
    return { x: s.right ? W - x : x, y: s.y * H };
};
const colorOf = (s) => (s.color ??= pick(PALETTES[s.type])); // màu ngẫu nhiên cho từng ô
const trayAt = (x, y) => { // lấy ô gần nhất
    const far = (s) => Math.hypot(traySpot(s).x - x, traySpot(s).y - y);
    const best = TRAY.reduce((a, b) => (far(b) < far(a) ? b : a));
    return far(best) < hitR() ? best : undefined;
};

// ---------- Lá thư bí mật dưới gốc cây ----------
let letterHold = 0, letterArmed = true, letterRequest = false;
const letterSpot = (g = tree()) => ({ x: g.cx + g.half * 0.72, y: g.base + 38 * g.u, w: Math.max(34, 44 * g.u) });
function onLetter(x, y) {
    const l = letterSpot();
    return hasTree && !trayOn && Math.hypot(x - l.x, y - l.y) < Math.max(26, l.w * 0.8);
}
export function hitLetter(nx, ny) { return onLetter(nx * W, ny * H); }
/** true đúng một lần sau khi giữ tay (camera) trên lá thư đủ 1 giây */
export function consumeLetter() {
    const wanted = letterRequest;
    letterRequest = false;
    return wanted;
}

function drawLetter(ctx) {
    const { x, y, w } = letterSpot(), h = w * 0.66;
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 420);
    ctx.save();
    ctx.translate(x, y);
    const aura = ctx.createRadialGradient(0, 0, 0, 0, 0, w * 1.25);
    aura.addColorStop(0, `rgba(255, 214, 102, ${0.45 + 0.4 * pulse})`);
    aura.addColorStop(1, 'rgba(255, 214, 102, 0)');
    ctx.fillStyle = aura;
    ctx.fillRect(-w * 1.25, -w * 1.25, w * 2.5, w * 2.5);
    ctx.rotate(-0.12);
    ctx.fillStyle = '#fff3dc';
    ctx.strokeStyle = '#b8862f';
    ctx.lineWidth = 2;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.strokeRect(-w / 2, -h / 2, w, h);
    ctx.beginPath();
    ctx.moveTo(-w / 2, -h / 2);
    ctx.lineTo(0, h * 0.1);
    ctx.lineTo(w / 2, -h / 2);
    ctx.stroke();
    ctx.fillStyle = '#d62f3f'; // con dấu sáp
    ctx.beginPath();
    ctx.arc(0, h * 0.1, w * 0.11, 0, TAU);
    ctx.fill();
    ctx.restore();
}

export function hitTest(nx, ny) {
    return trayOn && hasTree && !!trayAt(nx * W, ny * H);
}

function grab(x, y, entered) {
    const spot = trayAt(x, y);
    if (spot) { held = { type: spot.type, color: colorOf(spot), x, y }; spot.color = null; }
    else if (entered) { // gắp lại món đã treo để dời chỗ
        const i = decor.findIndex((o) => {
            const p = onTree(o.t, o.theta);
            return o.age >= FLY_TIME && p.z >= 0 && Math.hypot(p.x - x, p.y - y) < hitR() * 0.7;
        });
        if (i >= 0) held = { ...decor.splice(i, 1)[0], x, y };
    }
    if (held) queueCue('pickup');
}

// ---------- Cầm rồi đóng dấu (camera): chỉ cần vị trí tay, không cần cử chỉ ----------
const HOLD = 0.6;             // giây giữ tay để cầm / treo
let dwell = 0, anchor = null, armed = true, lost = 0;
let lTime = 0;                // thời gian đang giữ chữ L

function stamp(dt, x, y) {
    lost = 0;
    const spot = trayAt(x, y);
    if (held) Object.assign(held, { x, y });
    if (!spot) armed = true;  // phải rời ô khay rồi mới chọn / hủy tiếp
    const g = tree(), t = (y - g.top) / g.h;
    const onArea = held && t > 0.02 && t < 1.1 && Math.abs(x - g.cx) < treeRadius(Math.min(0.97, Math.max(0.14, t)), g) + 24;
    if (!armed || !(spot || onArea)) { dwell = 0; anchor = null; return; }
    if (!anchor || Math.hypot(x - anchor.x, y - anchor.y) > hitR() * 0.6) { anchor = { x, y }; dwell = 0; }
    dwell += dt;
    if (dwell < HOLD) return;
    dwell = 0;
    anchor = null;
    if (held) { armed = !spot; drop(); } // trên khay = hủy, trên cây = treo
    else {
        held = { type: spot.type, color: colorOf(spot), x, y, stamped: true };
        spot.color = null;
        armed = false;
        queueCue('pickup');
    }
}

function drop() {
    const g = tree(), { type, color, x, y } = held;
    held = null;
    queueCue('drop');
    if (trayAt(x, y)) return; // thả lại vào khay = gỡ
    const raw = (y - g.top) / g.h, t = Math.min(0.97, Math.max(0.14, raw));
    const radius = treeRadius(t, g);
    // Thả gần cây là tự hít vào tán, thả quá xa thì bỏ
    if (raw < 0.02 || raw > 1.1 || Math.abs(x - g.cx) > radius + 50 * g.u + 24) return;
    const side = Math.min(0.95, Math.max(-0.95, (x - g.cx) / radius));
    decor.push({ type, color, t, theta: Math.asin(side) - angle, age: FLY_TIME });
    if (decor.length >= 5 && !hasTopStar) decorating = true; // đủ 5 món: thắp đèn + sao
}

// Rải đều đủ 360° theo góc vàng, mỗi món bay lên lệch nhịp
function autoDecorate() {
    if (!hasTree) return;
    if (decor.some((o) => o.auto)) { dropAuto(); return; } // giơ 3 ngón lần nữa = gỡ, kể cả khi đồ còn đang bay
    if (decorating) return;
    decorating = true;
    for (let i = 0; i < AUTO_DECOR; i++) {
        const type = pick(TYPES);
        decor.push({
            type,
            color: pick(PALETTES[type]),
            t: 0.16 + 0.8 * Math.sqrt((i + Math.random()) / AUTO_DECOR),
            theta: i * 2.39996 + rand(-0.2, 0.2),
            fromX: rand(0.05, 0.95),
            fromY: rand(1.05, 1.25),
            age: -i * 0.06,
            auto: true,
        });
    }
    queueCue('pickup');
}

// Chỉ rụng đồ treo tự động, đồ tự tay gắn được giữ lại
function dropAuto() {
    for (const o of decor.filter((d) => d.auto)) {
        const p = onTree(o.t, o.theta);
        falling.push({ type: o.type, color: o.color, x: p.x, y: p.y, vx: rand(-90, 90), vy: rand(-220, -40) });
    }
    for (let i = decor.length - 1; i >= 0; i--) if (decor[i].auto) decor.splice(i, 1);
    queueCue('drop');
}

const ease = (k) => 1 - (1 - k) ** 3;

function updateDecor(dt) {
    if (!decorating) return;
    let flying = false;
    decor.forEach((o, i) => {
        const before = o.age;
        o.age += dt;
        if (o.age < FLY_TIME) flying = true;
        else if (before < FLY_TIME && i % 4 === 0) queueCue('drop');
    });
    if (flying) return;
    if (lightT === null) { lightT = 0; queueCue('lightUp'); }
    if (!hasLitTree) return;
    if (hasTopStar) { decorating = false; return; }
    starT = Math.min(1, (starT ?? 0) + dt / 1.2);
    if (starT === 1) { hasTopStar = true; decorating = false; queueCue('starTop'); }
}

// ---------- Hạt & tuyết nổ ----------
function emit(x, y, vx, vy, life, color, size, kind, rot = 0, vrot = 0) {
    if (particles.length >= MAX_PARTICLES) particles.shift();
    particles.push({ x, y, vx, vy, life, max: life, color, size, kind, rot, vrot });
}

function burst(x, y) {
    const u = tree().u;
    const speed = () => rand(120, 580) * u;
    const fire = (p, px, py) => {
        const a = rand(0, TAU), s = speed();
        emit(px, py, Math.cos(a) * s, Math.sin(a) * s, rand(0.75, 1.4), p, rand(2, 4.6), 'fire');
    };
    for (const p of particles) {
        if (p.kind !== 'orb') continue;
        const a = rand(0, TAU), s = speed();
        p.kind = 'fire'; p.vx = Math.cos(a) * s; p.vy = Math.sin(a) * s;
        p.life = p.max = rand(0.75, 1.4);
    }
    for (let i = 0; i < (SMALL ? 70 : 140); i++) fire(pick(WARM), x, y);
    // Bông tuyết tinh thể bung ra và xoay theo gió
    for (let i = 0; i < (SMALL ? 18 : 34); i++) {
        const a = rand(0, TAU), s = rand(80, 340) * u;
        emit(x, y, Math.cos(a) * s, Math.sin(a) * s - 40 * u, rand(1.4, 2.5), '#fff', rand(7, 15) * Math.max(0.75, u), 'flake', rand(0, TAU), rand(-3, 3));
    }
    burstLeft = BURST_TIME;
    cooldown = BURST_COOLDOWN;
    if (!hasTree && hasGathered) {
        hasTree = true;
        treePopT = 0;
    }
    queueCue('burst');
}

export function triggerFinale() {
    if (finaleT !== null) return;
    if (!hasTree) {
        hasTree = true;
        treePopT = 1;
    }
    finaleT = 0;
    greetingLeft = 0;
    queueCue('finale');
}

export function getStats() {
    return {
        hasTree,
        decorCount: decor.length + (hasTopStar ? 1 : 0),
        hasLitTree,
        hasTopStar,
        state,
        isGreeting: greetingLeft > 0,
    };
}

// ---------- Update ----------
export function update(dt, input = {}) {
    if (!(dt > 0)) return;
    if (dt > 1) dt /= 1000;
    dt = Math.min(dt, 0.05);
    time += dt;

    const conf = input.confidence ?? 1;
    const gesture = conf < 0.4 ? 'NONE' : input.gesture || 'NONE';
    activeGesture = gesture;
    showCursor = Boolean(input.showCursor ?? (conf >= 0.4 && gesture !== 'NONE'));

    if (input.pointer) {
        pointer.x = input.pointer.x;
        pointer.y = input.pointer.y;
    }
    const px = pointer.x * W, py = pointer.y * H;
    const entered = gesture !== prevGesture;
    cooldown = Math.max(0, cooldown - dt);
    burstLeft = Math.max(0, burstLeft - dt);

    // Camera: giữ tay trên lá thư 1 giây để mở, phải rời ra mới mở lại được
    if (input.showCursor && conf >= 0.4 && !held && onLetter(px, py)) {
        if (letterArmed && (letterHold += dt) >= 1) { letterRequest = true; letterArmed = false; letterHold = 0; }
    } else {
        letterHold = 0;
        if (conf >= 0.4) letterArmed = true;
    }

    // Giữ chữ L 1 giây: mở / đóng khay (mỗi lần giơ chỉ đổi một lần)
    if (gesture === 'DECOR' && hasTree && !held) {
        if (lTime < 1 && (lTime += dt) >= 1) { trayOn = !trayOn; armed = false; TRAY.forEach((t) => { t.color = null; }); queueCue('pickup'); }
    } else lTime = 0;

    // Camera: dùng kiểu đóng dấu. Chuột/cảm ứng (showCursor = false) vẫn kéo thả như cũ.
    const stamping = trayOn && hasTree && Boolean(input.showCursor) && conf >= 0.4 && gesture !== 'DECOR' && gesture !== 'POINT';
    if (stamping) stamp(dt, px, py);
    else {
        dwell = 0;
        anchor = null;
        if (held?.stamped && (lost += dt) > 3) held = null; // mất tay quá lâu thì cất món đồ
    }
    if (!trayOn && held?.stamped) held = null;

    // Pha treo đồ: chỉ hiểu ☝️ xoay cây (và chữ L để thoát), mọi cử chỉ khác bị bỏ qua
    const decorPhase = (trayOn && hasTree && Boolean(input.showCursor)) || Boolean(held?.stamped);
    if (decorPhase) {
        if (gesture === 'POINT') {
            const dx = input.dx || 0;
            angle += dx * 6;
            wind = Math.max(-0.5, Math.min(0.5, wind + dx * 4));
        }
    } else if (gesture === 'FIST') {
        hasGathered = true;
        for (let i = 0; i < 6; i++) {
            const a = rand(0, TAU), d = rand(80, 260) * tree().u;
            emit(px + Math.cos(a) * d, py + Math.sin(a) * d, 0, 0, 0.9, pick(WARM), rand(2, 4), 'orb');
        }
        tickLeft -= dt;
        if (tickLeft <= 0) { queueCue('gatherTick'); tickLeft = 0.14; }
    } else if (gesture === 'PINCH' && hasTree && trayOn) {
        const x = input.pointer.x * W, y = input.pointer.y * H;
        if (held) Object.assign(held, { x, y });
        else grab(x, y, entered);
    } else if (gesture === 'THREE') {
        if (entered) autoDecorate();
    } else if (gesture === 'TWO') {
        if (entered) triggerFinale();
    } else if (gesture === 'POINT') {
        const dx = input.dx || 0;
        angle += dx * 6;
        wind = Math.max(-0.5, Math.min(0.5, wind + dx * 4));
    } else if (gesture === 'OPEN_PALM' && entered && cooldown === 0) {
        burst(px, py);
    }
    prevGesture = gesture;

    if (treePopT !== null && treePopT < 1) {
        treePopT = Math.min(1, treePopT + dt / 0.85);
    }

    if (lightT !== null && !hasLitTree) {
        lightT += dt;
        if (lightT >= LIGHT_TIME) hasLitTree = true;
    }
    if (held && !held.stamped && gesture !== 'PINCH') drop();
    if (gesture === 'ZOOM' && !decorPhase) { // đưa tay lên = to, xuống = nhỏ
        if (entered) { zoomFrom = zoomTo; zoomY = input.pointer.y; }
        zoomTo = limitZoom(zoomFrom + (zoomY - input.pointer.y) * 2.2);
    }
    zoom += (zoomTo - zoom) * Math.min(1, dt * 10);
    updateDecor(dt);
    for (const f of falling) { f.vy += 900 * dt; f.x += f.vx * dt; f.y += f.vy * dt; }
    falling = falling.filter((f) => f.y < H + 60);
    if (finaleT !== null) {
        finaleT += dt;
        if (finaleT >= FINALE_TIME) { finaleT = null; greetingLeft = GREETING_TIME; }
    } else greetingLeft = Math.max(0, greetingLeft - dt);

    wind *= Math.exp(-1.2 * dt);
    const activeFlakes = burstLeft ? SNOW_MAX : SNOW_BASE;
    const snowMul = burstLeft ? 2.6 : 1;
    for (let i = 0; i < activeFlakes; i++) {
        const s = snow[i];
        s.y += s.v * dt * snowMul;
        s.x += (wind + Math.sin(time + s.phase) * 0.015) * dt;
        s.rot += s.vrot * dt * snowMul;
        if (s.y > 1.03) { s.y = -0.03; s.x = Math.random(); }
        s.x = (s.x + 1) % 1;
    }

    for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        if (p.kind === 'orb' && gesture === 'FIST') {
            const k = 1 - Math.exp(-7 * dt);
            p.x += (px + Math.sin(p.size * 9 + time * 5) * 22 - p.x) * k;
            p.y += (py + Math.cos(p.size * 7 + time * 4) * 22 - p.y) * k;
            p.life = 0.5;
            continue;
        }
        p.life -= dt;
        if (p.life <= 0) { particles.splice(i, 1); continue; }
        if (p.kind === 'fire') {
            p.vx *= Math.exp(-2 * dt);
            p.vy = p.vy * Math.exp(-2 * dt) + 220 * dt;
        } else if (p.kind === 'flake') {
            p.vx = p.vx * Math.exp(-1.8 * dt) + wind * 80 * dt;
            p.vy = p.vy * Math.exp(-1.8 * dt) + 95 * dt;
            p.rot += p.vrot * dt;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
    }

    state = finaleT !== null ? 'FINALE'
        : held || decorating ? 'DECORATE'
            : gesture === 'FIST' ? 'GATHER'
                : lightT !== null && !hasLitTree ? 'LIGHTING_UP'
                    : gesture === 'POINT' ? 'ROTATE'
                        : burstLeft ? 'BURST' : 'IDLE';
}

// ---------- Sprites vẽ sẵn (glow & bông tuyết 6 cánh) ----------
const sprites = new Map();
function glow(ctx, x, y, r, color, alpha = 1) {
    let s = sprites.get(color);
    if (!s) {
        s = document.createElement('canvas');
        s.width = s.height = 64;
        const c = s.getContext('2d');
        const grad = c.createRadialGradient(32, 32, 0, 32, 32, 32);
        grad.addColorStop(0, '#fff');
        grad.addColorStop(0.22, color);
        grad.addColorStop(1, 'transparent');
        c.fillStyle = grad;
        c.fillRect(0, 0, 64, 64);
        sprites.set(color, s);
    }
    ctx.globalAlpha = alpha;
    ctx.drawImage(s, x - r, y - r, r * 2, r * 2);
    ctx.globalAlpha = 1;
}

let flakeSprite = null;
function getFlakeSprite() {
    if (flakeSprite) return flakeSprite;
    flakeSprite = document.createElement('canvas');
    flakeSprite.width = flakeSprite.height = 48;
    const c = flakeSprite.getContext('2d');
    c.translate(24, 24);
    c.strokeStyle = 'rgba(255, 255, 255, 0.95)';
    c.lineCap = 'round';
    c.lineWidth = 2.2;
    for (let i = 0; i < 6; i++) {
        c.save();
        c.rotate((i * Math.PI) / 3);
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(0, -19);
        c.moveTo(0, -9);
        c.lineTo(-4.5, -13.5);
        c.moveTo(0, -9);
        c.lineTo(4.5, -13.5);
        c.moveTo(0, -14);
        c.lineTo(-3, -17);
        c.moveTo(0, -14);
        c.lineTo(3, -17);
        c.stroke();
        c.restore();
    }
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(0, 0, 2.5, 0, TAU);
    c.fill();
    return flakeSprite;
}

// ---------- Primitives ----------
function circle(ctx, x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
}

function poly(ctx, points, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fill();
}

function star3D(ctx, x, y, r) {
    const pts = Array.from({ length: 10 }, (_, i) => {
        const a = (i * Math.PI) / 5 - Math.PI / 2, d = i % 2 ? r * 0.44 : r;
        return [x + Math.cos(a) * d, y + Math.sin(a) * d];
    });
    for (let i = 0; i < 10; i++) {
        const p1 = pts[i], p2 = pts[(i + 1) % 10];
        poly(ctx, [[x, y], p1, p2], i % 2 === 0 ? '#fff0a8' : '#e09f2d');
    }
    circle(ctx, x - r * 0.12, y - r * 0.12, r * 0.16, 'rgba(255,255,255,0.7)');
}

// ---------- 5 món đồ trang trí có khối 3D & nhiều màu ----------
function ornament(ctx, o, x, y, r) {
    ctx.save();
    if (o.type === 'star') {
        star3D(ctx, x, y, r * 1.25);
    } else if (o.type === 'gift') {
        const [box, ribbon] = Array.isArray(o.color) ? o.color : [o.color, '#ffd166'];
        const w = r * 1.75, h = r * 1.55;
        // Bóng đổ đáy + khối hộp 3D có cạnh bên tối nhẹ
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.fillRect(x - w * 0.45, y - h * 0.45, w, h);
        const grad = ctx.createLinearGradient(x - w / 2, y - h / 2, x + w / 2, y + h / 2);
        grad.addColorStop(0, box);
        grad.addColorStop(0.75, box);
        grad.addColorStop(1, 'rgba(0,0,0,0.35)');
        ctx.fillStyle = box;
        ctx.fillRect(x - w / 2, y - h * 0.42, w, h * 0.92);
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.fillRect(x + w * 0.18, y - h * 0.42, w * 0.32, h * 0.92);
        // Nắp hộp nổi nhẹ phía trên
        ctx.fillStyle = box;
        ctx.fillRect(x - w * 0.55, y - h * 0.56, w * 1.1, h * 0.25);
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.fillRect(x - w * 0.55, y - h * 0.56, w * 1.1, h * 0.08);
        // Dây ruy-băng & nơ
        ctx.fillStyle = ribbon;
        ctx.fillRect(x - r * 0.18, y - h * 0.56, r * 0.36, h * 1.06);
        ctx.fillRect(x - w / 2, y - r * 0.05, w, r * 0.32);
        ctx.beginPath();
        ctx.ellipse(x - r * 0.28, y - h * 0.65, r * 0.28, r * 0.15, -0.35, 0, TAU);
        ctx.ellipse(x + r * 0.28, y - h * 0.65, r * 0.28, r * 0.15, 0.35, 0, TAU);
        ctx.fill();
        circle(ctx, x, y - h * 0.6, r * 0.14, ribbon);
    } else if (o.type === 'stocking') {
        const [sock, trim] = Array.isArray(o.color) ? o.color : [o.color, '#ffd166'];
        ctx.translate(x, y);
        ctx.rotate(-0.12);
        // Thân tất bo cong
        const sg = ctx.createLinearGradient(-r * 0.6, -r, r * 0.8, r);
        sg.addColorStop(0, sock);
        sg.addColorStop(1, '#4a0b15');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.moveTo(-r * 0.42, -r * 0.85);
        ctx.lineTo(r * 0.38, -r * 0.85);
        ctx.lineTo(r * 0.38, r * 0.25);
        ctx.quadraticCurveTo(r * 0.95, r * 0.38, r * 0.82, r * 0.88);
        ctx.quadraticCurveTo(r * 0.45, r * 1.12, -r * 0.35, r * 0.92);
        ctx.quadraticCurveTo(-r * 0.56, r * 0.65, -r * 0.42, r * 0.25);
        ctx.closePath();
        ctx.fill();
        // Mũi tất & gót tất nhấn màu
        circle(ctx, r * 0.58, r * 0.72, r * 0.24, trim);
        // Viền lông trắng xốp ở miệng tất
        ctx.fillStyle = '#fffaf0';
        for (let i = -1; i <= 1; i++) circle(ctx, i * r * 0.28, -r * 0.85, r * 0.26, '#fffaf0');
        ctx.fillRect(-r * 0.48, -r * 1.02, r * 0.92, r * 0.34);
    } else if (o.type === 'candycane') {
        const [base, stripe] = Array.isArray(o.color) ? o.color : ['#ffffff', '#e63946'];
        ctx.translate(x, y);
        ctx.rotate(0.22);
        ctx.lineCap = 'round';
        const trace = () => {
            ctx.beginPath();
            ctx.moveTo(-r * 0.22, r * 0.95);
            ctx.lineTo(-r * 0.22, -r * 0.42);
            ctx.arc(r * 0.14, -r * 0.42, r * 0.36, Math.PI, 0, false);
        };
        ctx.strokeStyle = base;
        ctx.lineWidth = r * 0.44;
        trace();
        ctx.stroke();
        // Sọc kẹo bạc hà
        ctx.strokeStyle = stripe;
        ctx.lineWidth = r * 0.44;
        ctx.setLineDash([r * 0.32, r * 0.32]);
        trace();
        ctx.stroke();
        ctx.setLineDash([]);
        // Highlight bóng 3D
        ctx.strokeStyle = 'rgba(255,255,255,0.55)';
        ctx.lineWidth = r * 0.11;
        ctx.beginPath();
        ctx.moveTo(-r * 0.3, r * 0.88);
        ctx.lineTo(-r * 0.3, -r * 0.42);
        ctx.arc(r * 0.14, -r * 0.42, r * 0.44, Math.PI, -0.4, false);
        ctx.stroke();
    } else if (o.type === 'bell') {
        ctx.fillStyle = o.color;
        ctx.beginPath();
        ctx.moveTo(x - r, y + r * 0.6);
        ctx.quadraticCurveTo(x - r * 0.6, y + r * 0.3, x - r * 0.6, y - r * 0.3);
        ctx.arc(x, y - r * 0.3, r * 0.6, Math.PI, 0);
        ctx.quadraticCurveTo(x + r * 0.6, y + r * 0.3, x + r, y + r * 0.6);
        ctx.fill();
        circle(ctx, x, y + r * 0.8, r * 0.22, '#fff3dc');
        circle(ctx, x - r * 0.25, y - r * 0.4, r * 0.15, 'rgba(255,255,255,0.7)');
        circle(ctx, x, y - r, r * 0.18, '#d62f3f');
    } else if (o.type === 'snowflake') {
        ctx.translate(x, y);
        ctx.strokeStyle = o.color;
        ctx.lineWidth = Math.max(1.5, r * 0.16);
        ctx.lineCap = 'round';
        for (let i = 0; i < 6; i++) {
            ctx.rotate(TAU / 6);
            ctx.beginPath();
            ctx.moveTo(0, 0); ctx.lineTo(0, -r * 1.15);
            ctx.moveTo(-r * 0.3, -r * 0.95); ctx.lineTo(0, -r * 0.65); ctx.lineTo(r * 0.3, -r * 0.95);
            ctx.stroke();
        }
    } else if (o.type === 'gingerbread') {
        ctx.strokeStyle = o.color;
        ctx.lineCap = 'round';
        ctx.lineWidth = r * 0.45;
        ctx.beginPath();
        ctx.moveTo(x - r * 0.9, y - r * 0.05); ctx.lineTo(x + r * 0.9, y - r * 0.05);
        ctx.moveTo(x - r * 0.55, y + r); ctx.lineTo(x, y); ctx.lineTo(x + r * 0.55, y + r);
        ctx.stroke();
        circle(ctx, x, y + r * 0.05, r * 0.42, o.color);
        circle(ctx, x, y - r * 0.6, r * 0.46, o.color);
        for (const dx of [-0.17, 0.17]) circle(ctx, x + r * dx, y - r * 0.68, r * 0.08, '#2b1208');
        circle(ctx, x, y - r * 0.02, r * 0.11, '#fff3dc');
        circle(ctx, x, y + r * 0.3, r * 0.11, '#e63946');
    } else if (o.type === 'wreath') {
        for (let i = 0; i < 12; i++) {
            const a = (i / 12) * TAU;
            circle(ctx, x + Math.cos(a) * r * 0.72, y + Math.sin(a) * r * 0.72, r * 0.34, o.color);
            if (i % 3 === 0) circle(ctx, x + Math.cos(a) * r * 0.72, y + Math.sin(a) * r * 0.72, r * 0.13, '#ffd166');
        }
        poly(ctx, [[x, y - r * 0.72], [x - r * 0.55, y - r], [x - r * 0.5, y - r * 0.45]], '#e63946');
        poly(ctx, [[x, y - r * 0.72], [x + r * 0.55, y - r], [x + r * 0.5, y - r * 0.45]], '#e63946');
    } else {
        // Quả châu 3D cầu bóng + chóp vàng kim loại
        const col = Array.isArray(o.color) ? o.color[0] : o.color;
        ctx.fillStyle = '#f5c35b';
        ctx.fillRect(x - r * 0.22, y - r * 1.18, r * 0.44, r * 0.28);
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = Math.max(1.2, r * 0.12);
        ctx.beginPath();
        ctx.arc(x, y - r * 1.24, r * 0.15, 0, TAU);
        ctx.stroke();

        const g = ctx.createRadialGradient(x - r * 0.34, y - r * 0.36, r * 0.08, x, y, r * 1.05);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.24, col);
        g.addColorStop(0.82, col);
        g.addColorStop(1, '#1a060c');
        circle(ctx, x, y, r, g);
        circle(ctx, x - r * 0.32, y - r * 0.34, r * 0.2, 'rgba(255,255,255,0.75)');
    }
    ctx.restore();
}

// ---------- Cây thông 3D nhiều tầng + 2 tuần lộc nằm dưới ----------
function drawTree(ctx, g) {
    // Đồi tuyết rộng & bóng đổ dưới gốc cây + chỗ cho 2 tuần lộc
    const snowY = g.base + 22 * g.u;
    const sg = ctx.createRadialGradient(g.cx, snowY - 8 * g.u, g.half * 0.15, g.cx, snowY + 8 * g.u, g.half * 2.05);
    sg.addColorStop(0, '#ffffff');
    sg.addColorStop(0.6, '#dceaf7');
    sg.addColorStop(1, 'rgba(160, 195, 225, 0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.ellipse(g.cx, snowY + 6 * g.u, g.half * 2.05, 48 * g.u, 0, 0, TAU);
    ctx.fill();

    // Bóng cây trên nền tuyết
    ctx.fillStyle = 'rgba(20, 10, 25, 0.28)';
    ctx.beginPath();
    ctx.ellipse(g.cx, snowY - 8 * g.u, g.half * 0.96, 17 * g.u, 0, 0, TAU);
    ctx.fill();

    // Thân cây trụ tròn đổ bóng
    const tw = g.half * 0.12;
    const tg = ctx.createLinearGradient(g.cx - tw, 0, g.cx + tw, 0);
    tg.addColorStop(0, '#2e160c');
    tg.addColorStop(0.45, '#704124');
    tg.addColorStop(1, '#3b1e10');
    ctx.fillStyle = tg;
    ctx.beginPath();
    ctx.moveTo(g.cx - tw * 0.9, g.base - 10 * g.u);
    ctx.lineTo(g.cx + tw * 0.9, g.base - 10 * g.u);
    ctx.lineTo(g.cx + tw * 1.25, snowY);
    ctx.lineTo(g.cx - tw * 1.25, snowY);
    ctx.closePath();
    ctx.fill();

    // 6 tầng tán thông uốn lượn khối nón 3D + viền tuyết nhẹ
    const sway = Math.sin(angle) * 7 * g.u;
    for (let idx = TREE_TIERS.length - 1; idx >= 0; idx--) {
        const [a, b] = TREE_TIERS[idx];
        const yTop = g.top + g.h * a;
        const yBot = g.top + g.h * b;
        const w = g.half * b;
        const lobes = 5 + idx;
        const xShift = sway * b;

        const traceTier = () => {
            ctx.beginPath();
            ctx.moveTo(g.cx + xShift * 0.4, yTop);
            ctx.quadraticCurveTo(g.cx + w * 0.55, yTop + (yBot - yTop) * 0.45, g.cx + w + xShift, yBot);
            for (let i = lobes; i > 0; i--) {
                const x1 = g.cx - w + ((2 * w) * i) / lobes + xShift;
                const x0 = g.cx - w + ((2 * w) * (i - 1)) / lobes + xShift;
                const xm = (x0 + x1) / 2;
                const arcSag = (1 - Math.abs(xm - g.cx) / Math.max(1, w)) * 10 * g.u;
                ctx.quadraticCurveTo(xm, yBot + 11 * g.u + arcSag, x0, yBot + arcSag * 0.55);
            }
            ctx.quadraticCurveTo(g.cx - w * 0.55, yTop + (yBot - yTop) * 0.45, g.cx + xShift * 0.4, yTop);
            ctx.closePath();
        };

        // Đổ bóng tầng trên lên tầng dưới
        const cg = ctx.createLinearGradient(g.cx - w, yTop, g.cx + w, yBot);
        cg.addColorStop(0, '#3ca86a');
        cg.addColorStop(0.45, '#1e7448');
        cg.addColorStop(1, '#0b3821');
        traceTier();
        ctx.fillStyle = cg;
        ctx.fill();

        // Chiều sâu tối phía dưới mỗi tầng tán
        const ug = ctx.createLinearGradient(0, yTop, 0, yBot + 10 * g.u);
        ug.addColorStop(0, 'rgba(5, 22, 14, 0.38)');
        ug.addColorStop(0.4, 'rgba(5, 22, 14, 0)');
        ug.addColorStop(1, 'rgba(230, 244, 255, 0.22)');
        traceTier();
        ctx.fillStyle = ug;
        ctx.fill();
    }
}

function drawGroundReindeer(ctx, x, y, s, dir, scarfColor, rudolph) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s * dir, s);
    const breath = Math.sin(time * 2.1 + dir) * 1.4;
    const blink = Math.sin(time * 1.7 + dir * 2) > 0.96;

    // Bóng đổ trên tuyết
    ctx.fillStyle = 'rgba(20, 15, 30, 0.28)';
    ctx.beginPath();
    ctx.ellipse(0, 16, 36, 9, 0, 0, TAU);
    ctx.fill();

    // Chân gập nằm nghỉ
    ctx.fillStyle = '#5c3018';
    ctx.beginPath();
    ctx.ellipse(-15, 11, 12, 5, 0, 0, TAU);
    ctx.ellipse(18, 12, 13, 5, 0, 0, TAU);
    ctx.fill();

    // Thân tuần lộc có khối
    const bg = ctx.createRadialGradient(-4, -4 + breath, 4, 0, 2, 34);
    bg.addColorStop(0, '#a86538');
    bg.addColorStop(0.7, '#7d4623');
    bg.addColorStop(1, '#4f2912');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.ellipse(-2, 0 + breath * 0.5, 28, 16, -0.05, 0, TAU);
    ctx.fill();

    // Đuôi trắng nhỏ & bụng kem
    circle(ctx, -29, -4 + breath * 0.5, 4.5, '#f6e6cf');
    ctx.fillStyle = '#f2dcc0';
    ctx.beginPath();
    ctx.ellipse(14, 1 + breath * 0.4, 11, 12, 0.2, 0, TAU);
    ctx.fill();

    // Cổ & đầu
    ctx.fillStyle = '#8b4e29';
    ctx.beginPath();
    ctx.moveTo(10, -2 + breath * 0.5);
    ctx.quadraticCurveTo(18, -22, 23, -27 + breath);
    ctx.lineTo(31, -24 + breath);
    ctx.quadraticCurveTo(28, -4, 22, 5 + breath * 0.4);
    ctx.closePath();
    ctx.fill();

    // Khăn/vòng cổ Giáng sinh + chuông vàng
    ctx.strokeStyle = scarfColor;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(13, -10 + breath * 0.6);
    ctx.quadraticCurveTo(21, -7 + breath * 0.6, 26, -12 + breath * 0.6);
    ctx.stroke();
    circle(ctx, 24, -4 + breath * 0.6, 3.5, '#ffd166');

    // Đầu & mõm
    ctx.fillStyle = '#995830';
    ctx.beginPath();
    ctx.ellipse(29, -27 + breath, 12, 8.5, 0.15, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#d9b08c';
    ctx.beginPath();
    ctx.ellipse(37, -25 + breath, 6, 5, 0.1, 0, TAU);
    ctx.fill();

    // Tai & gạc
    ctx.fillStyle = '#7d4623';
    ctx.beginPath();
    ctx.ellipse(20, -32 + breath, 6, 3, -0.5, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#d8b48a';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(24, -33 + breath);
    ctx.lineTo(18, -47 + breath);
    ctx.lineTo(12, -45 + breath);
    ctx.moveTo(18, -47 + breath);
    ctx.lineTo(22, -52 + breath);
    ctx.moveTo(27, -34 + breath);
    ctx.lineTo(25, -49 + breath);
    ctx.lineTo(31, -51 + breath);
    ctx.stroke();

    // Mắt & mũi
    if (blink) {
        ctx.strokeStyle = '#241008';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(28, -28 + breath);
        ctx.lineTo(32, -28 + breath);
        ctx.stroke();
    } else {
        circle(ctx, 30, -28.5 + breath, 2, '#1f0f09');
        circle(ctx, 30.7, -29.2 + breath, 0.7, '#fff');
    }
    if (rudolph) {
        glow(ctx, 42, -26 + breath, 10, '#ff4d4d', 0.85);
        circle(ctx, 42, -26 + breath, 3.2, '#ff3344');
    } else {
        circle(ctx, 42, -26 + breath, 2.7, '#3a1d12');
    }
    ctx.restore();
}

function drawLights(ctx, g) {
    if (lightT === null) return;
    const progress = Math.min(1, lightT / LIGHT_TIME);
    const n = 76, shown = Math.floor(n * progress);

    // Dây kim tuyến vàng mảnh quấn phía trước tán cây
    ctx.strokeStyle = 'rgba(245, 195, 91, 0.42)';
    ctx.lineWidth = Math.max(1.2, 2.2 * g.u);
    let penDown = false;
    ctx.beginPath();
    for (let i = 0; i < shown; i++) {
        const t = 0.96 - (i / n) * 0.86;
        const p = onTree(t, (i / n) * TAU * 5.2);
        if (p.z >= -0.05) {
            if (!penDown) { ctx.moveTo(p.x, p.y); penDown = true; }
            else ctx.lineTo(p.x, p.y);
        } else {
            penDown = false;
        }
    }
    ctx.stroke();

    for (let i = 0; i < shown; i++) {
        const t = 0.96 - (i / n) * 0.86;
        const p = onTree(t, (i / n) * TAU * 5.2);
        if (p.z < -0.1) continue;
        const depth = 0.75 + 0.25 * p.z;
        glow(ctx, p.x, p.y, (11 * g.u + 3) * depth, WARM[i % 3], 0.65 + 0.35 * Math.sin(time * 4 + i));
    }
}

// ---------- Finale: Ông già Noel & xe tuần lộc rõ nét ----------
function drawSleigh(ctx, x, y, s, dir) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s * dir, s);

    // Hào quang ấm làm nổi bật Ông già Noel trên nền đêm
    glow(ctx, -20, -14, 72, '#ffd166', 0.28);

    // Túi quà đầy ắp phía sau xe
    circle(ctx, -64, -14, 15, '#7f3f1d');
    ctx.fillStyle = '#2ec4b6';
    ctx.fillRect(-72, -32, 11, 11);
    ctx.fillStyle = '#f5c35b';
    ctx.fillRect(-60, -35, 10, 12);

    // Ông già Noel (áo đỏ, viền lông trắng, râu trắng, mặt hồng, mũ đỏ)
    ctx.fillStyle = '#d62f3f';
    ctx.beginPath();
    ctx.ellipse(-42, -14, 14, 16, 0, 0, TAU);
    ctx.fill();
    // Đai lưng đen & khóa vàng
    ctx.fillStyle = '#1d1418';
    ctx.fillRect(-55, -13, 26, 5);
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(-40, -14, 6, 7);
    // Viền lông trắng dọc áo
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-35, -24, 5, 18);

    // Đầu, râu trắng & khuôn mặt
    circle(ctx, -40, -33, 9, '#ffd6ba');
    circle(ctx, -37, -34, 1.5, '#1d1418');
    circle(ctx, -34, -31, 2.2, '#ff8585');
    // Bộ râu trắng dày
    circle(ctx, -36, -26, 7, '#ffffff');
    circle(ctx, -42, -25, 6, '#ffffff');
    circle(ctx, -32, -28, 4.5, '#ffffff');
    // Mũ Ông già Noel + chóp bông trắng
    poly(ctx, [[-50, -37], [-32, -39], [-58, -50]], '#d62f3f');
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(-41, -38, 10, 3.5, -0.1, 0, TAU);
    ctx.fill();
    circle(ctx, -59, -50, 4, '#ffffff');

    // Tay vẫy & cầm dây cương
    ctx.strokeStyle = '#d62f3f';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-34, -20);
    ctx.lineTo(-20, -28);
    ctx.stroke();
    circle(ctx, -19, -29, 4, '#ffffff');

    // Thân xe trượt tuyết đỏ viền vàng
    const slg = ctx.createLinearGradient(-75, -12, -10, 14);
    slg.addColorStop(0, '#c1121f');
    slg.addColorStop(1, '#780000');
    ctx.fillStyle = slg;
    ctx.beginPath();
    ctx.moveTo(-78, -14);
    ctx.quadraticCurveTo(-72, 13, -55, 13);
    ctx.lineTo(-16, 13);
    ctx.quadraticCurveTo(-4, 6, -12, -6);
    ctx.quadraticCurveTo(-22, 0, -45, 0);
    ctx.quadraticCurveTo(-66, -2, -78, -14);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Thanh trượt tuyết cong màu vàng
    ctx.strokeStyle = '#f5c35b';
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(-82, 20);
    ctx.lineTo(-14, 20);
    ctx.quadraticCurveTo(0, 20, 4, 8);
    ctx.moveTo(-60, 13);
    ctx.lineTo(-62, 20);
    ctx.moveTo(-26, 13);
    ctx.lineTo(-24, 20);
    ctx.stroke();

    // 3 tuần lộc kéo xe rõ dáng + dây cương vàng
    for (let i = 0; i < 3; i++) {
        const rx = 26 + i * 44, gallop = Math.sin(time * 10 + i * 1.1) * 8;
        ctx.strokeStyle = 'rgba(255, 224, 138, 0.75)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-19, -29);
        ctx.lineTo(rx + 6, -4);
        ctx.stroke();

        // Chân phi nước đại
        ctx.strokeStyle = '#6b3b1e';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(rx + 8, 3);
        ctx.lineTo(rx + 18 + gallop, 17);
        ctx.moveTo(rx - 9, 3);
        ctx.lineTo(rx - 18 - gallop, 17);
        ctx.stroke();

        // Thân, cổ, đầu
        ctx.fillStyle = '#8b4e29';
        ctx.beginPath();
        ctx.ellipse(rx, 0, 16, 7.5, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#f2dcc0';
        ctx.beginPath();
        ctx.ellipse(rx + 10, -2, 6, 5, 0, 0, TAU);
        ctx.fill();
        poly(ctx, [[rx + 8, -4], [rx + 17, -19], [rx + 25, -17], [rx + 15, 2]], '#8b4e29');
        ctx.fillStyle = '#995830';
        ctx.beginPath();
        ctx.ellipse(rx + 21, -17, 7.5, 4.8, 0.15, 0, TAU);
        ctx.fill();

        // Gạc tuần lộc
        ctx.strokeStyle = '#e7c9a1';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(rx + 17, -20);
        ctx.lineTo(rx + 12, -31);
        ctx.lineTo(rx + 7, -29);
        ctx.moveTo(rx + 12, -31);
        ctx.lineTo(rx + 17, -34);
        ctx.stroke();
    }
    // Mũi đỏ phát sáng cho tuần lộc đầu đàn
    glow(ctx, 26 + 2 * 44 + 29, -17, 11, '#ff4d4d', 0.9);
    circle(ctx, 26 + 2 * 44 + 29, -17, 3.5, '#ff2e3b');
    ctx.restore();
}

function drawFinale(ctx, g, front) {
    if (finaleT === null) return;
    const a = (finaleT / FINALE_TIME) * TAU * 1.5 - Math.PI / 2;
    if ((Math.sin(a) >= 0) !== front) return;
    const rx = Math.min(W * 0.42, g.half * 2.15), ry = g.h * 0.18;
    const x = g.cx + Math.cos(a) * rx, y = g.top + g.h * 0.36 + Math.sin(a) * ry;
    const s = (0.85 + 0.25 * Math.sin(a)) * Math.max(0.68, g.u);
    const dir = Math.sin(a) > 0 ? -1 : 1;
    for (let i = 0; i < 8; i++) glow(ctx, x - dir * (82 + i * 14) * s, y + rand(-6, 6), 9 * s, '#ffd166', 1 - i / 8);
    drawSleigh(ctx, x, y, s, dir);
}

function drawCursor(ctx, r) {
    if (!showCursor || activeGesture === 'FIST') return;
    const x = pointer.x * W, y = pointer.y * H;
    const rad = Math.max(10, r * 0.9);
    const color = activeGesture === 'THREE' ? '#ff6b6b'
        : activeGesture === 'TWO' ? '#fff3dc'
            : '#f5c35b';
    glow(ctx, x, y, rad * 1.6, color, 0.45);
    ctx.strokeStyle = color;
    ctx.lineWidth = activeGesture === 'THREE' ? 2.5 : 1.8;
    ctx.beginPath();
    ctx.arc(x, y, activeGesture === 'THREE' ? rad * 0.72 : rad, 0, TAU);
    ctx.stroke();
    circle(ctx, x, y, 2.8, '#fff');
}

function easeOutBack(x) {
    const c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * ((x - 1) ** 3) + c1 * ((x - 1) ** 2);
}

// ---------- Nền bầu trời, cực quang, trăng, bokeh & đồi tuyết parallax (cache offscreen) ----------
const bgCache = { w: 0, h: 0, sky: null, far: null, mid: null };

function ensureBgCache(w, h) {
    if (bgCache.w === w && bgCache.h === h && bgCache.sky) return bgCache;
    bgCache.w = w;
    bgCache.h = h;
    const u = Math.min(w, h) / 700;

    // 1. Trăng & cực quang (nền trong suốt để vẫn ghép được webcam)
    const sky = document.createElement('canvas');
    sky.width = w;
    sky.height = Math.max(1, Math.round(h * 0.62));
    const sc = sky.getContext('2d');

    // Dải cực quang mờ (ngọc lục bảo -> vàng ấm -> tím nhẹ)
    const auroraBands = [
        { y: sky.height * 0.24, amp: 24 * u, colors: ['rgba(46, 196, 182, 0)', 'rgba(46, 196, 182, 0.14)', 'rgba(245, 195, 91, 0.1)', 'rgba(199, 125, 255, 0)'] },
        { y: sky.height * 0.34, amp: 18 * u, colors: ['rgba(245, 195, 91, 0)', 'rgba(63, 191, 127, 0.11)', 'rgba(245, 195, 91, 0.09)', 'rgba(46, 196, 182, 0)'] },
    ];
    for (let b = 0; b < auroraBands.length; b++) {
        const band = auroraBands[b];
        const ag = sc.createLinearGradient(0, band.y - 60 * u, w, band.y + 50 * u);
        band.colors.forEach((col, idx) => ag.addColorStop(idx / (band.colors.length - 1), col));
        sc.fillStyle = ag;
        sc.beginPath();
        sc.moveTo(0, band.y + 45 * u);
        for (let x = 0; x <= w; x += Math.max(24, w / 20)) {
            const wave = Math.sin((x / w) * TAU * 1.4 + b * 1.6) * band.amp;
            sc.lineTo(x, band.y - 38 * u + wave);
        }
        for (let x = w; x >= 0; x -= Math.max(24, w / 20)) {
            const wave = Math.sin((x / w) * TAU * 1.4 + b * 1.6 + 0.5) * band.amp;
            sc.lineTo(x, band.y + 48 * u + wave);
        }
        sc.closePath();
        sc.fill();
    }

    // Vầng trăng dịu ở góc trên trái (tránh khay đồ & khung cam)
    const mx = w * 0.19, my = h * 0.145, mr = Math.max(15, 24 * u);
    const mh = sc.createRadialGradient(mx, my, mr * 0.4, mx, my, mr * 4.5);
    mh.addColorStop(0, 'rgba(255, 243, 210, 0.42)');
    mh.addColorStop(0.4, 'rgba(245, 195, 91, 0.12)');
    mh.addColorStop(1, 'rgba(245, 195, 91, 0)');
    sc.fillStyle = mh;
    sc.beginPath();
    sc.arc(mx, my, mr * 4.5, 0, TAU);
    sc.fill();

    const mg = sc.createRadialGradient(mx - mr * 0.25, my - mr * 0.25, mr * 0.1, mx, my, mr);
    mg.addColorStop(0, '#fffdf5');
    mg.addColorStop(0.75, '#f9e3ad');
    mg.addColorStop(1, '#e7c272');
    sc.fillStyle = mg;
    sc.beginPath();
    sc.arc(mx, my, mr, 0, TAU);
    sc.fill();
    // Vết bóng nhẹ trên mặt trăng cho tự nhiên
    sc.fillStyle = 'rgba(180, 130, 70, 0.12)';
    sc.beginPath(); sc.arc(mx + mr * 0.28, my - mr * 0.12, mr * 0.24, 0, TAU); sc.fill();
    sc.beginPath(); sc.arc(mx - mr * 0.18, my + mr * 0.3, mr * 0.16, 0, TAU); sc.fill();
    bgCache.sky = sky;

    // 2. Lớp đồi xa + rừng thông silhouette (dư biên 240px để trượt parallax)
    const pad = 120, fw = w + pad * 2, fh = Math.max(120, Math.round(h * 0.38));
    const far = document.createElement('canvas');
    far.width = fw; far.height = fh;
    const fc = far.getContext('2d');
    const ridgeY = (x) => fh * 0.38 + Math.sin((x / fw) * TAU * 1.6) * (16 * u) + Math.cos((x / fw) * TAU * 3) * (7 * u);

    // Hàng cây thông xa mờ trên đỉnh đồi
    const treeCount = Math.max(14, Math.round(fw / (46 * Math.max(0.7, u))));
    for (let i = 0; i < treeCount; i++) {
        const tx = (i + 0.5) * (fw / treeCount) + Math.sin(i * 3.1) * 10;
        const ty = ridgeY(tx) + 6 * u;
        const th = (24 + ((i * 17) % 22)) * Math.max(0.7, u);
        const tw = th * 0.42;
        fc.fillStyle = i % 2 ? 'rgba(26, 12, 24, 0.72)' : 'rgba(19, 28, 30, 0.65)';
        fc.beginPath();
        fc.moveTo(tx, ty - th);
        fc.lineTo(tx + tw, ty);
        fc.lineTo(tx - tw, ty);
        fc.closePath();
        fc.fill();
    }

    const fg = fc.createLinearGradient(0, fh * 0.25, 0, fh);
    fg.addColorStop(0, '#36172a');
    fg.addColorStop(0.45, '#251020');
    fg.addColorStop(1, '#180915');
    fc.fillStyle = fg;
    fc.beginPath();
    fc.moveTo(0, fh);
    for (let x = 0; x <= fw; x += 24) fc.lineTo(x, ridgeY(x));
    fc.lineTo(fw, fh);
    fc.closePath();
    fc.fill();

    // Viền sương trăng mảnh dọc sống đồi
    fc.strokeStyle = 'rgba(220, 236, 255, 0.16)';
    fc.lineWidth = 1.5;
    fc.beginPath();
    for (let x = 0; x <= fw; x += 24) {
        if (x === 0) fc.moveTo(x, ridgeY(x));
        else fc.lineTo(x, ridgeY(x));
    }
    fc.stroke();
    bgCache.far = far;

    // 3. Lớp đồi tuyết cận cảnh ở chân màn hình
    const mid = document.createElement('canvas');
    mid.width = fw; mid.height = fh;
    const mc = mid.getContext('2d');
    const midY = (x) => fh * 0.56 + Math.cos((x / fw) * TAU * 1.2 + 0.8) * (18 * u);
    const mg2 = mc.createLinearGradient(0, fh * 0.44, 0, fh);
    mg2.addColorStop(0, 'rgba(232, 243, 255, 0.88)');
    mg2.addColorStop(0.35, 'rgba(176, 200, 226, 0.82)');
    mg2.addColorStop(1, 'rgba(84, 96, 128, 0.92)');
    mc.fillStyle = mg2;
    mc.beginPath();
    mc.moveTo(0, fh);
    for (let x = 0; x <= fw; x += 24) mc.lineTo(x, midY(x));
    mc.lineTo(fw, fh);
    mc.closePath();
    mc.fill();
    bgCache.mid = mid;

    return bgCache;
}

function drawBackdrop(ctx, g) {
    const bg = ensureBgCache(W, H);
    const u = g.u;

    // Sao nhấp nháy trên bầu trời
    for (const s of STARS) {
        const a = 0.2 + 0.8 * (0.5 + 0.5 * Math.sin(time * s.speed + s.phase));
        const sx = s.x * W, sy = s.y * H;
        ctx.globalAlpha = a * 0.85;
        circle(ctx, sx, sy, s.r, '#fff8e1');
        if (s.sparkle && a > 0.72) {
            ctx.strokeStyle = 'rgba(255, 248, 225, 0.65)';
            ctx.lineWidth = 1;
            const d = s.r * 3.2;
            ctx.beginPath();
            ctx.moveTo(sx - d, sy); ctx.lineTo(sx + d, sy);
            ctx.moveTo(sx, sy - d); ctx.lineTo(sx, sy + d);
            ctx.stroke();
        }
    }
    ctx.globalAlpha = 1;

    // Trăng & cực quang lung linh nhẹ
    ctx.globalAlpha = 0.9 + 0.1 * Math.sin(time * 0.7);
    ctx.drawImage(bg.sky, 0, 0);
    ctx.globalAlpha = 1;

    // Bokeh đèn Giáng sinh ấm ở 2 bên hậu cảnh
    ctx.globalCompositeOperation = 'lighter';
    for (const b of BOKEH) {
        const bx = ((b.x + Math.sin(time * 0.25 + b.phase) * 0.015 + time * b.vx + 1) % 1) * W;
        const by = b.y * H + Math.cos(time * 0.35 + b.phase) * 8 * u;
        const pulse = b.alpha * (0.75 + 0.25 * Math.sin(time * 1.1 + b.phase));
        glow(ctx, bx, by, b.r * Math.max(0.75, u), b.color, pulse);
    }
    ctx.globalCompositeOperation = 'source-over';

    // Đồi tuyết & rừng thông xa dịch chuyển parallax theo góc xoay cây
    const pxFar = Math.sin(angle * 0.45) * 45 * u;
    const pxMid = Math.sin(angle * 0.8) * 85 * u;
    const hillTop = H - bg.far.height;
    ctx.drawImage(bg.far, -120 - pxFar, hillTop);
    ctx.drawImage(bg.mid, -120 - pxMid, hillTop);

    // Đèn lồng Giáng sinh ấm bên sườn đồi phải (trên màn đủ rộng để không đụng tuần lộc)
    if (W >= 540) {
        const lx = W * 0.82 - pxMid * 0.85, ly = H * 0.825;
        const ls = Math.max(0.65, u * 0.95);
        glow(ctx, lx, ly - 32 * ls, 42 * ls, '#ffd166', 0.32 + 0.06 * Math.sin(time * 3.5));
        ctx.fillStyle = '#2d181a';
        ctx.fillRect(lx - 2 * ls, ly - 26 * ls, 4 * ls, 30 * ls);
        ctx.fillRect(lx - 7 * ls, ly - 40 * ls, 14 * ls, 3 * ls);
        ctx.fillStyle = '#ffe29a';
        ctx.fillRect(lx - 5 * ls, ly - 37 * ls, 10 * ls, 11 * ls);
        poly(ctx, [[lx - 8 * ls, ly - 40 * ls], [lx + 8 * ls, ly - 40 * ls], [lx, ly - 48 * ls]], '#2d181a');
    }
}

function drawCabin(ctx, x, y, s) {
    ctx.fillStyle = '#4a2418'; ctx.fillRect(x - 34 * s, y - 34 * s, 68 * s, 34 * s);
    ctx.fillStyle = '#5c1d22'; ctx.fillRect(x + 14 * s, y - 62 * s, 9 * s, 20 * s);
    poly(ctx, [[x - 44 * s, y - 32 * s], [x, y - 66 * s], [x + 44 * s, y - 32 * s]], '#eef4ff');
    glow(ctx, x, y - 16 * s, 55 * s, '#ffd166', 0.35);
    ctx.fillStyle = '#ffd166';
    for (const dx of [-24, 10]) ctx.fillRect(x + dx * s, y - 26 * s, 13 * s, 13 * s);
    for (let i = 0; i < 4; i++) { // khói
        const k = (time * 0.25 + i / 4) % 1;
        glow(ctx, x + 18 * s + Math.sin(k * 5) * 6 * s, y - 64 * s - k * 40 * s, (5 + k * 11) * s, '#cfd8ea', 0.35 * (1 - k));
    }
}

// Hộp quà dưới gốc kèm thiệp ghi tên tác giả
function drawSignature(ctx, g, r) {
    const x = g.cx - g.half * 0.18, y = g.base + 16 * g.u;
    ornament(ctx, { type: 'gift', color: ['#d62f3f', '#ffd166'] }, x, y, r * 1.9);
    ctx.save();
    ctx.translate(x + r * 3.6, y + r * 0.8);
    ctx.rotate(-0.08);
    ctx.font = `bold ${Math.max(11, r * 1.1)}px Georgia, serif`;
    const w = ctx.measureText(AUTHOR).width + 16, h = Math.max(20, r * 2);
    ctx.fillStyle = '#fff3dc';
    ctx.strokeStyle = '#f5c35b';
    ctx.lineWidth = 2;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.strokeRect(-w / 2, -h / 2, w, h);
    ctx.fillStyle = '#8c1c2b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(AUTHOR, 0, 1);
    ctx.restore();
}

export function render(ctx, width, height) {
    W = width;
    H = height;
    const g = tree(), r = 14 * g.u + 4;
    ctx.save();

    drawBackdrop(ctx, g);
    if (W >= 640) drawCabin(ctx, W * 0.27, H * 0.8, Math.max(0.6, g.u / zoom));
    drawFinale(ctx, g, false);

    if (hasTree) {
        const pop = treePopT === null ? 1 : easeOutBack(Math.min(1, treePopT));
        const snowAnchorY = g.base + 22 * g.u;

        ctx.save();
        ctx.translate(g.cx, snowAnchorY);
        ctx.scale(Math.max(0.01, pop), Math.max(0.01, pop));
        ctx.translate(-g.cx, -snowAnchorY);
        drawTree(ctx, g);

        // Ánh đèn cây hắt ấm xuống mặt tuyết khi đã thắp đèn
        if (lightT !== null) {
            const litAmt = Math.min(1, lightT / LIGHT_TIME);
            glow(ctx, g.cx, g.base + 14 * g.u, g.half * 1.15, '#ffd166', 0.18 * litAmt * (0.85 + 0.15 * Math.sin(time * 3)));
        }

        // 2 chú tuần lộc nằm nghỉ tách xa tán lá ở 2 bên đồi tuyết
        const rs = Math.max(0.56, g.u * 0.92);
        const deerPop = treePopT === null ? 1 : Math.max(0.01, easeOutBack(Math.min(1, Math.max(0, (treePopT - 0.15) / 0.85))));
        ctx.save();
        ctx.globalAlpha = Math.min(1, deerPop * 1.4);
        drawGroundReindeer(ctx, g.cx - g.half * 1.32, g.base + 24 * g.u, rs * Math.min(1.1, deerPop), 1, '#d62f3f', false);
        drawGroundReindeer(ctx, g.cx + g.half * 1.32, g.base + 26 * g.u, rs * 0.9 * Math.min(1.1, deerPop), -1, '#1b7f53', true);
        ctx.restore();

        for (const [t, n] of [[0.42, 16], [0.66, 24], [0.87, 32]]) { // dây kim tuyến võng
            for (let i = 0; i < n * 3; i++) {
                const p = onTree(t + 0.035 * Math.abs(Math.sin(i * Math.PI / 6)), (i / (n * 3)) * Math.PI * 2);
                if (p.z > 0.1) circle(ctx, p.x, p.y, (1.2 + p.z * 1.4) * g.u + 0.5, i % 2 ? '#f5c35b' : '#fff3dc');
            }
        }
        [[-0.72, 1.1, 0], [-0.45, 0.8, 1], [0.5, 0.95, 2], [0.76, 0.75, 3]].forEach(([dx, k, c]) =>
            ornament(ctx, { type: 'gift', color: PALETTES.gift[c % PALETTES.gift.length] }, g.cx + g.half * dx, g.base + 18 * g.u, r * 1.5 * k));
        drawSignature(ctx, g, r);
        drawLetter(ctx);
        for (const o of decor) {
            const p = onTree(o.t, o.theta);
            if (o.age >= FLY_TIME && p.z >= 0) ornament(ctx, o, p.x, p.y, r * (0.75 + 0.25 * p.z));
        }
        drawLights(ctx, g);

        if (hasTopStar) {
            glow(ctx, g.cx, g.top, 58 * g.u, '#ffd166', 0.85);
            star3D(ctx, g.cx, g.top, 23 * g.u + 4);
        }
        ctx.restore();
    } else {
        // Khi chưa bung lần đầu: chỉ hiện vòng sáng nhẹ gợi ý nơi cây thông sẽ xuất hiện
        const pulse = 0.22 + 0.1 * Math.sin(time * 2.4);
        glow(ctx, g.cx, g.base - g.h * 0.2, 110 * g.u, '#f5c35b', pulse);
    }

    drawFinale(ctx, g, true);

    // Đồ và sao đang bay lên
    for (const o of decor) {
        if (o.age <= 0 || o.age >= FLY_TIME) continue;
        const p = onTree(o.t, o.theta), k = ease(o.age / FLY_TIME);
        const x = o.fromX * W + (p.x - o.fromX * W) * k, y = o.fromY * H + (p.y - o.fromY * H) * k;
        glow(ctx, x, y, r * 2, '#ffd166', 0.45);
        ornament(ctx, o, x, y, r * (1.3 - 0.4 * k));
    }
    if (starT !== null && !hasTopStar) {
        const y = H * 1.05 + (g.top - H * 1.05) * ease(starT);
        glow(ctx, g.cx, y, 58 * g.u, '#ffd166', 0.85);
        star3D(ctx, g.cx, y, 23 * g.u + 4);
    }

    ctx.globalCompositeOperation = 'lighter';
    let orbs = 0;
    for (const p of particles) {
        if (p.kind === 'orb') orbs++;
        if (p.kind === 'flake') continue;
        glow(ctx, p.x, p.y, p.size * 3, p.color, Math.min(1, (p.life / p.max) * 1.5));
    }
    if (orbs && state === 'GATHER') glow(ctx, pointer.x * W, pointer.y * H, Math.min(90, orbs / 2) * g.u + 20, '#ffd166', 0.6);
    ctx.globalCompositeOperation = 'source-over';

    // Hạt bông tuyết xoay từ hiệu ứng nổ
    const sprite = getFlakeSprite();
    for (const p of particles) {
        if (p.kind !== 'flake') continue;
        ctx.save();
        ctx.globalAlpha = Math.min(1, (p.life / p.max) * 1.6);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.drawImage(sprite, -p.size, -p.size, p.size * 2, p.size * 2);
        ctx.restore();
    }

    if (hasTree && trayOn) { // khay đồ
        for (const spot of TRAY) {
            const p = traySpot(spot);
            circle(ctx, p.x, p.y, hitR() * 0.85, 'rgba(34, 6, 13, 0.6)');
            ctx.strokeStyle = '#f5c35b';
            ctx.lineWidth = activeGesture === 'PINCH' ? 3 : 1.5;
            ctx.stroke();
            ornament(ctx, { type: spot.type, color: colorOf(spot) }, p.x, p.y, r * 1.15);
        }
    }
    for (const f of falling) ornament(ctx, f, f.x, f.y, r);
    if (held) {
        glow(ctx, held.x, held.y, r * 2.4, '#ffd166', 0.6);
        ornament(ctx, held, held.x, held.y, r * 1.35);
    }
    drawCursor(ctx, r);
    const progress = letterHold || (lTime > 0 && lTime < 1 ? lTime : dwell / HOLD);
    if (progress > 0) { // vòng tiến độ
        ctx.strokeStyle = '#4ade80';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(pointer.x * W, pointer.y * H, hitR(), -Math.PI / 2, -Math.PI / 2 + TAU * progress);
        ctx.stroke();
    }

    // Tuyết rơi thường & bão tuyết khi BURST
    const activeFlakes = burstLeft ? SNOW_MAX : SNOW_BASE;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    for (let i = 0; i < activeFlakes; i++) {
        const s = snow[i];
        if (s.crystal) continue;
        const x = s.x * W, y = s.y * H;
        ctx.moveTo(x + s.r, y);
        ctx.arc(x, y, s.r, 0, TAU);
    }
    ctx.fill();

    for (let i = 0; i < activeFlakes; i++) {
        const s = snow[i];
        if (!s.crystal) continue;
        const sz = s.r * (burstLeft ? 3.8 : 3.0);
        ctx.save();
        ctx.globalAlpha = burstLeft ? 0.9 : 0.72;
        ctx.translate(s.x * W, s.y * H);
        ctx.rotate(s.rot);
        ctx.drawImage(sprite, -sz, -sz, sz * 2, sz * 2);
        ctx.restore();
    }

    if (greetingLeft > 0) {
        ctx.globalAlpha = Math.min(1, greetingLeft, (GREETING_TIME - greetingLeft) * 2);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `italic bold ${Math.min(W * 0.1, 84)}px Georgia, serif`;
        ctx.lineWidth = 8;
        ctx.strokeStyle = '#8c1c2b';
        ctx.strokeText('Merry Christmas', W / 2, H * 0.09);
        ctx.fillStyle = '#ffe8a3';
        ctx.fillText('Merry Christmas', W / 2, H * 0.09);
    }
    ctx.restore();
}
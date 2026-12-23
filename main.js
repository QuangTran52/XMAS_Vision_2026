// main.js: vòng lặp rAF, nối contract, khung camera PiP + skeleton, fallback chuột/touch, Snapshot, ?mock=1
import * as scene from './scene.js';
import * as audio from './audio.js';
import { initVinyl } from './vinyl.js';
initVinyl();

const MOCK = new URLSearchParams(location.search).get('mock') === '1';
const $ = (s) => document.querySelector(s);
const canvas = $('#stage'), ctx = canvas.getContext('2d'), video = $('#video');
const camBox = $('#camBox'), camOverlay = $('#camOverlay'), camState = $('#camState');
const octx = camOverlay?.getContext('2d');
const statusEl = $('#status');
const chips = [...document.querySelectorAll('.hud button')];
const finaleBtn = $('#btnFinale');
const setStatus = (t) => { statusEl.textContent = t; };

const HAND_CONNECTIONS = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16],
    [13, 17], [17, 18], [18, 19], [19, 20],
    [0, 17],
];

const vision = MOCK ? null : await import('./vision.js').catch((e) => {
    console.warn('Không tải được vision.js:', e);
    return null;
});

// ---------- Input ----------
const pointer = { x: 0.5, y: 0.5 };
let visionData = null, visionAt = 0, pendingDx = 0;
let visionSession = null, camSeq = 0;
let press = null;            // chuột/ngón đang giữ
let releaseUntil = 0;        // thời gian phát OPEN_PALM sau khi thả
let lastBurst = -Infinity;
let decorUntil = 0;          // nút Trang trí phát THREE trong chốc lát
let mockGesture = 'NONE';
let prevX = 0.5;
let mode = 'idle';           // idle | camera | manual

function fallbackGesture(now) {
    if (press) {
        if (!press.mode && now - press.t > 220) press.mode = 'FIST';
        return press.mode || 'NONE';
    }
    if (now < decorUntil) return 'THREE';
    return now < releaseUntil ? 'OPEN_PALM' : 'NONE';
}

function readInput(now) {
    let gesture = 'NONE', dx = 0, confidence = 0, showCursor = false;
    const userActive = Boolean(press || now < decorUntil || now < releaseUntil);

    if (mode === 'camera' && !userActive && visionData && now - visionAt < 500) {
        confidence = visionData.confidence ?? 0;
        gesture = confidence < 0.4 ? 'NONE' : visionData.gesture;
        Object.assign(pointer, visionData.pointer);
        dx = pendingDx;
        pendingDx = 0;
        showCursor = confidence >= 0.4;
    } else {
        if (userActive) pendingDx = 0;
        gesture = MOCK && !userActive ? mockGesture : fallbackGesture(now);
        dx = pointer.x - prevX;
        confidence = (userActive || MOCK) ? 1 : 0;
        showCursor = MOCK;
    }
    prevX = pointer.x;
    return {
        gesture,
        pointer: { ...pointer },
        dx,
        confidence,
        showCursor: showCursor && !shotRequested,
    };
}

function movePointer(e) {
    const r = canvas.getBoundingClientRect();
    pointer.x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    pointer.y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
}

canvas.addEventListener('pointerdown', (e) => {
    if (press || e.button > 0) return;
    canvas.setPointerCapture(e.pointerId);
    movePointer(e);
    prevX = pointer.x;
    const onItem = scene.hitTest?.(pointer.x, pointer.y);
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), mode: onItem ? 'PINCH' : null };
    releaseUntil = decorUntil = 0;
});

canvas.addEventListener('pointermove', (e) => {
    if (press && e.pointerId !== press.id) return;
    if (!press && !MOCK) return;
    movePointer(e);
    if (press && !press.mode) {
        const mx = Math.abs(e.clientX - press.x), my = Math.abs(e.clientY - press.y);
        if (mx > 12 && mx > my) press.mode = 'POINT';
    }
});

function endPress(e) {
    if (!press || e.pointerId !== press.id) return;
    const now = performance.now();
    if (e.type === 'pointerup' && press.mode === 'FIST' && now - lastBurst > 1200) {
        lastBurst = now;
        releaseUntil = now + 300;
    }
    press = null;
}
canvas.addEventListener('pointerup', endPress);

// Zoom bằng con lăn chuột hoặc chụm/mở 2 ngón trên màn cảm ứng
canvas.addEventListener('wheel', (e) => { e.preventDefault(); scene.zoomBy?.(Math.exp(-e.deltaY * 0.001)); }, { passive: false });
let gap = 0;
canvas.addEventListener('touchmove', (e) => {
    if (e.touches.length !== 2) return;
    press = null;
    const [a, b] = e.touches, d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    if (gap) scene.zoomBy?.(d / gap);
    gap = d;
});
canvas.addEventListener('touchend', () => { gap = 0; });
canvas.addEventListener('pointercancel', endPress);

// ---------- Khung camera PiP & track bàn tay (không hiển thị tên cử chỉ) ----------
function drawCamOverlay(now) {
    if (!camBox || camBox.hidden || !octx) return;
    if (video.videoWidth > 0 && video.videoHeight > 0) {
        camBox.style.aspectRatio = `${video.videoWidth} / ${video.videoHeight}`;
    }
    const cw = Math.max(1, camBox.clientWidth || 240);
    const ch = Math.max(1, camBox.clientHeight || 180);
    const bw = Math.round(cw * dpr), bh = Math.round(ch * dpr);
    if (camOverlay.width !== bw || camOverlay.height !== bh) {
        camOverlay.width = bw;
        camOverlay.height = bh;
    }
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    octx.clearRect(0, 0, cw, ch);

    // Khung nét đứt vùng thao tác thoải mái (đệm 12% để kéo không out khung)
    const pad = 0.12;
    octx.save();
    octx.strokeStyle = 'rgba(255, 243, 220, 0.24)';
    octx.lineWidth = 1;
    octx.setLineDash([4, 4]);
    octx.strokeRect(cw * pad, ch * pad, cw * (1 - 2 * pad), ch * (1 - 2 * pad));
    octx.restore();

    const active = visionData && now - visionAt < 500 && visionData.landmarks?.length >= 21;
    if (!active) {
        camBox.classList.remove('in-frame', 'near-edge');
        if (camState) camState.textContent = 'Ngoài khung';
        return;
    }

    const lm = visionData.landmarks;
    const nearEdge = Boolean(visionData.nearEdge);
    camBox.classList.toggle('in-frame', !nearEdge);
    camBox.classList.toggle('near-edge', nearEdge);
    if (camState) camState.textContent = nearEdge ? 'Sát mép khung' : 'Trong khung';

    octx.strokeStyle = nearEdge ? '#f5c35b' : '#4ade80';
    octx.lineWidth = 2;
    octx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
        octx.moveTo(lm[a].x * cw, lm[a].y * ch);
        octx.lineTo(lm[b].x * cw, lm[b].y * ch);
    }
    octx.stroke();

    for (let i = 0; i < lm.length; i++) {
        const isTip = i % 4 === 0 && i > 0;
        octx.fillStyle = isTip ? '#ff6b6b' : '#fff3dc';
        octx.beginPath();
        octx.arc(lm[i].x * cw, lm[i].y * ch, isTip ? 3.8 : 2.3, 0, Math.PI * 2);
        octx.fill();
    }
}

// ---------- HUD & nút ----------
$('#btnFinale').onclick = () => scene.triggerFinale();

let soundOn = false;
$('#btnAudio').onclick = async (e) => {
    soundOn = !soundOn;
    await audio.setEnabled(soundOn);
    e.currentTarget.textContent = soundOn ? '🔊' : '🔇';
    e.currentTarget.setAttribute('aria-pressed', String(soundOn));
};

const CAMERA_TIPS = {
    FIST: '✊ Nắm tay để gom hạt thành quả cầu sáng.',
    OPEN_PALM: '✋ Xoè 5 ngón để bung pháo hoa & bông tuyết.',
    PINCH: '👌 Chạm ngón cái với trỏ trên món đồ ở khay, đưa lên cây rồi xòe tay để thả.',
    THREE: '🎁 Giơ trỏ + giữa + áp út để đồ tự bay lên cây.',
    TWO: '🎅 Giơ ✌️ (trỏ + giữa), giữ nửa giây để chạy Finale.',
    POINT: '☝️ Chỉ ngón trỏ và đưa ngang để xoay cây & thổi gió.',
};
const MANUAL_TIPS = {
    FIST: 'Giữ trên nền để gom hạt.',
    OPEN_PALM: 'Giữ trên nền rồi thả để bung pháo hoa & tuyết.',
    POINT: 'Kéo ngang trên nền để xoay & thổi gió.',
};

for (const chip of chips) {
    chip.onclick = () => {
        const g = chip.dataset.g;
        if (MOCK) {
            mockGesture = mockGesture === g ? 'NONE' : g;
            return;
        }
        if (g === 'THREE') {
            if (scene.getStats().hasTree) decorUntil = performance.now() + 300;
            else setStatus('Gom rồi bung để hiện cây trước đã nhé!');
            return;
        }
        if (mode === 'camera') {
            setStatus(CAMERA_TIPS[g]);
            return;
        }
        setStatus(MANUAL_TIPS[g]);
    };
}

if (MOCK) {
    const keys = { 0: 'NONE', 1: 'FIST', 2: 'OPEN_PALM', 3: 'THREE', 4: 'TWO', 5: 'POINT', 6: 'PINCH', 7: 'ZOOM' };
    addEventListener('keydown', (e) => { if (e.key in keys) mockGesture = keys[e.key]; });
}

// ---------- Âm thanh: chuyển cue từ scene -> audio ----------
let prevStats = scene.getStats(), lastTick = 0;
function syncAudio(now) {
    if (typeof scene.drainCues === 'function') {
        for (const cue of scene.drainCues()) audio.playCue(cue);
        return;
    }
    const s = scene.getStats(), changed = s.state !== prevStats.state;
    if (changed && prevStats.state === 'DECORATE') audio.playCue('drop');
    if (changed) {
        const cue = { BURST: 'burst', DECORATE: 'pickup', LIGHTING_UP: 'lightUp', FINALE: 'finale' }[s.state];
        if (cue) audio.playCue(cue);
    }
    if (s.state === 'GATHER' && now - lastTick > 220) { audio.playCue('gatherTick'); lastTick = now; }
    if (s.hasLitTree && !prevStats.hasLitTree) audio.playCue('starTop');
    prevStats = { ...s };
}

// ---------- Vòng lặp ----------
let W = 0, H = 0, dpr = 1;
function resize() {
    dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
}
addEventListener('resize', resize);
resize();

let last = performance.now(), shotRequested = false, shownGesture = '', treeWasReady = false;
function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const input = readInput(now);
    scene.update(dt, input);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    scene.render(ctx, W, H);
    drawCamOverlay(now);
    syncAudio(now);

    const stats = scene.getStats();
    statusEl.classList.toggle('quiet', Boolean(stats.isGreeting));
    if (stats.hasTree && !treeWasReady) {
        treeWasReady = true;
        setStatus('🎄 Cây thông đã hiện! Giơ 3 ngón để trang trí.');
    }

    if (input.gesture !== shownGesture) {
        shownGesture = input.gesture;
        chips.forEach((c) => c.classList.toggle('active', c.dataset.g === shownGesture));
        finaleBtn.classList.toggle('active', shownGesture === 'TWO');
        if (mode === 'camera' && visionAt) {
            setStatus(shownGesture === 'NONE' && !stats.hasTree
                ? '✊ Nắm tay tụ lực rồi ✋ xoè tay bung để hiện cây thông!'
                : GESTURE_TEXT[shownGesture]);
        }
    }
    if (shotRequested) { shotRequested = false; takeSnapshot(); }
    requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------- Snapshot ----------
const shot = document.createElement('canvas'), layer = document.createElement('canvas'), cam = document.createElement('canvas');
const dialog = $('#preview'), withCam = $('#withCam');

function takeSnapshot() {
    layer.width = shot.width = cam.width = canvas.width;
    layer.height = shot.height = cam.height = canvas.height;
    layer.getContext('2d').drawImage(canvas, 0, 0);
    const hasCam = mode === 'camera' && Boolean(video.srcObject) && video.videoWidth > 0;
    if (hasCam) {
        const c = cam.getContext('2d');
        const k = Math.max(cam.width / video.videoWidth, cam.height / video.videoHeight);
        const w = video.videoWidth * k, h = video.videoHeight * k;
        c.translate(cam.width, 0); c.scale(-1, 1);
        c.drawImage(video, (cam.width - w) / 2, (cam.height - h) / 2, w, h);
    }
    withCam.parentElement.hidden = !hasCam;
    withCam.checked = false;
    compose();
    dialog.showModal();
}

function compose() {
    const c = shot.getContext('2d'), w = shot.width, h = shot.height;
    const bg = c.createRadialGradient(w * 0.5, h * 0.38, 0, w * 0.5, h * 0.38, Math.hypot(w, h) * 0.65);
    bg.addColorStop(0, '#5c1024'); bg.addColorStop(0.58, '#270713'); bg.addColorStop(1, '#13040b');
    c.globalAlpha = 1; c.fillStyle = bg; c.fillRect(0, 0, w, h);
    if (withCam.checked) { c.globalAlpha = 0.45; c.drawImage(cam, 0, 0); c.globalAlpha = 1; }
    c.drawImage(layer, 0, 0);
    const size = Math.round(Math.min(w / 9, h / 10));
    c.font = `700 ${size}px "Mountains of Christmas", Georgia, serif`;
    c.textAlign = 'center';
    c.lineWidth = size / 8; c.strokeStyle = '#22060d'; c.fillStyle = '#f5c35b';
    c.strokeText('Merry Christmas', w / 2, h - size * 0.7);
    c.fillText('Merry Christmas', w / 2, h - size * 0.7);
    $('#shot').src = $('#download').href = shot.toDataURL('image/png');
}
$('#btnSnap').onclick = () => { shotRequested = true; };
withCam.onchange = compose;
$('#btnClose').onclick = () => dialog.close();

// ---------- Khởi động & chế độ ----------
const GESTURE_TEXT = {
    NONE: 'Đưa tay vào khung hình', FIST: '✊ Đang gom', OPEN_PALM: '✋ Bung!',
    ZOOM: '🤙 Đang zoom: đưa tay lên/xuống', PINCH: '👌 Đang gắn đồ', THREE: '🎁 Đang trang trí', TWO: '🎅 Finale!', POINT: '☝️ Đang xoay',
};
const FAIL_TEXT = {
    denied: 'Bạn đã từ chối camera — đang dùng bấm tay.',
    'no-camera': 'Không tìm thấy camera — đang dùng bấm tay.',
    unsupported: 'Cần HTTPS hoặc localhost để mở camera — đang dùng bấm tay.',
    'model-error': 'Không tải được mô hình AI — đang dùng bấm tay.',
    'camera-ended': 'Camera đã ngắt kết nối — đang dùng bấm tay.',
    'camera-error': 'Không mở được camera — đang dùng bấm tay.',
};

function stopCamera() {
    camSeq++;
    visionSession?.stop?.();
    visionSession = null;
    visionData = null;
    visionAt = 0;
    pendingDx = 0;
}

function setMode(next) {
    if (next === 'manual') stopCamera();
    mode = next;
    const isCam = mode === 'camera';
    if (camBox) camBox.hidden = !isCam;
    document.body?.classList?.toggle('has-cam', isCam);
    $('#dock').hidden = false;
    $('#btnMode').hidden = MOCK;
    $('#btnMode').textContent = isCam ? '🖐️ Bấm tay' : '📷 Camera';
    shownGesture = '';
    chips.forEach((c) => c.classList.remove('active'));
    if (!isCam) {
        const hasTree = scene.getStats().hasTree;
        setStatus(MOCK
            ? (hasTree ? 'Mock: phím 1–5 hoặc bấm icon, 0 để dừng.' : 'Mock: phím 1 (✊ tụ lực) rồi 2 (✋ bung) để hiện cây thông!')
            : (hasTree ? 'Giữ để gom, thả để bung, kéo ngang để xoay.' : 'Giữ chuột/chạm để tụ lực rồi thả để bung ra cây thông!'));
    } else {
        startCamera();
    }
}

function cameraFailed(reason, err) {
    if (err) console.warn('[camera]', reason, err);
    setMode('manual');
    setStatus(FAIL_TEXT[reason] || FAIL_TEXT['camera-error']);
}

async function startCamera() {
    if (visionSession) return setStatus('Đưa tay vào khung hình');
    if (!vision?.initVision || !navigator.mediaDevices?.getUserMedia) {
        return cameraFailed('unsupported');
    }
    const seq = ++camSeq;
    setStatus('Đang mở camera…');
    const res = await vision.initVision(video, (data) => {
        if (seq !== camSeq || mode !== 'camera') return;
        if (!visionAt) setStatus(scene.getStats().hasTree ? 'Camera đã bật. Đưa tay vào khung hình.' : 'Camera đã bật — ✊ tụ lực rồi ✋ bung để hiện cây thông!');
        pendingDx += data.dx || 0;
        visionData = data;
        visionAt = performance.now();
    });
    if (seq !== camSeq || mode !== 'camera') {
        res?.stop?.();
        return;
    }
    if (!res?.ok) return cameraFailed(res?.reason, res?.error);

    visionSession = res;
    const track = video.srcObject?.getVideoTracks?.()?.[0];
    track?.addEventListener('ended', () => {
        if (mode === 'camera' && visionSession === res) {
            cameraFailed('camera-ended');
        }
    }, { once: true });
}

$('#btnStart').onclick = () => {
    $('#intro').hidden = true;
    $('#status').hidden = $('#btnSnap').hidden = false;
    setMode(MOCK ? 'manual' : 'camera');
};
$('#btnMode').onclick = () => setMode(mode === 'manual' ? 'camera' : 'manual');
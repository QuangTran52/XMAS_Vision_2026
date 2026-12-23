/**
 * vision.js — MediaPipe Hand Landmarker + nhận diện cử chỉ (XMAS HAND MAGIC)
 *
 * Contract:  initVision(videoEl, onFrame)
 * Payload:   { gesture, pointer: { x, y }, dx, confidence, landmarks?, nearEdge? }
 *   gesture    'NONE' | 'FIST' | 'OPEN_PALM' | 'POINT' | 'THREE' | 'TWO' | 'PINCH' | 'ZOOM' (đã debounce)
 *   pointer    0..1 theo vùng điều khiển thoải mái (x đã mirror)
 *   dx         độ dịch ngang của lòng bàn tay (đã mirror) so với frame camera trước
 *   confidence điểm handedness của MediaPipe, 0 khi không thấy tay
 */

const MP_VERSION = '0.10.35';
const MP_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
const MODEL_URL =
    'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export const CONFIG = {
    pinch: true,           // nhận cử chỉ 👌 (main.js tắt khi không tự trang trí)
    debounceMs: 250,
    burstCooldownMs: 1200,
    twoHoldMs: 500,        // ✌️ giữ lâu hơn để không nhầm lúc đang đổi từ 1 sang 3 ngón
    // Mọi ngưỡng đều là tỉ lệ so với palmSize, không dùng pixel.
    pinchEnter: 0.35,      // 👌 cái chạm trỏ (theo palmSize)
    pinchExit: 0.6,        // tách xa hơn mức này mới thả
    extendRatio: 1.15,     // dist(cổ tay, đầu ngón) / dist(cổ tay, khớp PIP)
    fistReach: 1.2,        // đầu ngón trỏ cách cổ tay dưới mức này mới xét nắm tay
    pointerSmoothing: 0.52, // 0 = đứng yên, 1 = không làm mượt
    framePadding: 0.12,    // đệm mép cam 12% để kéo chạm mép canvas mà tay không bị out khung
};

const WRIST = 0, INDEX_TIP = 8, MIDDLE_MCP = 9;
const FINGERS = [[6, 8], [10, 12], [14, 16], [18, 20]]; // [PIP, TIP]: trỏ, giữa, áp út, út
const PALM_POINTS = [0, 5, 9, 13, 17];

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const remapPad = (v, pad = CONFIG.framePadding) => clamp01((v - pad) / (1 - 2 * pad));

export function palmSize(lm) {
    return dist(lm[WRIST], lm[MIDDLE_MCP]);
}

/**
 * Phân loại một bàn tay (21 landmark, cùng đơn vị trên cả 3 trục).
 * FIST, POINT (trỏ), THREE (trỏ+giữa+áp út), TWO (trỏ+giữa), OPEN_PALM (xòe tay),
 * PINCH (👌, chỉ khi CONFIG.pinch bật), ZOOM (🤙 cái+út).
 */
export function detectGesture(lm, wasPinching = false) {
    const size = lm && lm.length >= 21 ? palmSize(lm) : 0;
    if (!size) return 'NONE';
    const [index, middle, ring, pinky] = FINGERS.map(
        ([pip, tip]) => dist(lm[WRIST], lm[tip]) > dist(lm[WRIST], lm[pip]) * CONFIG.extendRatio
    );
    // 👌 xét trước; giữa + áp út phải duỗi để không lẫn với nắm tay
    const limit = wasPinching ? CONFIG.pinchExit : CONFIG.pinchEnter;
    if (CONFIG.pinch && middle && ring && dist(lm[4], lm[INDEX_TIP]) / size < limit) return 'PINCH';
    // 🤙 cái + út = zoom
    if (!index && !middle && !ring && pinky && dist(lm[4], lm[5]) / size > 0.6) return 'ZOOM';
    if (!index && !middle && !ring && !pinky) {
        return dist(lm[WRIST], lm[INDEX_TIP]) / size < CONFIG.fistReach ? 'FIST' : 'NONE';
    }
    if (index && !middle && !ring && !pinky) return 'POINT';
    if (index && middle && ring && !pinky) return 'THREE';
    if (index && middle && !ring && !pinky) return 'TWO';
    if (index && middle && ring && pinky) return 'OPEN_PALM';
    return 'NONE';
}

/**
 * Debounce + cooldown. Trả về update(rawGesture, nowMs) -> gesture ổn định.
 */
export function createStabilizer({ debounceMs, burstCooldownMs } = CONFIG) {
    let stable = 'NONE';
    let candidate = 'NONE';
    let since = 0;
    let lastBurst = -Infinity;
    let lastPinch = -Infinity;

    return function update(raw, now) {
        if (stable === 'PINCH' || stable === 'ZOOM') lastPinch = now;
        if (raw !== candidate) {
            candidate = raw;
            since = now;
        }
        if (candidate !== stable && now - since >= (candidate === 'TWO' ? CONFIG.twoHoldMs : candidate === 'PINCH' ? 150 : debounceMs)) {
            if (candidate !== 'OPEN_PALM') {
                stable = candidate;
            } else if (now - lastBurst >= burstCooldownMs && now - lastPinch > 2500) {
                stable = candidate;
                lastBurst = now;
            } else {
                stable = 'NONE';
            }
        }
        return stable;
    };
}

/** Điểm điều khiển theo cử chỉ (toạ độ ảnh gốc, chưa mirror). */
function anchorPoint(lm, gesture) {
    if (gesture === 'PINCH') return { x: (lm[4].x + lm[INDEX_TIP].x) / 2, y: (lm[4].y + lm[INDEX_TIP].y) / 2 };
    if (gesture === 'POINT') return lm[INDEX_TIP];
    return palmCenter(lm);
}

function palmCenter(lm) {
    let x = 0, y = 0;
    for (const i of PALM_POINTS) { x += lm[i].x; y += lm[i].y; }
    return { x: x / PALM_POINTS.length, y: y / PALM_POINTS.length };
}

/** Biến kết quả HandLandmarker của từng frame thành payload theo contract. */
export function createFrameProcessor({ framePadding = CONFIG.framePadding } = {}) {
    const stabilize = createStabilizer();
    let pointer = { x: 0.5, y: 0.5 };
    let prevPalmX = null;
    let prevGesture = 'NONE';

    return function process(result, now, width = 1, height = 1) {
        const image = result?.landmarks?.[0];
        let raw = 'NONE';

        if (image) {
            const shape = result.worldLandmarks?.[0] ??
                image.map((p) => ({ x: p.x * width, y: p.y * height, z: (p.z || 0) * width }));
            raw = detectGesture(shape, prevGesture === 'PINCH');
        }

        const gesture = stabilize(raw, now);

        prevGesture = gesture;

        let dx = 0;
        let landmarks = null;
        let nearEdge = false;
        if (image) {
            const target = anchorPoint(image, gesture);
            const rawMirrorX = clamp01(1 - target.x);
            const rawY = clamp01(target.y);
            const tx = remapPad(rawMirrorX, framePadding);
            const ty = remapPad(rawY, framePadding);
            const a = prevPalmX === null ? 1 : CONFIG.pointerSmoothing;
            pointer = { x: pointer.x + (tx - pointer.x) * a, y: pointer.y + (ty - pointer.y) * a };

            const palm = palmCenter(image);
            const palmX = 1 - palm.x;
            if (prevPalmX !== null) dx = (palmX - prevPalmX) / (1 - 2 * framePadding);
            prevPalmX = palmX;

            landmarks = image.map((p) => {
                const mx = 1 - p.x;
                const my = p.y;
                if (mx < 0.04 || mx > 0.96 || my < 0.04 || my > 0.96) nearEdge = true;
                return { x: clamp01(mx), y: clamp01(my) };
            });
        } else {
            prevPalmX = null;
        }

        return {
            gesture,
            pointer: { ...pointer },
            dx,
            confidence: image ? result.handedness?.[0]?.[0]?.score ?? 0 : 0,
            landmarks,
            nearEdge,
        };
    };
}

async function createLandmarker() {
    const { FilesetResolver, HandLandmarker } = await import(`${MP_BASE}/vision_bundle.mjs`);
    const fileset = await FilesetResolver.forVisionTasks(`${MP_BASE}/wasm`);
    const create = (delegate) =>
        HandLandmarker.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: MODEL_URL, delegate },
            runningMode: 'VIDEO',
            numHands: 1,
            minHandDetectionConfidence: 0.6,
            minHandPresenceConfidence: 0.6,
            minTrackingConfidence: 0.5,
        });
    try {
        return await create('GPU');
    } catch (err) {
        console.warn('[vision] GPU không dùng được, chuyển sang CPU:', err);
        return create('CPU');
    }
}

export async function initVision(videoEl, onFrame) {
    let stream = null;
    let landmarker = null;
    let rafId = 0;
    let stopped = false;

    const release = () => {
        stopped = true;
        if (rafId) cancelAnimationFrame(rafId);
        stream?.getTracks().forEach((t) => t.stop());
        landmarker?.close();
        if (videoEl) videoEl.srcObject = null;
        landmarker = null;
        stream = null;
    };
    const fail = (reason, error) => {
        console.warn(`[vision] ${reason}:`, error);
        release();
        return { ok: false, reason, error, stop() { } };
    };

    if (!navigator.mediaDevices?.getUserMedia) {
        return fail('unsupported', new Error('getUserMedia cần HTTPS hoặc localhost'));
    }

    try {
        stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        });
        videoEl.muted = true;
        videoEl.playsInline = true;
        videoEl.srcObject = stream;
        await videoEl.play();
    } catch (err) {
        const reason =
            err?.name === 'NotAllowedError' || err?.name === 'SecurityError' ? 'denied'
                : err?.name === 'NotFoundError' || err?.name === 'OverconstrainedError' ? 'no-camera'
                    : 'camera-error';
        return fail(reason, err);
    }

    try {
        landmarker = await createLandmarker();
    } catch (err) {
        return fail('model-error', err);
    }

    const process = createFrameProcessor();
    let lastVideoTime = -1;

    const emit = (payload) => {
        try {
            onFrame(payload);
        } catch (err) {
            console.error('[vision] lỗi trong onFrame:', err);
        }
    };

    const stop = () => {
        if (stopped) return;
        release();
        emit({ gesture: 'NONE', pointer: { x: 0.5, y: 0.5 }, dx: 0, confidence: 0, landmarks: null, nearEdge: false });
    };
    stream.getVideoTracks()[0]?.addEventListener('ended', stop);

    const loop = () => {
        if (stopped) return;
        rafId = requestAnimationFrame(loop);
        if (videoEl.readyState < 2 || videoEl.currentTime === lastVideoTime) return;
        lastVideoTime = videoEl.currentTime;

        const now = performance.now();
        let result;
        try {
            result = landmarker.detectForVideo(videoEl, now);
        } catch (err) {
            console.warn('[vision] bỏ qua frame lỗi:', err);
            return;
        }
        emit(process(result, now, videoEl.videoWidth, videoEl.videoHeight));
    };
    rafId = requestAnimationFrame(loop);

    return { ok: true, stop };
}
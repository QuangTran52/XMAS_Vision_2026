// vinyl.js - Đĩa than bật/tắt nhạc nền + thanh âm lượng. Tự chèn DOM và CSS.
import { setEnabled, setMusic, setMusicVolume, getMusicVolume, isMusicPlaying } from './audio.js';

const CSS = `
.vinyl { position: fixed; z-index: 20; display: grid; justify-items: center; gap: 8px;
  right: calc(16px + env(safe-area-inset-right, 0px));
  bottom: calc(16px + env(safe-area-inset-bottom, 0px)); }
.vinyl-disc { width: 84px; height: 84px; padding: 0; border: 0; border-radius: 50%; cursor: pointer;
  background:
    radial-gradient(circle, #fff3d6 0 3px, #b3202e 4px 16px, #ffd166 17px 18px, transparent 19px),
    conic-gradient(transparent 0 40deg, #ffffff38 60deg, transparent 80deg 220deg, #ffffff38 240deg, transparent 260deg),
    repeating-radial-gradient(circle, #111 0 2px, #2b2b2b 3px 4px);
  box-shadow: 0 4px 14px #0008;
  animation: vinyl-spin 2.4s linear infinite paused; }
.vinyl.playing .vinyl-disc { animation-play-state: running; }
.vinyl-disc:focus-visible { outline: 3px solid #ffd166; outline-offset: 3px; }
.vinyl input { width: 96px; accent-color: #ffd166; cursor: pointer; }
@keyframes vinyl-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .vinyl-disc { animation: none; } }
`;

export function initVinyl(parent = document.body) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.append(style);

    const box = document.createElement('div');
    box.className = 'vinyl';
    box.dataset.vinyl = '';
    box.innerHTML = `
    <button type="button" class="vinyl-disc" aria-label="Bật hoặc tắt nhạc nền"></button>
    <input type="range" min="0" max="100" aria-label="Âm lượng nhạc nền">`;
    parent.append(box);

    const disc = box.querySelector('button');
    const slider = box.querySelector('input');
    slider.value = Math.round(getMusicVolume() * 100);

    const sync = () => {
        const playing = isMusicPlaying();
        box.classList.toggle('playing', playing);
        disc.setAttribute('aria-pressed', String(playing));
    };
    disc.addEventListener('click', () => {
        if (isMusicPlaying()) setMusic(false);
        else { setEnabled(true); setMusic(true); }
        sync();
    });
    slider.addEventListener('input', () => setMusicVolume(slider.value / 100));
    // không để thao tác trên đĩa lọt xuống fallback chuột/cảm ứng của cảnh
    ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend'].forEach((n) =>
        box.addEventListener(n, (e) => e.stopPropagation()));
    setInterval(sync, 200);     // cập nhật khi nhạc được mở khóa / tắt từ nơi khác
}
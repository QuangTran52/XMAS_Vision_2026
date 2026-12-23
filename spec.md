# SPEC.md — XMAS HAND MAGIC (Spec, Contract & Phân công 3 Agent)

## 1. Mục tiêu & Ràng buộc chung
- Web App tương tác Giáng sinh chạy hoàn toàn client-side (không gửi video lên server).
- Phân phối: deploy tĩnh (Vercel / Netlify / GitHub Pages có HTTPS), mở link dùng ngay trên laptop/điện thoại.
- Bắt buộc: fallback chuột/cảm ứng, Snapshot (tải ảnh kèm *Merry Christmas*), Web Audio API (mặc định tắt cho tới khi user tương tác), HUD tối giản.
- Không dùng ngưỡng pixel cứng cho gesture; không để `OPEN_PALM` kích hoạt `BURST` liên tục; có trần số lượng hạt để giữ FPS.
- Không crash khi thiếu/từ chối webcam (tự rơi về chế độ chuột/cảm ứng).

## 2. State Machine & Quy tắc chống trùng cử chỉ
- Chuẩn hóa khoảng cách theo `palmSize = dist(landmark[0], landmark[9])`.
- Debounce chuyển trạng thái: **~250ms**; cooldown `BURST`: **~1.2s**.
- Thứ tự ưu tiên: `FIST` > `PINCH` > `WAND` > `POINT` > `OPEN_PALM`.

| Cử chỉ / Input | State / Hành động | Hành vi chi tiết |
| :--- | :--- | :--- |
| `FIST` | `GATHER` | Hút hạt về tâm tay → quả cầu sáng ấm (đỏ/vàng/xanh thông). |
| `OPEN_PALM` | `BURST` | Bung pháo hoa + tăng tuyết tạm thời (~1.5s) rồi về `IDLE`. |
| `PINCH` | `DECORATE` | Gắp & kéo thả quả châu, ngôi sao, hộp quà lên cây; thả để ghim. |
| `WAND` | `LIGHTING_UP` / `WAND_TRAIL` | Lần 1: treo đèn quanh cây → sao tự bay lên đỉnh (`hasLitTree = true`). Từ lần 2+: trail sáng. |
| `POINT` | `ROTATE` | Dùng `dx` xoay trái/phải khung cảnh + thổi gió tuyết theo chiều xoay. |
| Mouse / Touch | Fallback | Giữ = `GATHER`, thả = `BURST`, kéo đồ = `DECORATE`, kéo ngang nền = xoay + gió, nút = `WAND` / `FINALE`. |

- **Finale (`FINALE`):** Khi `hasLitTree === true` + đủ tối thiểu đồ trang trí (hoặc bấm nút `Finale`), silhouette Ông già Noel & tuần lộc bay elip quanh cây (~5s) → hiện **Merry Christmas**.

## 3. Contract giao tiếp giữa các module (BẮT BUỘC GIỮ ĐÚNG)
- `vision.js` export:
  - `initVision(videoEl, onFrame)`
  - Payload gửi vào `onFrame`: `{ gesture, pointer: { x, y }, dx, confidence }` (`x, y` chuẩn hóa `0..1`, đã mirror; `gesture` thuộc `'NONE' | 'FIST' | 'OPEN_PALM' | 'PINCH' | 'WAND' | 'POINT'`).
- `scene.js` export:
  - `update(dt, input)` | `render(ctx, width, height)` | `triggerFinale()` | `getStats()` → `{ decorCount, hasLitTree, state }`.
- `audio.js` export:
  - `setEnabled(bool)` | `playCue(type)` (`'gatherTick' | 'burst' | 'pickup' | 'drop' | 'lightUp' | 'starTop' | 'finale'`).
- `main.js`:
  - Khởi tạo DOM, nối `vision` + `fallback` → `scene` → `audio`, giữ `requestAnimationFrame`, xử lý Snapshot (gộp `video` tùy chọn + `scene` + watermark *Merry Christmas*).
  - Hỗ trợ cờ `?mock=1` để giả lập cử chỉ khi test không cần webcam.

## 4. Cây thư mục & File cần code
```text
xmas-hand-magic/
├── index.html   # Video ẩn (mirror), canvas full màn hình, HUD icon cử chỉ, nút Snapshot/Audio/Finale
├── style.css    # Overlay tối giản, highlight icon cử chỉ đang active, modal preview ảnh
├── main.js      # Vòng lặp rAF, nối contract, fallback chuột/touch, Snapshot, cờ ?mock=1
├── vision.js    # MediaPipe Hand Landmarker, palmSize, detectGesture(), debounce & cooldown
├── scene.js     # State machine, cây thông, hạt tụ cầu, pháo hoa, tuyết + gió, dây đèn/sao, Finale
├── audio.js     # Web Audio API cues (mặc định tắt cho tới khi user bật)
└── README.md    # Hướng dẫn deploy HTTPS & checklist test cam/FPS
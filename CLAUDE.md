# CLAUDE.md

Hướng dẫn cho Claude Code khi làm việc trong repo này.

## Dự án

**Hội Thi Hang Đá Giáng Sinh 2026** — Giáo xứ Bình Thới. Website triển lãm "Digital Museum" cho ~13 hang đá (mỗi đội = 1 lớp = 1 sản phẩm) + bình chọn bằng **1.000 phiếu giấy QR**, không đăng nhập. Dùng lại được cho các năm sau (dữ liệu gắn `contest_id`, cuộc thi đang chạy là `Contest.isActive`).

Người dùng muốn **viết code trực tiếp, không làm thêm tài liệu thiết kế**. `docs/01-BRD.md`, `docs/02-system-architecture.md` là tài liệu ban đầu (một số chi tiết đã được đơn giản hóa trong code, xem "Khác với tài liệu").

## Lệnh

Máy dev đang có Node 18 (quá cũ) → chạy mọi thứ qua Docker:

```bash
docker compose build && docker compose up -d postgres
docker compose run --rm migrate              # prisma migrate deploy
docker compose run --rm app npm run db:seed  # SEED_DEMO=true để có dữ liệu mẫu
docker compose up -d app                     # http://localhost:3000
```

**Build lại web sau khi sửa code: luôn dùng script** (giữ bản cũ làm dự phòng, tự xóa build cache — máy dev ít dung lượng):
`powershell -ExecutionPolicy Bypass -File scripts/docker-build.ps1` → người dùng duyệt thì `scripts/docker-accept.ps1` (xóa bản dự phòng), không ưng thì `scripts/docker-rollback.ps1`. Không chạy `docker compose build` trực tiếp, không tải thêm image lớn khi chưa hỏi.
Dung lượng: Docker Desktop giữ dữ liệu trong `%LOCALAPPDATA%\Docker\wsl\disk\docker_data.vhdx`, file này không tự co. Đã bật sparse (`fsutil sparse setflag`, làm lúc Docker tắt) và giữ cache build tối đa 2 GB (`~\.docker\daemon.json`); 3 script trên tự gọi `scripts/docker-trim.ps1` (fstrim) sau khi dọn để trả chỗ về ổ C. Thấy ổ đầy thì chạy riêng script đó.

Trong container Node 22 (`docker run --rm -v "$PWD:/app" -w /app node:22-alpine ...`): `npm run typecheck`, `npm test`, `npx prisma migrate dev --name <ten>`.
Test tích hợp: `RUN_INTEGRATION=true DATABASE_URL=<db test riêng> npx vitest run tests/integration`.

## Cấu trúc

- `src/domain/` — logic thuần (token, trạng thái bình chọn, xếp hạng). Không import Next/Prisma.
- `src/server/` — `import 'server-only'`: db, env, auth (admin JWT + Argon2), vote-session, cache & rate-limit trong bộ nhớ, audit, storage, images (sharp), `services/` (voting, tokens, results, content), `reports/` (PDF phiếu, PDF biên bản, Excel).
- `src/app/(site)` trang công khai (nền tối, hiệu ứng) · `(vote)` luồng bình chọn (nền sáng, chữ to, không framer-motion) · `v/[token]` đích QR · `admin/(panel)` quản trị (server actions trong `actions.ts`) · `api/admin/*` upload, sinh phiếu PDF, export.
- Nhạc nền: quản lý ở `/admin/music` (bảng `music_tracks`, tệp `storage/media/music/<uuid>.<ext>`, upload qua `POST /api/admin/music`), **không để nhạc trong source/git**; `src/server/music.ts` đọc DB, `MusicPlayer` ở root layout (ẩn ở `/admin`). Video: ưu tiên link YouTube (`YouTubeFacade`), tránh upload MP4 lên server. Iframe YouTube phải giữ `referrerPolicy="strict-origin-when-cross-origin"` (thiếu Referer → YouTube "Lỗi 153"; server thật từng có thêm header `Referrer-Policy: same-origin` ở Nginx). Video đang phát thì nhạc nền tạm dừng, dừng/hết video thì phát lại: video gọi `announceMedia` (`src/components/effects/media-events.ts`), YouTube lấy trạng thái qua postMessage (`enablejsapi=1`, `parseYouTubePlaying`), MP4 dùng `FileVideo`. **Video giới thiệu** (`product_videos.is_intro`, tối đa 1/lớp — đặt/bỏ ở danh sách video `/admin/products/<id>`, `setIntroVideo`): hiện ở đầu trang `/trien-lam/<slug>` **thay khung Ảnh đẹp**, không lặp ở mục Video cuối trang (`pickIntroVideo`, `src/lib/video.ts`). Thẻ lớp (`ProductCard`, Trang chủ + Triển lãm) của lớp có video giới thiệu YouTube hiện khung hình video (`i.ytimg.com/.../hqdefault.jpg`, phóng 4/3 để cắt viền đen) + nút ▶ + nhãn "▶ Video", không nhúng trình phát; MP4 giữ ảnh ★ + nút ▶. Trang bình chọn vẫn dùng ảnh. Tuyết (`Snowfall`) chạy trên mọi thiết bị, không phụ thuộc reduced-motion — theo yêu cầu người dùng.
- `prisma/schema.prisma`, `prisma/seed.ts` · `deploy/` nginx + script backup/restore · `tests/unit`, `tests/integration`, `tests/load`.

## Quy tắc nghiệp vụ không được vi phạm

- 1 phiếu = 1 token = 1 lần bầu = 1 sản phẩm. `USED`/`REVOKED` không quay lại `ACTIVE` — **ngoại lệ duy nhất**: "Gỡ phiếu" (`resetVote`, `/admin/votes`) cho bầu nhầm/phiếu thử: Super Admin + mật khẩu + lý do, xóa hẳn lượt bầu (vì `UNIQUE(token_id)`) và đưa token `USED → ACTIVE` trong một transaction, bản ghi đầy đủ lưu ở audit `vote.reset`. Không gỡ được token `REVOKED`. Theo yêu cầu người dùng.
- Ghi phiếu trong **một transaction**: `updateMany ... WHERE status='ACTIVE'` (kiểm tra `count === 1`) + `vote.create` với `UNIQUE(token_id)` (`src/server/services/voting.ts`). Gửi lại cùng sản phẩm → trả biên nhận (idempotent).
- Token: CSPRNG, Crockford Base32 5 ký tự (25 bit, không gạch ngang); DB chỉ lưu `HMAC-SHA256(token, TOKEN_SECRET)` → PDF phiếu + Excel lô (mã nhập tay, ảnh QR) chỉ tải được 1 lần lúc tạo lô (`POST /api/admin/tokens/batches` trả JSON base64 cả 2 file). Excel danh sách phiếu xuất sau này (`GET /api/admin/tokens/export?status=`) không có cột mã.
- Nhận phiếu khi `votingStatus = OPEN` **và** trong `[votingStartAt, votingEndAt]` (`getVotingState`).
- Nút bình chọn ở trang `/trien-lam/<slug>`: có phiên bình chọn (đã quét QR/nhập mã) → link `/binh-chon?chon=<id>`; **chưa có phiên + đang trong giờ bình chọn** → `VoteCodeDialog` (popup nhập mã 5 ký tự, dùng lại `ManualCodeForm`/`submitManualCode` + `checkToken` có chặn dò mã) → `voteRedirectPath` sang `/binh-chon?chon=<id>` chọn sẵn, **vẫn phải bấm xác nhận**; ngoài giờ không hiện nút. Trang tác phẩm không có nút chia sẻ (đã bỏ theo yêu cầu người dùng).
- Số phiếu + xếp hạng **luôn công khai**, `ResultsBoard` polling 10s (đã bỏ `resultsPublic/resultsRealtime` theo yêu cầu người dùng). "Tác phẩm được bình chọn nhiều nhất" (trang chủ; nhãn thẻ "★ Bình chọn nhiều") = top 3 theo phiếu, bằng phiếu xét `viewCount` (`pickFeatured`, `listFeatured`); 0 phiếu thì không hiện. Không chọn tay. Bảng xếp hạng (`rank`) cùng thứ tự: bằng phiếu thì nhiều lượt xem đứng trên nhưng **vẫn đồng hạng** (lượt xem dễ bị đẩy lên, không dùng phân định hạng chính thức — theo quyết định người dùng); bằng cả hai thì theo `sortOrder`, tên.
- **Quay số may mắn** (`/quay-so`, admin `/admin/lucky-draw`, bảng `lucky_draws`): bộ số = seri **mọi phiếu đã in** của cuộc thi, trừ `REVOKED`/đã xóa và số đã trúng (theo quyết định người dùng); mỗi phiếu trúng tối đa 1 lần (`UNIQUE(token_id)` + `UNIQUE(contest_id, serial)`, va chạm → bốc lại). Số do **server** bốc (`crypto.randomInt`, `drawLuckyNumber` trong `src/server/services/lucky-draw.ts`) qua `POST /api/admin/lucky-draw/draw` — chỉ quản trị viên (`getCurrentAdmin`, không nhận tài khoản lớp), trình duyệt chỉ diễn hiệu ứng tới số đó; trang ai cũng xem được, nút Quay chỉ hiện khi đăng nhập admin, máy khác thấy số mới qua polling `/api/lucky-draw` (3s) và diễn lại hiệu ứng. Xóa kết quả để quay lại: Super Admin + mật khẩu + lý do, xóa hẳn các dòng, danh sách cũ ở audit `luckydraw.reset`. Xóa **từng** kết quả (`deleteLuckyDraw`, audit `luckydraw.delete`, số trở lại lồng quay, các số sau lùi thứ tự): kết quả thật cần Super Admin + mật khẩu + lý do; lượt quay thử thì admin thường xóa ngay. Cài đặt (thời gian quay, tốc độ nhảy số, âm lượng, pháo hoa, tiêu đề, nhạc) ở `settings` key `luckyDraw`; logic tốc độ/lịch dừng thuần ở `src/domain/lucky-draw.ts` (có unit test). Nhạc hồi hộp/chúc mừng do admin tải lên (`storage/media/lucky-draw/`, không để trong git); chưa có thì tự tạo âm bằng Web Audio (`src/components/lucky-draw/sound.ts`). Trang `/quay-so` không có header/footer, nhạc nền website tắt ở đây (`isSilentPath` trong `MusicPlayer`). Nhận tệp nhạc dùng chung `receiveAudio` (`src/server/audio-upload.ts`). **Kết quả quay số trên `/ket-qua`** (`LuckyResults`, polling `/api/lucky-draw/results` 10s): admin nhập cho từng số trúng ở `/admin/lucky-draw` — tên giải thưởng (`prize_name`), chủ nhân (`winner_name`), đã nhận giải (`claimed_at`, giữ thời điểm nhận lần đầu) — `updateLuckyWinner`, audit `luckydraw.winner`; bật/tắt bằng `showOnResults` (mặc định **tắt**, tắt thì API không trả dữ liệu — `getPublicLuckyResults`). Tên hiện công khai đúng như admin nhập (chữ thường). **Kết quả quay số trên trang chủ** (`LuckyHomeShowcase`): bật bằng `showOnHome` (mặc định tắt) thì thành **màn hình đầu tiên** của `/` (trên Hero) — "bảng vàng" dạng bảng trang trọng (STT, số, giải, chủ nhân, trạng thái; điện thoại gộp cột), thứ tự quay #1 → mới nhất, thân bảng cuộn bên trong để gọn 1 màn hình; `getPublicLuckyResults(contestId, 'home' | 'results')`, API `/api/lucky-draw/results?place=home`; chưa quay số nào thì tự ẩn. Không có thẻ "số mới nhất" hay nhãn trực tiếp (người dùng đã bỏ). **Chế độ quay thử** (`settings.luckyDraw.testMode`, bật/tắt ở `/admin/lucky-draw`, admin thường làm được, audit `luckydraw.test.on/off`): lượt quay lưu `lucky_draws.is_test = true`, `/quay-so` hiện nhãn "CHẾ ĐỘ QUAY THỬ", không bao giờ hiện ở `/ket-qua`, không nhập được thông tin giải; **tắt chế độ thì xóa hẳn mọi lượt quay thử** (cùng transaction với đổi cài đặt — `setLuckyTestMode`), lượt thật giữ nguyên. Số thứ tự lượt thật / thử đếm riêng (`numberLuckyDraws`, có unit test). Theo yêu cầu người dùng.
- **Phiếu giấy** (`/admin/quet-phieu`, menu "Quét phiếu giấy"): phiếu QR bỏ thùng của từng lớp, Admin/Super Admin (không phải tài khoản lớp) chọn lớp rồi quét QR bằng camera (điện thoại/laptop) hoặc nhập mã 5 ký tự → ghi 1 lượt bầu cho lớp đó (`recordPaperVote`, `src/server/services/paper-votes.ts`): cùng cơ chế transaction như online (token `ACTIVE→USED` count === 1 + `vote.create`, `UNIQUE(token_id)`), `votes.source = PAPER`, `votes.recorded_by_id`, audit `vote.paper`; **không giới hạn giờ bình chọn, không chặn dò mã theo IP** (theo quyết định người dùng). **Phiếu giấy được ưu tiên hơn online** (theo yêu cầu người dùng, quyết định ở `decidePaperScan`, `src/domain/paper-vote.ts`, có unit test): mã đã bầu online → lượt bầu (vẫn 1 lượt/phiếu) chuyển sang lớp đang quét, thành `PAPER` (`replaceOnlineVote`, `updateMany` có điều kiện, count === 1, audit `vote.paper.override`), lưu lớp + thời điểm online cũ ở `votes.replaced_online_product_id/replaced_online_at`; xóa phiếu giấy đó → **trả lại lượt online cũ** (token vẫn `USED`). Phiếu giấy đã ghi cho lớp khác / lượt bầu đã hủy / token vô hiệu → chỉ báo, **không tự đổi**. **Excel phiếu đã bầu** (`GET /api/admin/votes/export`, nút ở `/admin/votes`, theo đúng bộ lọc kể cả Hình thức `source`; `buildVotesWorkbook`, bộ lọc + mô tả hình thức thuần ở `src/lib/vote-report.ts`, có unit test): sheet từng phiếu (Hình thức Online/Trực tiếp, Chi tiết, Người ghi) + tổng hợp theo lớp; audit `report.votes.excel`. **Excel toàn bộ phiếu** (nút ở `/admin/quet-phieu`, `GET /api/admin/tokens/full-export`, `buildAllTicketsWorkbook`, audit `report.tickets.full`; chỉ đọc): mỗi phiếu đã in một dòng, 2 cột riêng **Bầu online** / **Quét ở admin** (Có/Không + chi tiết; phiếu giấy thay online thì có cả hai), Tình trạng, Lớp được tính (cùng cách đếm bảng xếp hạng), lý do vô hiệu / hủy; sheet Thống kê + Tổng hợp theo lớp; tình trạng thuần ở `ticketFacts` (`src/lib/vote-report.ts`, có unit test). Test tích hợp `tests/integration/paper-votes.test.ts` (mã TCxx khớp file QC). Xóa (trả token `USED→ACTIVE`, mở rộng ngoại lệ "Gỡ phiếu") / chuyển lớp (`vote.move`): người quét tự sửa phiếu giấy **của chính mình trong 30 phút** (`canEditOwnPaperVote`, `src/domain/paper-vote.ts`, có unit test); trường hợp khác cần Super Admin + mật khẩu + lý do; phiếu đã hủy / token vô hiệu không sửa được. Đọc QR: `BarcodeDetector` nếu trình duyệt có, không thì `jsqr` (tải động chỉ ở trang này); mã lấy từ link `…/v/<mã>` (`extractTokenFromQr`). Camera: `Permissions-Policy: camera=(self)` **chỉ** cho `/admin/quet-phieu` (`next.config.mjs`), nơi khác vẫn chặn; điện thoại chỉ mở camera qua HTTPS. `/admin/votes` có cột Nguồn (Online / Giấy).
- **Màn chào Giáng Sinh** (lời chúc, `ChristmasGreeting` + `scene.ts` + `greeting.css` trong `src/components/greeting/`, CSS gói trong `.xg`): lớp phủ toàn màn hình ở các trang `(site)` (không ở `/v`, `/binh-chon`, `/quay-so`, `/admin`) — cảnh đêm hang đá + cây thông (canvas), bấm mở thiệp kính màu phủ tuyết rồi phủi, nút "Vào trang web"/Esc để vào trang; **1 lần mỗi phiên trình duyệt** (`sessionStorage` `xmas-greeting-<năm>`). Server quyết định có gắn hay không theo giờ VN (`isGreetingActive`, `src/domain/greeting.ts`, có unit test): `settings` key `greeting` — `auto` (mặc định 0h 24/12 → 23:59:59 25/12 của `contest.year`, admin đặt giờ khác được) / `on` / `off`, sửa ở `/admin/settings` (`updateGreeting`, audit `greeting.update`), xem thử bất cứ lúc nào ở `/admin/loi-chuc`. 15 lời chúc + 15 câu Lời Chúa **cố định trong code** (`src/lib/christmas-wishes.ts`, đã duyệt; Lời Chúa trong “…”, địa chỉ trong ngoặc đơn (Lc 2,14); không dùng "bạn"). Theo yêu cầu người dùng.
- Lượt xem: trình duyệt gọi `POST /api/views` (`ViewTracker`), vì HTML công khai bị Nginx microcache; `recordView` chống trùng 1 IP/sản phẩm/30 phút.
- Thao tác nhạy cảm (mở/khóa, sinh/vô hiệu phiếu, hủy phiếu bầu, đổi kết quả, tài khoản): Super Admin + nhập lại mật khẩu (`requireSuperAdminWithPassword`) + `audit()`.
- Vai trò **Lớp** (`TEAM`, 1 tài khoản/lớp, gắn `users.team_id`, đăng nhập bằng `username`): chỉ vào `/admin/stages` của lớp mình — tải/xóa/đổi vị trí ảnh, ★ đại diện, đổi tên/mô tả/ẩn giai đoạn. **Mặc định từ chối**: `getCurrentAdmin`/`requireAdmin` không nhận tài khoản lớp (mọi trang/API cũ tự chặn); chỉ chỗ đã kiểm tra theo lớp mới dùng `getCurrentUser`/`requireUser` + `requireProductAccess` (`canManageProduct` trong `src/domain/access.ts`). Tạo tài khoản lớp ở `/admin/users` (Super Admin + mật khẩu; tạo nhanh: mật khẩu ngẫu nhiên chỉ hiện 1 lần).
- Soft delete (`deletedAt`); khi xóa mềm bản ghi có cột unique thì đổi tên/slug để không chặn bản ghi mới.
- Giờ lưu UTC, hiển thị `Asia/Ho_Chi_Minh` (`src/lib/format.ts`).
- Nội dung do admin nhập hiển thị dạng text (`whitespace-pre-line`), **không render HTML**. Ngoại lệ duy nhất có định dạng: "Ý nghĩa tác phẩm" trên trang `/trien-lam/<slug>` — lưu bằng **ký hiệu trong văn bản thường** (`**đậm**`, `*nghiêng*`, `==tô vàng==`, dòng `• `/`- `/`1. ` = danh sách, đầu dòng `[giữa] `/`[phải] ` = căn giữa / phải **từng dòng** — `splitAlign`, danh sách luôn căn trái), `parseRichText` (`src/lib/rich-text.ts`, có unit test) → `RichText` dựng phần tử React (vẫn không HTML thô, không `dangerouslySetInnerHTML`); admin nhập bằng `RichTextEditor` (thanh công cụ + xem trước; thao tác bọc/gỡ ký hiệu, danh sách, Enter là hàm thuần trong `src/lib/rich-text-edit.ts`, có unit test — `*` đếm theo số sao liền nhau: 1 nghiêng, 2 đậm, 3 đậm + nghiêng). Nơi khác (trang chủ, mô tả ngắn, vật phẩm cá nhân…) giữ chữ thường. "Mô tả ngắn" sản phẩm: giữ chỗ admin nhấn Enter (`whitespace-pre-line`, lưu qua `normalizeMultiline`), tự cân dòng bằng `BalancedText` (CSS `text-wrap: balance` bỏ qua đoạn > 6 dòng nên điện thoại cần JS), admin nhập bằng `ShortTextField` (xem trước Máy tính / Điện thoại); thẻ meta / chia sẻ link dùng `singleLine`.

## Quy ước code

- Server action: `'use server'`, chỉ export hàm async; dạng `(prev: ActionState, form: FormData)` bọc bằng `runAction`, validate bằng Zod, gọi `requireAdmin/requireSuperAdmin…`, sau khi ghi gọi `invalidatePublic()` (hoặc `invalidate('r:')` cho kết quả) + `revalidatePath`.
- Trang đều `force-dynamic` (root layout); hiệu năng dựa vào cache bộ nhớ (`cached()`, TTL 5–30s) + microcache Nginx 10s. Ứng dụng giả định **1 instance**.
- Ảnh: biến thể `${key}-{400|800|1600}.webp`, dùng `mediaUrl/mediaSrcSet` và component `Picture`.
- Ảnh sản phẩm: mọi ảnh thuộc một giai đoạn (cột `stage` 1–3; ảnh cũ đã chuyển vào GĐ 1 bằng migration), tải và chọn ảnh đại diện ★ ở `/admin/stages`; API upload bắt buộc `stage`. Trang `/trien-lam/<slug>`: các khung giai đoạn (`StageGallery`, `<details>` thu gọn/mở) nằm trên mô tả ngắn, xếp 3 → 2 → 1, mở sẵn giai đoạn mới nhất có ảnh (`defaultOpenStage`). Ảnh đại diện: đánh dấu `isCover` → giai đoạn mới nhất (`pickCover`, `COVER_ORDER`). Tên/mô tả/bật-tắt giai đoạn: mặc định ở Cài đặt (`stageNTitle/Note/Enabled`, `stageLabels`), mỗi lớp ghi đè ở `products.stage_config` (`mergeStageLabels`); giai đoạn tắt thì khách không thấy, ảnh vẫn giữ. **Ảnh đẹp (♥)**: `product_images.featured_at` (null = không; thời điểm ♥ để sắp thứ tự), tối đa `MAX_FEATURED` = 12/lớp, bấm ♥ trên ảnh giai đoạn ở `/admin/stages` (tài khoản lớp làm được cho lớp mình); hiện ở khung **đầu trang chi tiết đội, không tiêu đề, luôn mở**, trên các giai đoạn; kiểu khung + ẩn/hiện ở `stage_config.featured` (`parseFeaturedConfig`), chỉ ảnh của giai đoạn đang hiện (`pickFeatured`). Ghi `stage_config` luôn gộp (`mergeStageConfig`). Khung trình chiếu tự theo hình (`frameFor`): ảnh rộng ≥ 800px lấy đúng tỉ lệ, cao tối đa ~75svh; ảnh nhỏ giữ khung 4:3, `object-contain` trên nền mờ.
- **Vật phẩm cá nhân** (`/vat-pham-ca-nhan`, admin `/admin/personal-items`, bảng `personal_items` + `personal_item_images`): phần **riêng biệt** — chỉ trưng bày, không giá, không bình chọn, không gắn cuộc thi hay lớp (dùng chung mọi năm); chỉ quản trị viên sửa. Trường: tên, người làm, ý nghĩa, `details` (các dòng "Tên mục – Nội dung", `parseDetails`), **đúng 3 ảnh** (`pickSlots`): ★ đại diện → thẻ khung giữa; ảnh phụ thứ 1 → nền mờ khung trên; thứ 2 → nền mờ khung dưới (chữ đặt trực tiếp lên ảnh). Cả 3 khung gọn trong 1 màn hình `100svh` (ưu tiên điện thoại); khung giữa là băng thẻ cuộn hít CSS (`PersonalShowcase`), vật phẩm ở giữa quyết định nội dung khung trên/dưới; "Xem thêm" mở lớp phủ đủ ý nghĩa + thông tin thêm.
- Nội dung sản phẩm: ngoài "Mô tả ngắn" chỉ có **một** trường "Ý nghĩa tác phẩm" (`products.meaning`, tách đoạn bằng dòng trống), hiện thành 1 mục trên trang chi tiết đội. 3 cột cũ `design_idea`, `religious_meaning`, `christmas_message` đã được gộp vào `meaning` (migration `20261126100000_product_meaning`), còn trong DB làm dự phòng nhưng **không dùng** trong code/giao diện. Không thêm lại khi chưa hỏi.
- Tên đội không bắt buộc (nhiều lớp chỉ có tên lớp): `teams.name` lưu `NULL` khi trống (không lưu chuỗi rỗng — vướng `UNIQUE(contest_id, name)`); hiển thị "Lớp · Tên đội" luôn qua `teamLabel()` (`src/lib/format.ts`).
- Giáo xứ không có giáo khu: bảng `zones` và cột `zone_id` còn trong DB nhưng đã gỡ khỏi giao diện, báo cáo và sinh phiếu (luôn `zoneId: null`). Không thêm lại khi chưa hỏi.
- Màu: burgundy `#3B0907`, burgundy-light `#542C2A`, pine `#113621`, ink `#0F0908`, gold `#D4AF37`, ivory — token trong `src/app/globals.css` (Tailwind v4 `@theme`); nền tối xen kẽ `.bg-museum` (ánh đỏ) / `.bg-forest` (ánh xanh).
- Nút: kiểu kính mờ — `.btn-glass` (nút chính, kính xanh cây thông), `.btn-glass-clear` (nút phụ); chất liệu rời `.glass` + `.glass-green|clear|red`. Vùng nền sáng bọc `.surface-light` (trang bình chọn, admin) để kính đậm hơn. Hover viết trong CSS phải nằm trong `@media (hover: hover) and (pointer: fine)` (điện thoại bị "dính" hover), phản hồi chạm dùng `:active`.
- Trang `/v/*`, `/binh-chon`, `/vote` phải nhẹ: chữ ≥ 18px, nút ≥ 48px.

## Quy trình khi thêm tính năng / sửa code

### 1. Lên kế hoạch (chưa sửa gì)
- Đọc code liên quan, nêu rõ: hiện trạng → thay đổi đề xuất → file sẽ sửa → ảnh hưởng/rủi ro.
- Việc chưa rõ hoặc có nhiều cách làm → hỏi người dùng, kèm phương án khuyến nghị.
- Thay đổi chạm quy tắc nghiệp vụ (phiếu, token, phân quyền, kết quả) → nêu góc nhìn Security/QA và hỏi riêng.
- **Chỉ bắt đầu sửa khi người dùng đồng ý.** Đồng ý cho việc này không áp dụng cho việc khác.

### 2. Viết code
- Mở file đang sửa trong VS Code (`code -r -g "<file>:<dòng>"`) để người dùng theo dõi; lệnh terminal phải ghi ra trước khi chạy.
- Theo "Cấu trúc", "Quy ước code" và "Quy tắc nghiệp vụ" ở trên: logic trong `src/server/`, route/action chỉ validate (Zod) + kiểm tra quyền + gọi service; TypeScript strict, không `any`.
- Đổi `prisma/schema.prisma` → tạo migration và báo người còn lại.
- Không viết thêm tài liệu thiết kế; chỉ cập nhật CLAUDE.md khi quy tắc thay đổi.

### 3. Test
- Logic bình chọn, token, phân quyền, chống gian lận: **bắt buộc có hoặc sửa unit test**.
- Trước khi báo xong, chạy trong container Node 22: `npm ci && npx prisma generate && npx tsc --noEmit && npx vitest run tests/unit`
- Test fail → báo nguyên văn output, không báo "xong".

### 4. QC (kiểm tra trên web)
- Build bằng `scripts/docker-build.ps1`, kiểm tra trang liên quan (mã HTTP, ảnh chụp màn hình khi sửa giao diện), cả laptop và điện thoại nếu có chạm giao diện.
- Báo rõ cái gì đã kiểm tra, cái gì chưa (ví dụ cần đăng nhập admin mới thử được).
- Người dùng duyệt → `docker-accept.ps1`; không ưng → `docker-rollback.ps1`.

### 5. Đưa lên GitHub
- Chỉ khi người dùng yêu cầu. Theo `CONTRIBUTING.md`: nhánh `feature/…`/`fix/…` từ `develop` → Pull Request → CI ✅ → merge; `develop` → `main` qua PR rồi gắn tag `vX.Y.Z`.
- Trước khi push: đánh giá ảnh hưởng, hỏi ý kiến; backup bằng tag `backup/<ngày>/<nhánh>`.

### Checklist trước khi báo hoàn thành
- [ ] Người dùng đã duyệt kế hoạch
- [ ] Typecheck + unit test qua (có test mới nếu chạm phần bình chọn)
- [ ] Đã build và kiểm tra trên web; nêu rõ phần chưa kiểm tra
- [ ] CLAUDE.md cập nhật nếu quy tắc thay đổi
- [ ] Chưa commit/push nếu chưa được yêu cầu

## Khác với tài liệu kiến trúc

Không dùng Redis (cache/rate-limit trong bộ nhớ), không có worker riêng, Nginx + certbot cài trên host (không trong compose), auth admin tự viết (JWT jose) thay vì Auth.js, chưa có 2FA TOTP.

## Git

Conventional Commits. Chỉ commit/push khi được yêu cầu.

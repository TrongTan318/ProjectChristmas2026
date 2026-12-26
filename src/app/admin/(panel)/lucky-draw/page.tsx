import { ActionForm, SubmitButton } from '@/components/admin/ActionForm';
import { Badge, btn, Card, Checkbox, Field, Input, PageHeader, Stat } from '@/components/admin/ui';
import {
  FLIP_SPEED_LABELS,
  FLIP_SPEED_MAX,
  FLIP_SPEED_MIN,
  formatLuckySerial,
  reelCount,
  SPIN_SECONDS_MAX,
  SPIN_SECONDS_MIN,
} from '@/domain/lucky-draw';
import { formatDateTime } from '@/lib/format';
import { isSuperAdmin, requireAdmin } from '@/server/auth';
import { requireActiveContest } from '@/server/contest';
import {
  getLuckyDrawSettings,
  getLuckyDrawState,
  listLuckyDrawsForAdmin,
  toPublicSettings,
} from '@/server/services/lucky-draw';
import {
  deleteLuckyResult,
  deleteLuckyTestResult,
  resetLuckyDrawResults,
  saveLuckyWinner,
  setLuckyResultsVisible,
  setLuckyTestModeAction,
  updateLuckyDrawSettings,
} from './actions';
import { NumberScaleField } from './NumberScaleField';
import { RangeField } from './RangeField';
import { SoundField } from './SoundField';

export default async function LuckyDrawAdminPage() {
  const user = await requireAdmin();
  const superAdmin = isSuperAdmin(user);
  const contest = await requireActiveContest();
  const [settings, state, draws] = await Promise.all([
    getLuckyDrawSettings(contest.id),
    getLuckyDrawState(contest.id),
    listLuckyDrawsForAdmin(contest.id),
  ]);
  const sounds = toPublicSettings(settings);
  const reels = reelCount(state.maxSerial);
  const testCount = draws.filter((d) => d.isTest).length;
  const realCount = draws.length - testCount;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Quay số may mắn"
        description="Quay ngẫu nhiên trong số seri của tất cả phiếu đã in (trừ phiếu vô hiệu). Mỗi số chỉ trúng một lần. Nút QUAY chỉ hiện trên máy đã đăng nhập quản trị."
        actions={
          <a href="/quay-so" target="_blank" rel="noopener" className={btn.primary}>
            🎰 Mở trang quay số ↗
          </a>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Số còn trong lồng quay" value={state.remaining.toLocaleString('vi-VN')} tone="green" />
        <Stat label="Đã quay (thật)" value={realCount} tone="gold" />
        <Stat label="Số vừa trúng" value={draws[0] ? formatLuckySerial(draws[0].serial, reels) : '—'} tone="burgundy" />
      </div>

      <div
        className={`rounded-xl border-2 p-4 sm:p-5 ${settings.testMode ? 'border-amber-400 bg-amber-50' : 'border-zinc-200 bg-white'}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="max-w-2xl">
            <h2 className="font-semibold">
              Chế độ quay thử{' '}
              {settings.testMode ? <Badge tone="amber">ĐANG BẬT</Badge> : <Badge tone="zinc">Đang tắt</Badge>}
            </h2>
            <p className="mt-1 text-sm text-zinc-700">
              {settings.testMode ? (
                <>
                  Mọi lượt quay bây giờ là <b>quay thử</b> ({testCount} lượt): trang quay số hiện nhãn &quot;QUAY THỬ&quot;, không lên trang Kết quả.
                  <b> Tắt chế độ thử sẽ xóa hết kết quả quay thử</b> — nhớ tắt trước khi quay thật.
                </>
              ) : (
                <>Bật để chạy thử hiệu ứng, âm thanh, máy chiếu trước chương trình. Kết quả quay thử tự mất khi tắt chế độ này; kết quả thật không bị ảnh hưởng.</>
              )}
            </p>
          </div>
          <ActionForm
            action={setLuckyTestModeAction}
            confirmMessage={
              settings.testMode
                ? `Tắt chế độ quay thử? Sẽ xóa ${testCount} kết quả quay thử, các số đó trở lại lồng quay.`
                : undefined
            }
          >
            <input type="hidden" name="on" value={settings.testMode ? '0' : '1'} />
            <SubmitButton variant={settings.testMode ? 'danger' : 'secondary'}>
              {settings.testMode ? `Tắt quay thử & xóa ${testCount} kết quả thử` : '🧪 Bật chế độ quay thử'}
            </SubmitButton>
          </ActionForm>
        </div>
      </div>

      <Card title="Tốc độ & hiệu ứng">
        <ActionForm action={updateLuckyDrawSettings} className="grid gap-5 md:grid-cols-2">
          <RangeField
            name="spinSeconds"
            label="Thời gian quay"
            min={SPIN_SECONDS_MIN}
            max={SPIN_SECONDS_MAX}
            defaultValue={settings.spinSeconds}
            suffix=" giây"
            hint="Từ lúc bấm đến khi ra số. Các ô dừng lần lượt, ô cuối chậm dần để tạo hồi hộp."
          />
          <RangeField
            name="flipSpeed"
            label="Tốc độ nhảy số"
            min={FLIP_SPEED_MIN}
            max={FLIP_SPEED_MAX}
            defaultValue={settings.flipSpeed}
            labels={FLIP_SPEED_LABELS}
            hint="Tốc độ các con số chạy trong lúc quay."
          />
          <RangeField
            name="volume"
            label="Âm lượng"
            min={0}
            max={100}
            defaultValue={settings.volume}
            suffix="%"
            hint="Áp dụng cho nhạc hồi hộp, nhạc chúc mừng và tiếng chốt số."
          />
          <Field label="Tiêu đề trên màn hình">
            <Input name="title" maxLength={120} defaultValue={settings.title} placeholder="Quay Số May Mắn" />
          </Field>
          <div className="md:col-span-2">
            <NumberScaleField defaultValue={settings.numberScale} />
          </div>
          <fieldset className="md:col-span-2">
            <legend className="mb-2 text-sm font-medium text-zinc-800">Thông tin hiện kèm số trúng (trang chủ + trang Kết quả)</legend>
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              <Checkbox name="showPrize" label="Giải thưởng" defaultChecked={settings.showPrize} />
              <Checkbox name="showWinner" label="Chủ nhân" defaultChecked={settings.showWinner} />
              <Checkbox name="showStatus" label="Trạng thái nhận giải" defaultChecked={settings.showStatus} />
            </div>
            <p className="mt-1 text-xs text-zinc-500">Bỏ tick thì mục đó không hiện và không được gửi ra trang công khai. Thông tin vẫn được lưu, bật lại là hiện.</p>
          </fieldset>
          <div className="md:col-span-2">
            <Checkbox name="fireworks" label="Bắn pháo hoa + pháo giấy khi ra số" defaultChecked={settings.fireworks} />
          </div>
          <div className="md:col-span-2">
            <SubmitButton>Lưu cài đặt</SubmitButton>
          </div>
        </ActionForm>
      </Card>

      <Card title="Nhạc">
        <p className="mb-4 text-sm text-zinc-600">
          Chưa tải nhạc thì trang tự tạo âm thanh (trống dồn khi quay, kèn chúc mừng khi ra số). Tệp MP3/M4A/OGG, tối đa 20MB, lưu trên server (không nằm trong source code). Lưu ý bản quyền khi dùng nhạc tải từ nơi khác.
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          <SoundField kind="suspense" label="Nhạc hồi hộp" hint="Phát lặp lại trong lúc quay, tắt dần khi ra số." url={sounds.suspenseUrl} />
          <SoundField kind="celebrate" label="Nhạc chúc mừng" hint="Phát một lần khi ra số trúng." url={sounds.celebrateUrl} />
        </div>
      </Card>

      <Card title="Hiển thị kết quả cho khách">
        <p className="mb-3 text-sm text-zinc-600">
          Hiện số trúng, tên giải, chủ nhân và trạng thái nhận giải (không gồm lượt quay thử). Bật / tắt riêng từng nơi.
        </p>
        <ul className="divide-y divide-zinc-100">
          {(
            [
              { place: 'home', label: 'Trang chủ', href: '/', on: settings.showOnHome, note: 'Khung "Chúc mừng các số may mắn" ngay sau phần Giới thiệu; chưa quay số nào thì tự ẩn.' },
              { place: 'results', label: 'Trang Kết quả', href: '/ket-qua', on: settings.showOnResults, note: 'Mục "Kết quả quay số may mắn" dưới bảng xếp hạng.' },
            ] as const
          ).map((p) => (
            <li key={p.place} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="text-sm text-zinc-700">
                <p className="font-medium">
                  {p.on ? <Badge tone="green">Đang hiện</Badge> : <Badge tone="zinc">Đang ẩn</Badge>}{' '}
                  <a href={p.href} target="_blank" rel="noopener" className="text-blue-700 hover:underline">
                    {p.label} ↗
                  </a>
                </p>
                <p className="mt-0.5 text-zinc-500">{p.note}</p>
              </div>
              <ActionForm action={setLuckyResultsVisible}>
                <input type="hidden" name="place" value={p.place} />
                <input type="hidden" name="show" value={p.on ? '0' : '1'} />
                <SubmitButton variant={p.on ? 'secondary' : 'primary'}>
                  {p.on ? `Ẩn khỏi ${p.label}` : `Hiện trên ${p.label}`}
                </SubmitButton>
              </ActionForm>
            </li>
          ))}
        </ul>
      </Card>

      <Card title={`Các số đã trúng (${realCount}${testCount ? ` + ${testCount} quay thử` : ''})`}>
        {draws.length === 0 ? (
          <p className="text-sm text-zinc-500">Chưa quay số nào.</p>
        ) : (
          <>
            <p className="mb-3 text-sm text-zinc-600">
              Nhập tên giải thưởng, chủ nhân và đánh dấu khi đã trao giải. Tên hiện công khai đúng như nhập (thiếu nhi có thể chỉ ghi tên gọi + lớp).
            </p>
            <ul className="divide-y divide-zinc-100">
              {[...draws].reverse().map((d) =>
                d.isTest ? (
                <li key={d.id} className="flex flex-wrap items-center gap-4 py-3 text-zinc-500">
                  <div>
                    <span className="block text-xs">Thử {d.ordinal}</span>
                    <span className="font-mono text-2xl font-bold">{formatLuckySerial(d.serial, reels)}</span>
                  </div>
                  <Badge tone="amber">Quay thử</Badge>
                  <span className="text-xs">
                    {formatDateTime(d.createdAt)} · Quay: {d.drawnBy.name} · Sẽ bị xóa khi tắt chế độ quay thử
                  </span>
                  <ActionForm
                    action={deleteLuckyTestResult}
                    className="ml-auto"
                    confirmMessage={`Xóa lượt quay thử số ${formatLuckySerial(d.serial, reels)}?`}
                  >
                    <input type="hidden" name="id" value={d.id} />
                    <SubmitButton variant="secondary">Xóa</SubmitButton>
                  </ActionForm>
                </li>
                ) : (
                <li key={d.id} className="py-4">
                  <ActionForm action={saveLuckyWinner} className="grid gap-3 md:grid-cols-[4.5rem_7rem_1fr_1fr_auto_auto] md:items-end">
                    <input type="hidden" name="id" value={d.id} />
                    <div>
                      <span className="block text-xs text-zinc-500">#{d.ordinal}</span>
                      <span className="font-mono text-2xl font-bold">{formatLuckySerial(d.serial, reels)}</span>
                    </div>
                    <div className="text-xs leading-snug text-zinc-500">
                      {formatDateTime(d.createdAt)}
                      <br />
                      Quay: {d.drawnBy.name}
                    </div>
                    <Field label="Tên giải thưởng">
                      <Input name="prizeName" maxLength={120} defaultValue={d.prizeName ?? ''} placeholder="vd. Giải Nhất" />
                    </Field>
                    <Field label="Chủ nhân">
                      <Input name="winnerName" maxLength={120} defaultValue={d.winnerName ?? ''} placeholder="vd. Minh Anh – Lớp Ấu 2" />
                    </Field>
                    <div className="pb-2">
                      <Checkbox name="claimed" label="Đã nhận giải" defaultChecked={d.claimedAt !== null} />
                      {d.claimedAt && <span className="block text-xs text-zinc-500">{formatDateTime(d.claimedAt)}</span>}
                    </div>
                    <SubmitButton variant="secondary">Lưu</SubmitButton>
                  </ActionForm>
                  {superAdmin && (
                    <details className="mt-2">
                      <summary className="inline-block cursor-pointer text-sm text-red-700 hover:underline">Xóa kết quả này…</summary>
                      <ActionForm
                        action={deleteLuckyResult}
                        className="mt-2 flex flex-wrap items-end gap-3 rounded-lg border border-red-200 bg-red-50/60 p-3"
                        confirmMessage={`Xóa kết quả số ${formatLuckySerial(d.serial, reels)} (#${d.ordinal})? Số này trở lại lồng quay, các số sau lùi thứ tự.`}
                      >
                        <input type="hidden" name="id" value={d.id} />
                        <Field label="Lý do *">
                          <Input name="reason" required minLength={3} maxLength={300} placeholder="vd. chủ nhân vắng mặt, quay lại" className="w-72" />
                        </Field>
                        <Field label="Mật khẩu của bạn *">
                          <Input name="password" type="password" required autoComplete="current-password" className="w-48" />
                        </Field>
                        <SubmitButton variant="danger">Xóa kết quả</SubmitButton>
                      </ActionForm>
                    </details>
                  )}
                </li>
                ),
              )}
            </ul>
          </>
        )}
      </Card>

      {superAdmin && draws.length > 0 && (
        <Card>
          <h2 className="font-semibold">Xóa kết quả, quay lại từ đầu</h2>
          <p className="mt-1 text-sm text-zinc-600">
            Xóa toàn bộ {draws.length} số đã trúng, mọi số trở lại lồng quay. Danh sách cũ được lưu trong Nhật ký.
          </p>
          <ActionForm
            action={resetLuckyDrawResults}
            className="mt-3 flex flex-wrap items-end gap-3"
            confirmMessage="Xóa toàn bộ kết quả quay số? Không hoàn tác được trên giao diện."
          >
            <Field label="Lý do *">
              <Input name="reason" required placeholder="vd. quay thử trước chương trình" maxLength={300} className="w-72" />
            </Field>
            <Field label="Mật khẩu của bạn *">
              <Input name="password" type="password" required autoComplete="current-password" className="w-48" />
            </Field>
            <SubmitButton variant="danger">Xóa kết quả</SubmitButton>
          </ActionForm>
        </Card>
      )}
    </div>
  );
}

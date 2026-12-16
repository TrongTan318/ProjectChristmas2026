import { ActionForm, SubmitButton } from '@/components/admin/ActionForm';
import { ImageField } from '@/components/admin/ImageField';
import { Card, Checkbox, Field, Input, PageHeader, Textarea } from '@/components/admin/ui';
import { isGreetingActive, resolveGreetingWindow } from '@/domain/greeting';
import { getVotingState } from '@/domain/voting';
import { formatDateTime, toLocalInput } from '@/lib/format';
import { isSuperAdmin, requireAdmin } from '@/server/auth';
import { getSiteSettings, requireActiveContest } from '@/server/contest';
import { getGreetingSettings, greetingWindowInput } from '@/server/greeting';
import { setVotingStatus, updateContest, updateGreeting, updateSiteSettings } from './actions';

function PasswordConfirm() {
  return (
    <Field label="Mật khẩu của bạn (xác nhận) *">
      <Input name="password" type="password" required autoComplete="current-password" className="max-w-xs" />
    </Field>
  );
}

export default async function SettingsPage() {
  const user = await requireAdmin();
  const superAdmin = isSuperAdmin(user);
  const contest = await requireActiveContest();
  const settings = await getSiteSettings(contest.id);
  const state = getVotingState(contest);
  const greeting = await getGreetingSettings(contest.id);
  const greetingInput = greetingWindowInput(greeting);
  const greetingRange = resolveGreetingWindow(greetingInput, contest.year);
  const greetingOn = isGreetingActive(greetingInput, contest.year, new Date());

  return (
    <div className="space-y-6">
      <PageHeader title="Cài đặt" />

      {superAdmin && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Trạng thái bình chọn">
            <p className="mb-4 text-sm">
              Hiện tại:{' '}
              <strong className={contest.votingStatus === 'OPEN' ? 'text-emerald-700' : 'text-red-700'}>
                {contest.votingStatus === 'OPEN' ? 'MỞ' : 'KHÓA'}
              </strong>
              {contest.votingStatus === 'OPEN' && state !== 'OPEN' && (
                <span className="ml-2 text-amber-700">({state === 'NOT_STARTED' ? 'chưa đến giờ mở' : 'đã quá giờ đóng'} — phiếu chưa được nhận)</span>
              )}
            </p>
            <ActionForm
              action={setVotingStatus}
              className="space-y-3"
              confirmMessage={contest.votingStatus === 'OPEN' ? 'KHÓA bình chọn ngay bây giờ?' : 'MỞ bình chọn ngay bây giờ?'}
            >
              <input type="hidden" name="status" value={contest.votingStatus === 'OPEN' ? 'LOCKED' : 'OPEN'} />
              <Field label="Lý do / ghi chú"><Input name="reason" maxLength={200} /></Field>
              <PasswordConfirm />
              <SubmitButton variant={contest.votingStatus === 'OPEN' ? 'danger' : 'primary'}>
                {contest.votingStatus === 'OPEN' ? '🔒 Khóa bình chọn' : '🔓 Mở bình chọn'}
              </SubmitButton>
            </ActionForm>
            <p className="mt-3 text-xs text-zinc-500">Phiếu chỉ được nhận khi trạng thái MỞ và đang trong khung giờ bình chọn bên dưới.</p>
          </Card>

          <Card title="Hiển thị kết quả">
            <p className="text-sm text-zinc-700">
              Số phiếu và bảng xếp hạng <strong>luôn công khai</strong> trên website, tự cập nhật mỗi 10 giây.
              Mục &quot;Tác phẩm được bình chọn nhiều nhất&quot; tự lấy 3 hang đá nhiều phiếu nhất; bảng xếp hạng cùng thứ tự (bằng phiếu thì lớp nhiều lượt xem đứng trên, vẫn đồng hạng).
            </p>
          </Card>

          <Card title="Thông tin cuộc thi & khung giờ bình chọn" className="lg:col-span-2">
            <ActionForm action={updateContest} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Tên cuộc thi *"><Input name="name" required defaultValue={contest.name} maxLength={200} /></Field>
                <Field label="Đơn vị tổ chức *"><Input name="organizer" required defaultValue={contest.organizer} maxLength={200} /></Field>
                <Field label="Năm"><Input name="year" type="number" defaultValue={contest.year} /></Field>
                <Field label="Mở bình chọn lúc (giờ VN)"><Input name="votingStartAt" type="datetime-local" defaultValue={toLocalInput(contest.votingStartAt)} /></Field>
                <Field label="Đóng bình chọn lúc (giờ VN)"><Input name="votingEndAt" type="datetime-local" defaultValue={toLocalInput(contest.votingEndAt)} /></Field>
              </div>
              <PasswordConfirm />
              <SubmitButton>Lưu thông tin cuộc thi</SubmitButton>
            </ActionForm>
          </Card>
        </div>
      )}

      <Card title="Màn chào Giáng Sinh (lời chúc)">
        <div id="loi-chuc" className="scroll-mt-24 space-y-4">
          <p className="text-sm text-zinc-700">
            Khách mở website sẽ thấy cảnh đêm Giáng Sinh và thiệp lời chúc trước, bấm &quot;Vào trang web&quot; để vào trang.
            Mỗi trình duyệt chỉ thấy 1 lần mỗi phiên; trang bình chọn (quét QR) không hiện.
          </p>
          <p className="text-sm">
            Hiện tại:{' '}
            <strong className={greetingOn ? 'text-emerald-700' : 'text-zinc-600'}>{greetingOn ? 'ĐANG HIỆN cho khách' : 'Chưa hiện'}</strong>
            {greeting.mode === 'auto' && (
              <span className="text-zinc-600">
                {' '}— tự bật từ {formatDateTime(greetingRange.startAt)} đến {formatDateTime(greetingRange.endAt)}
              </span>
            )}
          </p>
          <ActionForm action={updateGreeting} className="space-y-4">
            <fieldset className="flex flex-wrap gap-x-6 gap-y-2">
              <legend className="mb-1 text-sm font-medium text-zinc-800">Chế độ</legend>
              {([
                ['auto', 'Tự động theo giờ'],
                ['on', 'Bật ngay'],
                ['off', 'Tắt'],
              ] as const).map(([value, label]) => (
                <label key={value} className="inline-flex items-center gap-2 text-sm text-zinc-800">
                  <input type="radio" name="mode" value={value} defaultChecked={greeting.mode === value} className="h-4 w-4 accent-burgundy" />
                  {label}
                </label>
              ))}
            </fieldset>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Tự bật lúc (giờ VN)" hint="Để trống = 0h ngày 24/12">
                <Input name="startAt" type="datetime-local" defaultValue={toLocalInput(greetingInput.startAt)} />
              </Field>
              <Field label="Tự tắt lúc (giờ VN)" hint="Để trống = 23:59 ngày 25/12">
                <Input name="endAt" type="datetime-local" defaultValue={toLocalInput(greetingInput.endAt)} />
              </Field>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <SubmitButton>Lưu màn chào</SubmitButton>
              <a href="/admin/loi-chuc" target="_blank" rel="noopener" className="text-sm font-medium text-burgundy underline underline-offset-2">
                Xem thử màn chào
              </a>
            </div>
          </ActionForm>
        </div>
      </Card>

      <Card title="Nội dung website">
        <ActionForm action={updateSiteSettings} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tiêu đề lớn (khi chưa có banner)"><Input name="heroTitle" defaultValue={settings.heroTitle} maxLength={200} /></Field>
            <Field label="Phụ đề"><Input name="heroSubtitle" defaultValue={settings.heroSubtitle} maxLength={400} /></Field>
            <Field label="Tiêu đề phần giới thiệu"><Input name="introTitle" defaultValue={settings.introTitle} maxLength={200} /></Field>
            <Field label="Video giới thiệu (link YouTube)"><Input name="introVideoUrl" defaultValue={settings.introVideoUrl} maxLength={300} placeholder="https://www.youtube.com/watch?v=..." /></Field>
          </div>
          <ImageField
            name="heroImageKey"
            defaultKey={settings.heroImageKey}
            label="Ảnh nền trang chủ (ảnh ngang ~1920×1080, chủ thể ở giữa) — chỉ đổi nền, giữ nguyên chữ"
          />
          <Field label="Nội dung giới thiệu" hint="Xuống dòng 2 lần để tách đoạn"><Textarea name="introBody" rows={6} defaultValue={settings.introBody} maxLength={5000} /></Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Điện thoại liên hệ"><Input name="contactPhone" defaultValue={settings.contactPhone} maxLength={50} /></Field>
            <Field label="Email"><Input name="contactEmail" defaultValue={settings.contactEmail} maxLength={120} /></Field>
            <Field label="Địa chỉ"><Input name="address" defaultValue={settings.address} maxLength={300} /></Field>
            <Field label="Facebook"><Input name="facebookUrl" defaultValue={settings.facebookUrl} maxLength={300} /></Field>
            <Field label="YouTube"><Input name="youtubeUrl" defaultValue={settings.youtubeUrl} maxLength={300} /></Field>
            <Field label="Số sản phẩm trong Top"><Input name="rankingTopN" type="number" min={3} max={50} defaultValue={settings.rankingTopN} /></Field>
          </div>
          <Field label="Hướng dẫn hỗ trợ trên trang bình chọn"><Input name="voteHelp" defaultValue={settings.voteHelp} maxLength={500} /></Field>
          <fieldset id="giai-doan" className="scroll-mt-24 rounded-lg border border-zinc-200 p-4">
            <legend className="px-1 text-sm font-semibold">3 giai đoạn ảnh — mặc định cho các lớp (mỗi lớp tự đổi tên / ẩn ở trang Ảnh giai đoạn)</legend>
            <p className="mb-3 text-sm text-zinc-600">Bỏ chọn "Hiện trên website" để ẩn giai đoạn chưa tới; admin vẫn tải ảnh trước được.</p>
            <div className="grid gap-4 sm:grid-cols-3">
              {([1, 2, 3] as const).map((n) => (
                <div key={n} className="space-y-2">
                  <Field label={`Giai đoạn ${n} — tên`}>
                    <Input name={`stage${n}Title`} defaultValue={settings[`stage${n}Title`]} maxLength={80} placeholder={`Giai đoạn ${n}`} />
                  </Field>
                  <Field label="Mô tả ngắn">
                    <Input name={`stage${n}Note`} defaultValue={settings[`stage${n}Note`]} maxLength={200} placeholder="vd. Lên ý tưởng và phác thảo" />
                  </Field>
                  <Checkbox name={`stage${n}Enabled`} label="Hiện trên website" defaultChecked={settings[`stage${n}Enabled`]} />
                </div>
              ))}
            </div>
          </fieldset>
          <Field label="Mô tả SEO"><Input name="seoDescription" defaultValue={settings.seoDescription} maxLength={300} /></Field>
          <Checkbox name="effectsEnabled" label="Bật hiệu ứng tuyết rơi" defaultChecked={settings.effectsEnabled} />
          <div><SubmitButton>Lưu nội dung website</SubmitButton></div>
        </ActionForm>
      </Card>
    </div>
  );
}

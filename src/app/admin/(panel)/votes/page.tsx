import { ActionForm, SubmitButton } from '@/components/admin/ActionForm';
import { Badge, Card, Field, Input, PageHeader, Pagination, Select, Table } from '@/components/admin/ui';
import { formatSerial } from '@/domain/token';
import { formatDateTime } from '@/lib/format';
import { parseVoteFilters, voteFilterQuery, type VoteSearch } from '@/lib/vote-report';
import { isSuperAdmin, requireAdmin } from '@/server/auth';
import { requireActiveContest } from '@/server/contest';
import { prisma } from '@/server/db';
import { SUSPICIOUS_PER_IP, suspiciousIpHashes, voteWhere } from '@/server/services/vote-list';
import { invalidateVote, resetVote } from './actions';

const PAGE_SIZE = 50;

type Search = VoteSearch & { page?: string };

export default async function VotesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireAdmin();
  const superAdmin = isSuperAdmin(user);
  const contest = await requireActiveContest();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);

  const ipList = await suspiciousIpHashes(contest.id);
  const suspiciousIps = new Set(ipList);
  const where = voteWhere(contest.id, parseVoteFilters(sp), ipList);
  const filterQuery = voteFilterQuery(sp);

  const [votes, total, products] = await Promise.all([
    prisma.vote.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { product: { select: { name: true } }, token: { select: { serial: true } }, recordedBy: { select: { name: true } } },
    }),
    prisma.vote.count({ where }),
    prisma.product.findMany({ where: { contestId: contest.id, deletedAt: null }, orderBy: { name: 'asc' }, select: { id: true, name: true } }),
  ]);

  const makeHref = (p: number) => {
    const q = new URLSearchParams(filterQuery);
    q.set('page', String(p));
    return `/admin/votes?${q}`;
  };
  const exportHref = `/api/admin/votes/export${filterQuery.size ? `?${filterQuery}` : ''}`;

  return (
    <div className="space-y-6">
      <PageHeader title="Phiếu bầu" description={`${total} phiếu phù hợp bộ lọc`} />

      {ipList.length > 0 && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          ⚠ Có {ipList.length} địa chỉ mạng gửi từ {SUSPICIOUS_PER_IP} phiếu trở lên. Nếu đó là Wi-Fi nhà thờ thì là bình thường; hãy đối chiếu với thời gian và số seri trước khi hủy phiếu.
        </p>
      )}

      {superAdmin && (
        <Card>
          <h2 id="go-phieu" className="font-semibold">Gỡ phiếu (bầu nhầm / phiếu thử)</h2>
          <p className="mt-1 text-sm text-zinc-600">
            Nhập số seri in trên phiếu. Lượt bầu của phiếu đó bị xóa, phiếu quét hoặc nhập mã lại được như mới.
          </p>
          <ActionForm
            action={resetVote}
            className="mt-3 flex flex-wrap items-end gap-3"
            confirmMessage="Gỡ phiếu này? Lượt bầu sẽ bị xóa và phiếu dùng lại được."
          >
            <Field label="Số seri *">
              <Input name="serial" required defaultValue={sp.serial ?? ''} inputMode="numeric" placeholder="vd. 0123" className="w-32" />
            </Field>
            <Field label="Lý do *">
              <Input name="reason" required placeholder="vd. bầu nhầm, phiếu thử" maxLength={300} className="w-64" />
            </Field>
            <Field label="Mật khẩu của bạn *">
              <Input name="password" type="password" required autoComplete="current-password" className="w-48" />
            </Field>
            <SubmitButton>Gỡ để dùng lại</SubmitButton>
          </ActionForm>
        </Card>
      )}

      <form className="flex flex-wrap items-end gap-3" method="get">
        <Field label="Số seri">
          <Input name="serial" defaultValue={sp.serial ?? ''} inputMode="numeric" placeholder="vd. 0123" className="w-32" />
        </Field>
        <Field label="Sản phẩm">
          <Select name="product" defaultValue={sp.product ?? ''} className="w-56">
            <option value="">Tất cả</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
        <Field label="Trạng thái">
          <Select name="status" defaultValue={sp.status ?? ''} className="w-40">
            <option value="">Tất cả</option>
            <option value="VALID">Hợp lệ</option>
            <option value="INVALIDATED">Đã hủy</option>
          </Select>
        </Field>
        <Field label="Hình thức">
          <Select name="source" defaultValue={sp.source ?? ''} className="w-40">
            <option value="">Tất cả</option>
            <option value="ONLINE">Online</option>
            <option value="PAPER">Trực tiếp (giấy)</option>
          </Select>
        </Field>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" name="suspicious" value="1" defaultChecked={!!sp.suspicious} className="accent-burgundy" /> Chỉ phiếu nghi vấn
        </label>
        <button className="rounded-lg bg-zinc-800 px-4 py-2 text-sm text-white">Lọc</button>
        <a
          href={exportHref}
          className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-800 hover:bg-zinc-50"
          title="Tải Excel các phiếu đúng bộ lọc đang áp dụng (bấm Lọc trước nếu vừa đổi bộ lọc)"
        >
          ⬇ Xuất Excel phiếu đã bầu
        </a>
      </form>

      <Table>
        <thead>
          <tr><th>Thời gian</th><th>Seri</th><th>Sản phẩm</th><th>Nguồn</th><th>Trạng thái</th><th>Thiết bị</th>{superAdmin && <th>Thao tác</th>}</tr>
        </thead>
        <tbody>
          {votes.map((v) => (
            <tr key={v.id} className={v.ipHash && suspiciousIps.has(v.ipHash) ? 'bg-amber-50/60' : undefined}>
              <td className="whitespace-nowrap text-zinc-600">{formatDateTime(v.createdAt)}</td>
              <td className="font-mono">{formatSerial(v.token.serial)}</td>
              <td className="font-medium">{v.product.name}</td>
              <td className="whitespace-nowrap">
                {v.source === 'PAPER' ? <Badge tone="amber">Trực tiếp</Badge> : <Badge tone="blue">Online</Badge>}
                {v.recordedBy && <p className="mt-1 text-xs text-zinc-500">Quét: {v.recordedBy.name}</p>}
                {v.replacedOnlineProductId && <p className="mt-1 text-xs text-orange-700">Thay phiếu online</p>}
              </td>
              <td>
                {v.status === 'VALID' ? <Badge tone="green">Hợp lệ</Badge> : <Badge tone="red">Đã hủy</Badge>}
                {v.invalidReason && <p className="mt-1 text-xs text-zinc-500">{v.invalidReason}</p>}
              </td>
              <td className="max-w-48 truncate text-xs text-zinc-500" title={v.userAgent ?? ''}>
                {v.ipHash ? `#${v.ipHash.slice(0, 6)}` : ''} {v.userAgent?.slice(0, 40)}
              </td>
              {superAdmin && (
                <td className="space-y-1">
                  {/* Điền sẵn seri vào ô "Gỡ phiếu" ở đầu trang */}
                  <a href={`/admin/votes?serial=${formatSerial(v.token.serial)}#go-phieu`} className="block text-sm text-blue-700 hover:underline">
                    Gỡ phiếu…
                  </a>
                  {/* Hủy: gian lận → không tính phiếu, phiếu khóa vĩnh viễn */}
                  {v.status === 'VALID' && (
                    <details>
                      <summary className="cursor-pointer text-sm text-red-600">Hủy…</summary>
                      <ActionForm action={invalidateVote} className="mt-2 w-64 space-y-2" confirmMessage="Hủy phiếu bầu này?">
                        <input type="hidden" name="id" value={v.id} />
                        <Input name="reason" required placeholder="Lý do hủy" maxLength={300} />
                        <Input name="password" type="password" required placeholder="Mật khẩu xác nhận" autoComplete="current-password" />
                        <SubmitButton variant="danger">Xác nhận hủy</SubmitButton>
                      </ActionForm>
                    </details>
                  )}
                </td>
              )}
            </tr>
          ))}
          {votes.length === 0 && <tr><td colSpan={6} className="py-8 text-center text-zinc-500">Chưa có phiếu bầu.</td></tr>}
        </tbody>
      </Table>
      <Pagination page={page} totalPages={Math.ceil(total / PAGE_SIZE)} makeHref={makeHref} />
      <Card>
        <p className="text-sm text-zinc-600">
          <strong>Gỡ phiếu</strong>: dùng khi người dân bầu nhầm hoặc phiếu thử nghiệm — xóa lượt bầu, phiếu quét lại được.{' '}
          <strong>Hủy</strong>: dùng khi gian lận — phiếu không được tính và khóa vĩnh viễn. Cả hai đều cần mật khẩu và được ghi vào Nhật ký.
        </p>
        <p className="mt-2 text-sm text-zinc-600">
          Hệ thống không lưu địa chỉ IP thô — chỉ lưu mã băm (#xxxxxx) để phát hiện nhiều phiếu từ cùng một mạng.
        </p>
      </Card>
    </div>
  );
}

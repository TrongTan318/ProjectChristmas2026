/**
 * Phiếu giấy (tích hợp DB): phiếu giấy được ưu tiên hơn phiếu online cùng mã, xóa trả lại online,
 * Excel phiếu đã bầu. Mã TCxx khớp file QC "tình huống quét phiếu giấy".
 * Dùng database riêng cho test — các bảng sẽ bị xóa dữ liệu.
 */
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// audit() đọc IP / user-agent từ request Next.js; ngoài request thì giả lập header rỗng.
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));

const toArrayBuffer = (b: Buffer): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

const enabled = !!process.env.DATABASE_URL && process.env.RUN_INTEGRATION === 'true';

describe.skipIf(!enabled)('Phiếu giấy ưu tiên hơn online (tích hợp DB)', async () => {
  process.env.SESSION_SECRET ??= 's'.repeat(40);
  process.env.TOKEN_SECRET ??= 't'.repeat(40);
  process.env.IP_SALT ??= 'i'.repeat(20);

  const { prisma } = await import('@/server/db');
  const { castVote, checkToken } = await import('@/server/services/voting');
  const { createTokenBatch } = await import('@/server/services/tokens');
  const paper = await import('@/server/services/paper-votes');
  const { buildAllTicketsWorkbook, buildVotesWorkbook } = await import('@/server/reports/excel');
  const revoke = await import('@/server/services/paper-revoke');
  const { getResults } = await import('@/server/services/results');
  const { invalidate } = await import('@/server/cache');

  let contestId = '';
  let A = '';
  let B = '';
  let C = '';
  let userId = '';
  let otherUserId = '';
  let ip = 0;
  const meta = { ipHash: 'test', userAgent: 'vitest' };

  async function reset() {
    await prisma.$executeRawUnsafe(
      'TRUNCATE votes, vote_tokens, token_batches, product_images, product_videos, products, teams, settings, contests, audit_logs, users, roles RESTART IDENTITY CASCADE',
    );
  }

  beforeAll(async () => {
    await reset();
    await prisma.role.create({ data: { code: 'SUPER_ADMIN', name: 'Super Admin' } });
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe('TRUNCATE votes, vote_tokens, token_batches, products, teams, contests, audit_logs CASCADE');
    const role = await prisma.role.findUniqueOrThrow({ where: { code: 'SUPER_ADMIN' } });
    const mk = (email: string, name: string) =>
      prisma.user.upsert({ where: { email }, create: { email, name, passwordHash: 'x', roleId: role.id }, update: {} });
    userId = (await mk('a@t.vn', 'Minh')).id;
    otherUserId = (await mk('b@t.vn', 'Lan')).id;
    const contest = await prisma.contest.create({
      data: { slug: `c-${Date.now()}`, name: 'Test', organizer: 'Test', year: 2026, isActive: true, votingStatus: 'OPEN' },
    });
    contestId = contest.id;
    const ids: string[] = [];
    for (const cls of ['A', 'B', 'C']) {
      const team = await prisma.team.create({ data: { contestId, name: null, className: `Lớp ${cls}` } });
      const p = await prisma.product.create({ data: { contestId, teamId: team.id, name: `SP ${cls}`, slug: `sp-${cls}`, status: 'PUBLISHED' } });
      ids.push(p.id);
    }
    [A, B, C] = ids as [string, string, string];
  });

  afterAll(async () => {
    await reset();
    await prisma.$disconnect();
  });

  const issue = async () => (await createTokenBatch({ contestId, quantity: 1, zoneId: null, label: 'test', userId })).ballots[0]!;
  async function voteOnline(token: string, productId: string) {
    const c = await checkToken(token, `10.1.0.${++ip}`);
    if (!c.ok) throw new Error(c.code);
    await castVote({ tid: c.tokenId, cid: c.contestId, serial: c.serial }, productId, meta);
  }
  const counts = async () => {
    const g = await prisma.vote.groupBy({ by: ['productId'], where: { contestId, status: 'VALID' }, _count: { _all: true } });
    const m = new Map(g.map((x) => [x.productId, x._count._all]));
    return { A: m.get(A) ?? 0, B: m.get(B) ?? 0, C: m.get(C) ?? 0 };
  };
  const only = async () => prisma.vote.findFirstOrThrow({ where: { contestId } });

  it('TC01: phiếu chưa dùng → ghi phiếu giấy', async () => {
    const b = await issue();
    const r = await paper.recordPaperVote(contestId, userId, A, `https://x.vn/v/${b.token}`);
    expect(r.kind).toBe('recorded');
    expect(await counts()).toEqual({ A: 1, B: 0, C: 0 });
    expect(await only()).toMatchObject({ source: 'PAPER', recordedById: userId, replacedOnlineProductId: null });
  });

  it('TC02 + TC20: thay phiếu online lớp khác, xóa phiếu giấy thì trả lại online', async () => {
    const b = await issue();
    await voteOnline(b.token, B);
    const onlineAt = (await only()).createdAt;

    const r = await paper.recordPaperVote(contestId, userId, A, b.token);
    expect(r).toMatchObject({ kind: 'replaced', sameClass: false, productLabel: 'Lớp A', replacedOnlineLabel: 'Lớp B', ownEditable: true });
    expect(await counts()).toEqual({ A: 1, B: 0, C: 0 });
    expect(await prisma.vote.count()).toBe(1);
    expect(await only()).toMatchObject({ source: 'PAPER', productId: A, replacedOnlineProductId: B, replacedOnlineAt: onlineAt });
    expect(await prisma.auditLog.count({ where: { action: 'vote.paper.override' } })).toBe(1);

    const voteId = (await only()).id;
    const del = await paper.removeVote(contestId, userId, voteId, { elevated: false, reason: null });
    expect(del.restoredOnline).toBe('Lớp B');
    expect(await counts()).toEqual({ A: 0, B: 1, C: 0 });
    expect(await only()).toMatchObject({ source: 'ONLINE', productId: B, recordedById: null, replacedOnlineProductId: null, createdAt: onlineAt });
    expect((await prisma.voteToken.findFirstOrThrow()).status).toBe('USED');
  });

  it('TC03 + TC21: online cùng lớp → xác nhận bằng phiếu giấy, số phiếu không đổi', async () => {
    const b = await issue();
    await voteOnline(b.token, A);
    const r = await paper.recordPaperVote(contestId, userId, A, b.token);
    expect(r).toMatchObject({ kind: 'replaced', sameClass: true });
    expect(await counts()).toEqual({ A: 1, B: 0, C: 0 });
    const del = await paper.removeVote(contestId, userId, (await only()).id, { elevated: false, reason: null });
    expect(del.restoredOnline).toBe('Lớp A');
    expect(await only()).toMatchObject({ source: 'ONLINE', productId: A });
  });

  it('TC04 / TC05 / TC14: quét lại phiếu giấy không ghi đè', async () => {
    const b = await issue();
    await voteOnline(b.token, B);
    await paper.recordPaperVote(contestId, userId, A, b.token); // thay online
    expect((await paper.recordPaperVote(contestId, otherUserId, A, b.token)).kind).toBe('same');
    const other = await paper.recordPaperVote(contestId, otherUserId, C, b.token);
    expect(other).toMatchObject({ kind: 'other', productLabel: 'Lớp A', replacedOnlineLabel: 'Lớp B', ownEditable: false });
    expect(await counts()).toEqual({ A: 1, B: 0, C: 0 });
    expect(await prisma.auditLog.count({ where: { action: 'vote.paper.override' } })).toBe(1);
  });

  it('TC06: lượt bầu online đã bị hủy → không tự khôi phục', async () => {
    const b = await issue();
    await voteOnline(b.token, B);
    await prisma.vote.updateMany({ data: { status: 'INVALIDATED', invalidReason: 'nghi gian lận' } });
    expect((await paper.recordPaperVote(contestId, userId, A, b.token)).kind).toBe('invalidated');
    expect(await only()).toMatchObject({ source: 'ONLINE', productId: B, status: 'INVALIDATED' });
  });

  it('TC13: đã quét giấy thì không bầu online được nữa', async () => {
    const b = await issue();
    await paper.recordPaperVote(contestId, userId, A, b.token);
    expect(await checkToken(b.token, '10.2.0.1')).toMatchObject({ ok: false, code: 'TOKEN_USED' });
  });

  it('TC18: phiếu người khác quét → không tự xóa được', async () => {
    const b = await issue();
    await paper.recordPaperVote(contestId, userId, A, b.token);
    await expect(paper.removeVote(contestId, otherUserId, (await only()).id, { elevated: false, reason: null })).rejects.toThrow(/30 phút/);
  });

  it('TC22: chuyển lớp phiếu đã thay online, xóa sau đó vẫn trả về lớp online gốc', async () => {
    const b = await issue();
    await voteOnline(b.token, B);
    await paper.recordPaperVote(contestId, userId, A, b.token);
    const id = (await only()).id;
    await paper.moveVote(contestId, userId, id, C, { elevated: false, reason: null });
    expect(await only()).toMatchObject({ productId: C, replacedOnlineProductId: B });
    await paper.removeVote(contestId, userId, id, { elevated: false, reason: null });
    expect(await counts()).toEqual({ A: 0, B: 1, C: 0 });
  });

  it('TC24–TC30: Excel phiếu đã bầu ghi hình thức, chi tiết và tổng hợp theo lớp', async () => {
    const [b1, b2, b3, b4] = [await issue(), await issue(), await issue(), await issue()];
    await voteOnline(b1.token, A); // online thường
    await paper.recordPaperVote(contestId, userId, A, b2.token); // giấy thường
    await voteOnline(b3.token, B);
    await paper.recordPaperVote(contestId, userId, A, b3.token); // giấy thay online B
    await voteOnline(b4.token, C);
    await prisma.vote.updateMany({ where: { productId: C }, data: { status: 'INVALIDATED', invalidReason: 'thử' } });

    const contest = await prisma.contest.findUniqueOrThrow({ where: { id: contestId } });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(toArrayBuffer(await buildVotesWorkbook(contest, { suspicious: false })));
    const rows = wb.getWorksheet('Phiếu đã bầu')!.getSheetValues().slice(2) as unknown[][];
    expect(rows).toHaveLength(4);
    const byMethod = rows.map((r) => [r[4], r[6], String(r[7]), String(r[8] ?? ''), r[9]]);
    expect(byMethod).toContainEqual(['Lớp A', 'Online', 'Người bầu quét QR hoặc nhập mã trên website', '', 'Hợp lệ']);
    expect(byMethod).toContainEqual(['Lớp A', 'Trực tiếp', 'Admin quét QR / nhập mã tại trang Quét phiếu giấy', 'Minh', 'Hợp lệ']);
    expect(byMethod.find((r) => String(r[2]).includes('Thay phiếu online cho Lớp B'))?.[1]).toBe('Trực tiếp');
    expect(byMethod.find((r) => r[4] === 'Đã hủy')?.[0]).toBe('Lớp C');

    const sum = wb.getWorksheet('Tổng hợp theo lớp')!;
    const val = (row: number, col: number) => sum.getRow(row).getCell(col).value;
    // Lớp A: 1 online + 2 trực tiếp (1 thay từ online); B: 0; C: phiếu đã hủy không đếm.
    expect([val(2, 1), val(2, 3), val(2, 4), val(2, 5), val(2, 6)]).toEqual(['Lớp A', 1, 2, 1, 3]);
    expect([val(3, 1), val(3, 6)]).toEqual(['Lớp B', 0]);
    expect([val(4, 1), val(4, 6)]).toEqual(['Lớp C', 0]);
    expect([val(5, 1), val(5, 6)]).toEqual(['Tổng cộng', 3]);

    // Bộ lọc hình thức: chỉ phiếu trực tiếp.
    const wb2 = new ExcelJS.Workbook();
    await wb2.xlsx.load(toArrayBuffer(await buildVotesWorkbook(contest, { suspicious: false, source: 'PAPER' })));
    expect(wb2.getWorksheet('Phiếu đã bầu')!.rowCount).toBe(3);
  });
  it('Excel toàn bộ phiếu: mỗi phiếu một dòng, 2 cột Bầu online / Quét ở admin, thống kê khớp', async () => {
    const b = [await issue(), await issue(), await issue(), await issue(), await issue(), await issue()];
    // b0 chưa dùng
    await voteOnline(b[1]!.token, A); // online
    await paper.recordPaperVote(contestId, userId, B, b[2]!.token); // quét admin
    await voteOnline(b[3]!.token, C);
    await paper.recordPaperVote(contestId, userId, A, b[3]!.token); // giấy thay online C
    await voteOnline(b[4]!.token, C);
    await prisma.vote.updateMany({ where: { tokenId: (await prisma.voteToken.findFirstOrThrow({ where: { serial: b[4]!.serial } })).id }, data: { status: 'INVALIDATED', invalidReason: 'thử', invalidatedById: otherUserId, invalidatedAt: new Date() } });
    await prisma.voteToken.updateMany({ where: { serial: b[5]!.serial }, data: { status: 'REVOKED', revokeReason: 'mất phiếu' } });

    const contest = await prisma.contest.findUniqueOrThrow({ where: { id: contestId } });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(toArrayBuffer(await buildAllTicketsWorkbook(contest)));
    const sheet = wb.getWorksheet('Toàn bộ phiếu')!;
    expect(sheet.rowCount).toBe(7);
    const head = (sheet.getRow(1).values as unknown[]).slice(1);
    const col = (name: string) => head.indexOf(name) + 1;
    const cell = (r: number, name: string) => String(sheet.getRow(r).getCell(col(name)).value ?? '');
    const row = (i: number) => ({
      state: cell(i + 2, 'Tình trạng'),
      online: cell(i + 2, 'Bầu online'),
      onlineDetail: cell(i + 2, 'Chi tiết online'),
      admin: cell(i + 2, 'Quét ở admin'),
      adminDetail: cell(i + 2, 'Chi tiết quét'),
      counted: cell(i + 2, 'Lớp được tính'),
    });
    expect(row(0)).toMatchObject({ state: 'Chưa dùng', online: 'Không', admin: 'Không', counted: '' });
    expect(row(1)).toMatchObject({ state: 'Đã bầu online', online: 'Có', admin: 'Không', counted: 'Lớp A' });
    expect(row(2)).toMatchObject({ state: 'Đã quét giấy', online: 'Không', admin: 'Có', counted: 'Lớp B' });
    expect(row(2).adminDetail).toContain('Minh');
    expect(row(3)).toMatchObject({ state: 'Giấy thay online lớp khác', online: 'Có', admin: 'Có', counted: 'Lớp A' });
    expect(row(3).onlineDetail).toContain('Lớp C');
    expect(row(4)).toMatchObject({ state: 'Lượt bầu đã hủy', online: 'Có', counted: '' });
    expect(cell(6, 'Lý do hủy lượt bầu')).toBe('thử');
    expect(cell(6, 'Người hủy')).toBe('Lan');
    expect(row(5)).toMatchObject({ state: 'Phiếu vô hiệu', counted: '' });
    expect(cell(7, 'Lý do vô hiệu')).toBe('mất phiếu');

    const stats = wb.getWorksheet('Thống kê')!;
    const statOf = (k: string) => {
      for (let r = 2; r <= stats.rowCount; r++) if (stats.getRow(r).getCell(1).value === k) return stats.getRow(r).getCell(2).value;
      return undefined;
    };
    expect(statOf('Tổng số phiếu đã in')).toBe(6);
    expect(statOf('Bầu online = Có')).toBe(3);
    expect(statOf('Quét ở admin = Có')).toBe(2);
    expect(statOf('Có cả online và quét admin')).toBe(1);
    expect(statOf('Phiếu được tính (hợp lệ)')).toBe(3);

    const sum = wb.getWorksheet('Tổng hợp theo lớp')!;
    expect([sum.getRow(5).getCell(1).value, sum.getRow(5).getCell(6).value]).toEqual(['Tổng cộng', 3]);
  });
  /* ---------- Chế độ Phiếu hủy + phiếu vô hiệu không tồn tại trong kết quả ---------- */

  const tokenOf = async (serial: number) => prisma.voteToken.findFirstOrThrow({ where: { contestId, serial }, include: { vote: true } });
  const results = async () => {
    invalidate('r:');
    return getResults(contestId);
  };

  it('vé hủy: đúng người mới dùng được, sai người / vé giả bị từ chối', async () => {
    const { grant } = await revoke.issueRevokeGrant(userId, 'Phiếu rách');
    expect(await revoke.verifyRevokeGrant(grant, userId)).toBe('Phiếu rách');
    await expect(revoke.verifyRevokeGrant(grant, otherUserId)).rejects.toThrow(/hết hạn/);
    await expect(revoke.verifyRevokeGrant(grant.slice(0, -2) + 'xx', userId)).rejects.toThrow(/hết hạn/);
  });

  it('quét hủy phiếu chưa dùng → vô hiệu; gỡ hủy → về chưa dùng', async () => {
    const b = await issue();
    const r = await revoke.revokeScannedTicket(contestId, userId, `https://x.vn/v/${b.token}`, 'Phiếu rách');
    expect(r).toMatchObject({ kind: 'revoked', voidedLabel: null, undoable: true });
    expect(await tokenOf(b.serial)).toMatchObject({ status: 'REVOKED', revokeReason: 'Phiếu rách', revokedById: userId });
    expect((await revoke.revokeScannedTicket(contestId, userId, b.token, 'x')).kind).toBe('already_revoked');

    const list = await revoke.listMyRecentRevokes(contestId, userId);
    expect(list).toHaveLength(1);
    await revoke.undoRevoke(contestId, userId, list[0]!.tokenId);
    expect(await tokenOf(b.serial)).toMatchObject({ status: 'ACTIVE', revokedById: null, revokeReason: null });
    expect(await prisma.auditLog.count({ where: { action: { in: ['token.revoke.scan', 'token.revoke.undo'] } } })).toBe(2);
  });

  it('quét hủy phiếu đã bầu → hủy luôn lượt bầu (lớp −1); gỡ hủy → khôi phục lượt bầu', async () => {
    const b = await issue();
    await voteOnline(b.token, B);
    expect(await counts()).toEqual({ A: 0, B: 1, C: 0 });

    const r = await revoke.revokeScannedTicket(contestId, userId, b.token, 'Phiếu không hợp lệ');
    expect(r).toMatchObject({ kind: 'revoked', voidedLabel: 'Lớp B' });
    expect(await counts()).toEqual({ A: 0, B: 0, C: 0 });
    expect((await tokenOf(b.serial)).vote).toMatchObject({ status: 'INVALIDATED', invalidReason: 'Phiếu hủy: Phiếu không hợp lệ' });
    expect((await results()).ranking.find((x) => x.productId === B)?.votes).toBe(0);

    await revoke.undoRevoke(contestId, userId, (await tokenOf(b.serial)).id);
    expect(await counts()).toEqual({ A: 0, B: 1, C: 0 });
    expect(await tokenOf(b.serial)).toMatchObject({ status: 'USED' });
    expect((await tokenOf(b.serial)).vote).toMatchObject({ status: 'VALID', invalidReason: null });
  });

  it('gỡ hủy: người khác hoặc quá 30 phút thì không được; hủy theo dải seri không gỡ được', async () => {
    const [b1, b2, b3] = [await issue(), await issue(), await issue()];
    await revoke.revokeScannedTicket(contestId, userId, b1.token, 'Phiếu hủy');
    const t1 = await tokenOf(b1.serial);
    await expect(revoke.undoRevoke(contestId, otherUserId, t1.id)).rejects.toThrow(/30 phút/);

    await revoke.revokeScannedTicket(contestId, userId, b2.token, 'Phiếu hủy');
    const t2 = await tokenOf(b2.serial);
    await prisma.voteToken.update({ where: { id: t2.id }, data: { revokedAt: new Date(Date.now() - 31 * 60_000) } });
    await expect(revoke.undoRevoke(contestId, userId, t2.id)).rejects.toThrow(/30 phút/);

    // Vô hiệu theo dải seri ở trang Quản lý phiếu: không có người hủy → vĩnh viễn.
    await prisma.voteToken.updateMany({ where: { serial: b3.serial }, data: { status: 'REVOKED', revokedAt: new Date(), revokeReason: 'mất' } });
    await expect(revoke.undoRevoke(contestId, userId, (await tokenOf(b3.serial)).id)).rejects.toThrow(/30 phút/);
  });

  it('kết quả: phiếu vô hiệu không vào tổng, lượt bầu gắn với phiếu vô hiệu không được đếm', async () => {
    const [b1, b2, b3] = [await issue(), await issue(), await issue()];
    await voteOnline(b1.token, A);
    await voteOnline(b2.token, A);
    // Dữ liệu lạ: phiếu vô hiệu mà lượt bầu vẫn hợp lệ → vẫn không tính.
    await prisma.voteToken.updateMany({ where: { serial: b2.serial }, data: { status: 'REVOKED' } });
    await prisma.voteToken.updateMany({ where: { serial: b3.serial }, data: { status: 'REVOKED' } });

    const r = await results();
    expect(r.totals).toMatchObject({ issued: 1, used: 1, remaining: 0, validVotes: 1, invalidVotes: 0 });
    expect(r.totals).not.toHaveProperty('revoked');
    expect(r.ranking.find((x) => x.productId === A)?.votes).toBe(1);
  });
});

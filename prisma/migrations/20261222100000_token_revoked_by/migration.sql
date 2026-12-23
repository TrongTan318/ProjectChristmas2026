-- Chế độ "Phiếu hủy" ở trang Quét phiếu giấy: lưu người vô hiệu phiếu (tự gỡ trong 30 phút).
ALTER TABLE "vote_tokens" ADD COLUMN "revoked_by_id" TEXT;

CREATE INDEX "vote_tokens_revoked_by_id_revoked_at_idx" ON "vote_tokens"("revoked_by_id", "revoked_at");

ALTER TABLE "vote_tokens" ADD CONSTRAINT "vote_tokens_revoked_by_id_fkey" FOREIGN KEY ("revoked_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

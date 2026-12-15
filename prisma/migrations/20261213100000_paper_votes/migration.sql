-- Phiếu giấy: admin quét QR phiếu bỏ thùng để ghi lượt bầu cho lớp.
CREATE TYPE "VoteSource" AS ENUM ('ONLINE', 'PAPER');

ALTER TABLE "votes" ADD COLUMN "source" "VoteSource" NOT NULL DEFAULT 'ONLINE';
ALTER TABLE "votes" ADD COLUMN "recorded_by_id" TEXT;

CREATE INDEX "votes_recorded_by_id_created_at_idx" ON "votes"("recorded_by_id", "created_at");

ALTER TABLE "votes" ADD CONSTRAINT "votes_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

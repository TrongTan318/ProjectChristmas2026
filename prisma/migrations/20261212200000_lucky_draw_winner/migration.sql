-- Kết quả quay số: tên giải thưởng, chủ nhân, thời điểm nhận giải (admin nhập).
ALTER TABLE "lucky_draws" ADD COLUMN "prize_name" TEXT;
ALTER TABLE "lucky_draws" ADD COLUMN "winner_name" TEXT;
ALTER TABLE "lucky_draws" ADD COLUMN "claimed_at" TIMESTAMP(3);

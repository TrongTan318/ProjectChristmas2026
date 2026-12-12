-- Quay số may mắn: các số seri phiếu đã trúng (một phiếu không trúng 2 lần).
CREATE TABLE "lucky_draws" (
    "id" TEXT NOT NULL,
    "contest_id" TEXT NOT NULL,
    "token_id" TEXT NOT NULL,
    "serial" INTEGER NOT NULL,
    "drawn_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lucky_draws_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "lucky_draws_token_id_key" ON "lucky_draws"("token_id");
CREATE UNIQUE INDEX "lucky_draws_contest_id_serial_key" ON "lucky_draws"("contest_id", "serial");
CREATE INDEX "lucky_draws_contest_id_created_at_idx" ON "lucky_draws"("contest_id", "created_at");

ALTER TABLE "lucky_draws" ADD CONSTRAINT "lucky_draws_contest_id_fkey" FOREIGN KEY ("contest_id") REFERENCES "contests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "lucky_draws" ADD CONSTRAINT "lucky_draws_token_id_fkey" FOREIGN KEY ("token_id") REFERENCES "vote_tokens"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "lucky_draws" ADD CONSTRAINT "lucky_draws_drawn_by_id_fkey" FOREIGN KEY ("drawn_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

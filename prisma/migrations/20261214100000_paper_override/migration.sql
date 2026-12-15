-- Phiếu giấy được ưu tiên hơn phiếu online cùng mã: lưu lượt bầu online cũ đã bị thay.
ALTER TABLE "votes" ADD COLUMN "replaced_online_product_id" TEXT;
ALTER TABLE "votes" ADD COLUMN "replaced_online_at" TIMESTAMP(3);

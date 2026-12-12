-- Chế độ quay thử: lượt quay thử bị xóa khi tắt chế độ, không hiện ở /ket-qua.
ALTER TABLE "lucky_draws" ADD COLUMN "is_test" BOOLEAN NOT NULL DEFAULT false;

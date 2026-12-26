-- ĐVT thêm ngoài unit / unit_2: lưu mã vạch + tỷ lệ quy đổi trên product_barcodes.
-- 1 đơn vị của dòng này = ratio × ĐVT cơ sở (products.unit).
-- Không áp dụng tự động lên production từ agent; chạy khi triển khai.

ALTER TABLE public.product_barcodes
  ADD COLUMN IF NOT EXISTS ratio numeric;

COMMENT ON COLUMN public.product_barcodes.ratio IS
  'Tỷ lệ quy đổi: 1 ĐVT (cột unit) = ratio × products.unit. NULL = chưa khai báo.';

NOTIFY pgrst, 'reload schema';

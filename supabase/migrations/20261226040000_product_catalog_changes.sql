-- Lịch sử nhân viên soạn hàng đổi mã vạch hoặc thêm ĐVT.
-- Dùng để xuất danh sách cập nhật MISA. Không sửa số lượng đơn.

ALTER TABLE public.product_barcodes
  ADD COLUMN IF NOT EXISTS ratio numeric;

COMMENT ON COLUMN public.product_barcodes.ratio IS
  'Tỷ lệ quy đổi: 1 ĐVT (cột unit) = ratio × products.unit. NULL = chưa khai báo.';

CREATE TABLE IF NOT EXISTS public.product_catalog_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_slug text NOT NULL,
  product_name text,
  change_kind text NOT NULL CHECK (change_kind IN ('barcode_replace', 'unit_add')),
  unit text NOT NULL,
  base_unit text,
  ratio numeric,
  old_barcode text,
  new_barcode text,
  order_code text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  misa_status text NOT NULL DEFAULT 'pending' CHECK (misa_status IN ('pending', 'updated')),
  misa_marked_at timestamptz,
  misa_marked_by text
);

CREATE INDEX IF NOT EXISTS product_catalog_changes_status_created_idx
  ON public.product_catalog_changes (misa_status, created_at DESC);

CREATE INDEX IF NOT EXISTS product_catalog_changes_slug_idx
  ON public.product_catalog_changes (product_slug);

ALTER TABLE public.product_catalog_changes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Warehouse staff read catalog changes" ON public.product_catalog_changes;
CREATE POLICY "Warehouse staff read catalog changes"
  ON public.product_catalog_changes
  FOR SELECT
  TO authenticated
  USING (public.can_access_admin(auth.uid()));

DROP POLICY IF EXISTS "Warehouse staff insert catalog changes" ON public.product_catalog_changes;
CREATE POLICY "Warehouse staff insert catalog changes"
  ON public.product_catalog_changes
  FOR INSERT
  TO authenticated
  WITH CHECK (public.can_access_admin(auth.uid()));

DROP POLICY IF EXISTS "Warehouse staff mark catalog changes" ON public.product_catalog_changes;
CREATE POLICY "Warehouse staff mark catalog changes"
  ON public.product_catalog_changes
  FOR UPDATE
  TO authenticated
  USING (public.can_access_admin(auth.uid()))
  WITH CHECK (public.can_access_admin(auth.uid()));

GRANT SELECT, INSERT, UPDATE ON public.product_catalog_changes TO authenticated;
GRANT ALL ON public.product_catalog_changes TO service_role;

NOTIFY pgrst, 'reload schema';

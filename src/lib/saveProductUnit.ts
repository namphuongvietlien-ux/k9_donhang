/**
 * Lưu ĐVT mới / ĐVT quy đổi + mã vạch vào danh mục.
 * Ưu tiên cột sẵn có trên products (unit, unit_2, barcode, barcode_2, unit_2_ratio).
 * ĐVT thứ 3 trở đi ghi vào product_barcodes (kèm ratio nếu cột đã có).
 */
import { supabase } from "@/integrations/supabase/client";
import { normalizeOrderCodeText } from "@/lib/packingWindows";
import {
  demoSaveProductUnit,
  isPhonePackDemo,
} from "@/lib/phonePackDemo";

export type SaveProductUnitInput = {
  slug: string;
  unit: string;
  barcode: string;
  /** 1 ĐVT này = ratio × ĐVT cơ sở */
  ratio: number;
};

function foldUnit(u: string): string {
  return u.trim().toLowerCase();
}

export async function saveProductUnitBarcode(
  input: SaveProductUnitInput,
): Promise<{ storedOn: "unit" | "unit_2" | "product_barcodes" }> {
  const slug = normalizeOrderCodeText(input.slug);
  const unit = String(input.unit || "").trim();
  const barcode = String(input.barcode || "").trim();
  const ratio = Number(input.ratio);
  if (!slug) throw new Error("Thiếu mã hàng.");
  if (!unit) throw new Error("Nhập đơn vị tính.");
  if (!Number.isFinite(ratio) || ratio <= 0) {
    throw new Error("Tỷ lệ quy đổi phải lớn hơn 0.");
  }

  if (isPhonePackDemo()) {
    demoSaveProductUnit({
      slug,
      unit,
      barcode,
      ratio,
      baseUnit: "",
    });
    return { storedOn: "unit_2" };
  }

  const { data, error } = await supabase
    .from("products")
    .select("id, slug, unit, barcode, unit_2, barcode_2, unit_2_ratio")
    .ilike("slug", slug)
    .limit(8);
  if (error) throw error;
  const product = ((data as {
    id: string;
    slug: string;
    unit: string | null;
    barcode: string | null;
    unit_2: string | null;
    barcode_2: string | null;
    unit_2_ratio: number | null;
  }[]) || []).find((row) => normalizeOrderCodeText(row.slug) === slug);
  if (!product) throw new Error(`Không tìm thấy mã hàng ${slug} trong danh mục.`);

  const baseUnit = String(product.unit || "").trim();
  let storedOn: "unit" | "unit_2" | "product_barcodes" = "product_barcodes";

  if (!baseUnit || foldUnit(unit) === foldUnit(baseUnit)) {
    const patch: Record<string, unknown> = {};
    if (!baseUnit) patch.unit = unit;
    if (barcode) patch.barcode = barcode;
    if (Object.keys(patch).length) {
      const { error: upErr } = await supabase
        .from("products")
        .update(patch as never)
        .eq("id", product.id);
      if (upErr) throw upErr;
    }
    storedOn = "unit";
  } else if (
    !String(product.unit_2 || "").trim() ||
    foldUnit(unit) === foldUnit(String(product.unit_2 || ""))
  ) {
    const patch: Record<string, unknown> = {
      unit_2: unit,
      unit_2_ratio: ratio,
    };
    if (barcode) patch.barcode_2 = barcode;
    const { error: upErr } = await supabase
      .from("products")
      .update(patch as never)
      .eq("id", product.id);
    if (upErr) throw upErr;
    storedOn = "unit_2";
  }

  if (barcode) {
    const row: Record<string, unknown> = {
      product_slug: product.slug,
      barcode,
      unit,
      ratio,
      updated_at: new Date().toISOString(),
    };
    const { error: bcErr } = await supabase
      .from("product_barcodes" as never)
      .upsert(row as never, { onConflict: "product_slug,barcode" });
    if (bcErr && /ratio|column/i.test(bcErr.message || "")) {
      const { ratio: _ratio, ...withoutRatio } = row;
      const retry = await supabase
        .from("product_barcodes" as never)
        .upsert(withoutRatio as never, { onConflict: "product_slug,barcode" });
      if (retry.error) throw retry.error;
    } else if (bcErr) {
      // ĐVT 1–2 đã lưu trên products; bảng mã vạch phụ lỗi thì vẫn báo để không im lặng.
      if (storedOn === "product_barcodes") throw bcErr;
    }
  } else if (storedOn === "product_barcodes") {
    throw new Error(
      "Mã này đã có 2 đơn vị tính. Nhập mã vạch để lưu đơn vị tính thêm.",
    );
  }

  return { storedOn };
}

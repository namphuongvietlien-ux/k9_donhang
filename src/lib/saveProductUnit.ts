/**
 * Đổi mã vạch hoặc thêm ĐVT trên danh mục, rồi ghi lịch sử để cập nhật MISA.
 * Không đổi số lượng trên đơn.
 */
import { supabase } from "@/integrations/supabase/client";
import { normalizeOrderCodeText } from "@/lib/packingWindows";
import {
  demoRecordCatalogChange,
  demoSaveProductUnit,
  isPhonePackDemo,
} from "@/lib/phonePackDemo";

export type CatalogChangeKind = "barcode_replace" | "unit_add";

export type SaveProductUnitInput = {
  slug: string;
  unit: string;
  barcode: string;
  /** 1 ĐVT này = ratio × ĐVT cơ sở */
  ratio: number;
  kind: CatalogChangeKind;
  orderCode?: string;
  createdBy?: string;
};

type ProductRow = {
  id: string;
  slug: string;
  name: string | null;
  unit: string | null;
  barcode: string | null;
  unit_2: string | null;
  barcode_2: string | null;
  unit_2_ratio: number | null;
};

function foldUnit(u: string): string {
  return u.trim().toLowerCase();
}

function digits(code: string): string {
  return String(code || "").replace(/\D/g, "");
}

async function currentUserLabel(fallback?: string): Promise<string> {
  if (fallback?.trim()) return fallback.trim();
  const { data } = await supabase.auth.getUser();
  return data.user?.email || data.user?.id || "không rõ";
}

async function findBarcodeOwner(barcode: string): Promise<string | null> {
  const raw = barcode.trim();
  const norm = digits(raw) || raw;
  const { data: products } = await supabase
    .from("products")
    .select("slug, barcode, barcode_2")
    .or(`barcode.eq.${raw},barcode_2.eq.${raw}`)
    .limit(8);
  for (const row of (products as { slug: string; barcode: string | null; barcode_2: string | null }[]) || []) {
    if (digits(row.barcode || "") === norm || digits(row.barcode_2 || "") === norm || row.barcode === raw || row.barcode_2 === raw) {
      return row.slug;
    }
  }
  const { data: extras } = await supabase
    .from("product_barcodes" as never)
    .select("product_slug, barcode")
    .eq("barcode", raw)
    .limit(4);
  const extra = ((extras as { product_slug: string; barcode: string }[]) || [])[0];
  return extra?.product_slug || null;
}

async function writeHistory(row: {
  product_slug: string;
  product_name: string | null;
  change_kind: CatalogChangeKind;
  unit: string;
  base_unit: string;
  ratio: number;
  old_barcode: string | null;
  new_barcode: string;
  order_code: string | null;
  created_by: string;
}) {
  const { error } = await supabase.from("product_catalog_changes" as never).insert(row as never);
  if (error) {
    throw new Error(
      `Đã lưu danh mục nhưng chưa ghi được lịch sử MISA: ${error.message}`,
    );
  }
}

export async function saveProductUnitBarcode(
  input: SaveProductUnitInput,
): Promise<{ storedOn: "unit" | "unit_2" | "product_barcodes"; oldBarcode: string | null }> {
  const slug = normalizeOrderCodeText(input.slug);
  const unit = String(input.unit || "").trim();
  const barcode = String(input.barcode || "").trim();
  const ratio = Number(input.ratio);
  const kind = input.kind;
  if (!slug) throw new Error("Thiếu mã hàng.");
  if (!unit) throw new Error("Chọn đơn vị tính.");
  if (!barcode) throw new Error("Quét hoặc nhập mã vạch mới.");
  if (kind === "unit_add" && (!Number.isFinite(ratio) || ratio <= 1)) {
    throw new Error("ĐVT hộp / lốc / thùng phải có tỷ lệ lớn hơn 1.");
  }
  if (kind === "barcode_replace" && (!Number.isFinite(ratio) || ratio <= 0)) {
    throw new Error("Tỷ lệ quy đổi không hợp lệ.");
  }

  if (isPhonePackDemo()) {
    const saved = demoSaveProductUnit({
      slug,
      unit,
      barcode,
      ratio: kind === "barcode_replace" ? ratio || 1 : ratio,
      baseUnit: "",
      kind,
    });
    demoRecordCatalogChange({
      product_slug: slug,
      product_name: saved.name,
      change_kind: kind,
      unit,
      base_unit: saved.baseUnit,
      ratio: kind === "barcode_replace" ? ratio || 1 : ratio,
      old_barcode: saved.oldBarcode,
      new_barcode: barcode,
      order_code: input.orderCode || null,
      created_by: input.createdBy || "demo",
    });
    return { storedOn: "unit_2", oldBarcode: saved.oldBarcode };
  }

  const { data, error } = await supabase
    .from("products")
    .select("id, slug, name, unit, barcode, unit_2, barcode_2, unit_2_ratio")
    .ilike("slug", slug)
    .limit(8);
  if (error) throw error;
  const product = ((data as ProductRow[]) || []).find(
    (row) => normalizeOrderCodeText(row.slug) === slug,
  );
  if (!product) throw new Error(`Không tìm thấy mã hàng ${slug} trong danh mục.`);

  const owner = await findBarcodeOwner(barcode);
  if (owner && normalizeOrderCodeText(owner) !== slug) {
    throw new Error(`Mã vạch ${barcode} đang gắn với mã hàng ${owner}. Không lưu để tránh nhầm mã.`);
  }

  const baseUnit = String(product.unit || "").trim();
  const createdBy = await currentUserLabel(input.createdBy);
  let storedOn: "unit" | "unit_2" | "product_barcodes" = "product_barcodes";
  let oldBarcode: string | null = null;

  if (kind === "barcode_replace") {
    const targetIsBase = !baseUnit || foldUnit(unit) === foldUnit(baseUnit);
    const targetIsUnit2 = foldUnit(unit) === foldUnit(String(product.unit_2 || ""));
    if (targetIsBase) {
      oldBarcode = String(product.barcode || "").trim() || null;
      if (oldBarcode && digits(oldBarcode) === digits(barcode)) {
        throw new Error("Mã vạch mới trùng mã vạch đang dùng.");
      }
      const { error: upErr } = await supabase
        .from("products")
        .update({ barcode } as never)
        .eq("id", product.id);
      if (upErr) throw upErr;
      storedOn = "unit";
    } else if (targetIsUnit2) {
      oldBarcode = String(product.barcode_2 || "").trim() || null;
      if (oldBarcode && digits(oldBarcode) === digits(barcode)) {
        throw new Error("Mã vạch mới trùng mã vạch đang dùng.");
      }
      const { error: upErr } = await supabase
        .from("products")
        .update({ barcode_2: barcode } as never)
        .eq("id", product.id);
      if (upErr) throw upErr;
      storedOn = "unit_2";
    } else {
      throw new Error(`Mã ${slug} chưa có ĐVT ${unit}. Hãy dùng Thêm ĐVT.`);
    }
    if (oldBarcode) {
      await upsertBarcode(product.slug, oldBarcode, unit, targetIsBase ? 1 : Number(product.unit_2_ratio) || ratio || 1);
    }
  } else {
    if (foldUnit(unit) === foldUnit(baseUnit)) {
      throw new Error("ĐVT này là ĐVT cơ sở. Nếu mã vạch đổi thì dùng Đổi mã vạch.");
    }
    if (!String(product.unit_2 || "").trim() || foldUnit(unit) === foldUnit(String(product.unit_2 || ""))) {
      if (String(product.unit_2 || "").trim() && foldUnit(unit) === foldUnit(String(product.unit_2 || ""))) {
        throw new Error(`ĐVT ${unit} đã có. Nếu mã vạch đổi thì dùng Đổi mã vạch.`);
      }
      const { error: upErr } = await supabase
        .from("products")
        .update({
          unit_2: unit,
          unit_2_ratio: ratio,
          barcode_2: barcode,
        } as never)
        .eq("id", product.id);
      if (upErr) throw upErr;
      storedOn = "unit_2";
    }
  }

  await upsertBarcode(
    product.slug,
    barcode,
    unit,
    kind === "barcode_replace" && foldUnit(unit) === foldUnit(baseUnit) ? 1 : ratio,
  );

  await writeHistory({
    product_slug: product.slug,
    product_name: product.name,
    change_kind: kind,
    unit,
    base_unit: baseUnit || unit,
    ratio: kind === "barcode_replace" && foldUnit(unit) === foldUnit(baseUnit) ? 1 : ratio,
    old_barcode: oldBarcode,
    new_barcode: barcode,
    order_code: input.orderCode || null,
    created_by: createdBy,
  });

  return { storedOn, oldBarcode };
}

async function upsertBarcode(slug: string, barcode: string, unit: string, ratio: number) {
  const row: Record<string, unknown> = {
    product_slug: slug,
    barcode,
    unit,
    ratio,
    updated_at: new Date().toISOString(),
  };
  const { error } = await supabase
    .from("product_barcodes" as never)
    .upsert(row as never, { onConflict: "product_slug,barcode" });
  if (error && /ratio|column/i.test(error.message || "")) {
    const { ratio: _ratio, ...withoutRatio } = row;
    const retry = await supabase
      .from("product_barcodes" as never)
      .upsert(withoutRatio as never, { onConflict: "product_slug,barcode" });
    if (retry.error) throw retry.error;
    return;
  }
  if (error) throw error;
}

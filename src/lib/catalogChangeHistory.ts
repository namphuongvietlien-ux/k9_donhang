import * as XLSX from "xlsx";
import { supabase } from "@/integrations/supabase/client";
import {
  demoCatalogChanges,
  demoMarkCatalogChanges,
  isPhonePackDemo,
} from "@/lib/phonePackDemo";

export type CatalogChangeRow = {
  id: string;
  product_slug: string;
  product_name: string | null;
  change_kind: "barcode_replace" | "unit_add";
  unit: string;
  base_unit: string | null;
  ratio: number | null;
  old_barcode: string | null;
  new_barcode: string | null;
  order_code: string | null;
  created_by: string | null;
  created_at: string;
  misa_status: "pending" | "updated";
  misa_marked_at: string | null;
  misa_marked_by: string | null;
};

export async function listCatalogChanges(): Promise<CatalogChangeRow[]> {
  if (isPhonePackDemo()) return demoCatalogChanges();
  const { data, error } = await supabase
    .from("product_catalog_changes" as never)
    .select(
      "id, product_slug, product_name, change_kind, unit, base_unit, ratio, old_barcode, new_barcode, order_code, created_by, created_at, misa_status, misa_marked_at, misa_marked_by",
    )
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) throw error;
  return ((data as CatalogChangeRow[]) || []).map((row) => ({
    ...row,
    ratio: row.ratio == null ? null : Number(row.ratio),
  }));
}

export async function markCatalogChangesUpdated(ids: string[], markedBy: string) {
  if (!ids.length) return;
  if (isPhonePackDemo()) {
    demoMarkCatalogChanges(ids, markedBy);
    return;
  }
  const { error } = await supabase
    .from("product_catalog_changes" as never)
    .update({
      misa_status: "updated",
      misa_marked_at: new Date().toISOString(),
      misa_marked_by: markedBy,
    } as never)
    .in("id", ids);
  if (error) throw error;
}

export function catalogChangeKindLabel(kind: CatalogChangeRow["change_kind"]) {
  return kind === "barcode_replace" ? "Đổi mã vạch" : "Thêm ĐVT";
}

/** File để người cập nhật MISA nhập lại mã vạch / ĐVT. */
export function exportCatalogChangesWorkbook(rows: CatalogChangeRow[]) {
  const sheet = rows.map((row, index) => ({
    STT: index + 1,
    "Loại thay đổi": catalogChangeKindLabel(row.change_kind),
    "Mã hàng hóa": row.product_slug,
    "Tên hàng hóa": row.product_name || "",
    "ĐVT cơ sở": row.base_unit || "",
    "Đơn vị tính": row.unit,
    "Tỷ lệ quy đổi": row.ratio ?? "",
    "Mã vạch cũ": row.old_barcode || "",
    "Mã vạch mới": row.new_barcode || "",
    "Mã đơn": row.order_code || "",
    "Người ghi": row.created_by || "",
    "Thời gian": row.created_at,
    "Trạng thái MISA": row.misa_status === "updated" ? "Đã cập nhật" : "Chưa cập nhật",
  }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheet), "CapNhatMISA");
  const stamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `lich-su-dvt-ma-vach_${stamp}.xlsx`);
}

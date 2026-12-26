/**
 * Đọc file MISA «Danh sách hàng hóa» và đối chiếu với danh mục đang dùng.
 * Trạng thái «Đang theo dõi» / «Ngừng theo dõi» ghi vào products.is_active.
 */
import { normalizeHeaderText } from "@/lib/importMapping";
import { normalizeOrderCodeText } from "@/lib/packingWindows";
import {
  slugFromMaHang,
  type CatalogExistingRef,
  type CatalogStockLine,
  type ParsedCatalogStockImport,
} from "@/lib/catalogStockImport";

export type ProductListStatus = "active" | "stopped";
export type OrphanDecision = "hide" | "keep";

export type CatalogOrphan = {
  id: string;
  slug: string;
  name: string;
  barcode: string | null;
  matchKind: "barcode" | "name" | null;
  matchCode: string | null;
  matchName: string | null;
};

export type ProductListCatalogRow = {
  id: string;
  slug: string | null;
  name: string;
  barcode: string | null;
  barcode_2?: string | null;
  is_active?: boolean;
};

function cell(row: unknown[], idx: number): string {
  if (idx < 0 || !row) return "";
  return String(row[idx] ?? "").trim();
}

function digits(value: string): string {
  return String(value || "").replace(/\D/g, "");
}

function foldName(value: string): string {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

export function productListStatus(value: string): ProductListStatus | null {
  const norm = normalizeHeaderText(value);
  if (!norm) return null;
  if (norm.includes("ngung") || norm.includes("ngungtheodoi") || norm.includes("ngunghoatdong")) {
    return "stopped";
  }
  if (norm.includes("dangtheodoi") || norm === "dangtheodoi") return "active";
  return null;
}

export function findProductListHeader(matrix: unknown[][]): {
  headerIndex: number;
  code: number;
  name: number;
  unit: number;
  status: number;
  barcode: number;
  price: number;
} | null {
  const scan = Math.min(matrix.length, 15);
  for (let i = 0; i < scan; i++) {
    const row = matrix[i] || [];
    const norms = row.map((c) => normalizeHeaderText(c));
    const code = norms.findIndex((n) => n === "mahanghoa" || n === "mahang");
    const status = norms.findIndex((n) => n === "trangthai");
    const name = norms.findIndex(
      (n) => n === "tenhanghoa" || n === "tenhang" || n === "tensanpham",
    );
    if (code < 0 || status < 0 || name < 0) continue;
    return {
      headerIndex: i,
      code,
      name,
      status,
      unit: norms.findIndex((n) => n === "donvitinh" || n === "dvt"),
      barcode: norms.findIndex((n) => n === "mavach" || n === "barcode"),
      price: norms.findIndex((n) => n === "giaban" || n === "gia"),
    };
  }
  return null;
}

export function parseProductListMatrix(
  matrix: unknown[][],
  existingBySlug: Map<string, CatalogExistingRef>,
): ParsedCatalogStockImport {
  const header = findProductListHeader(matrix);
  if (!header) {
    throw new Error(
      "Không nhận ra file Danh sách hàng hóa. Cần cột Mã hàng hóa, tên hàng và Trạng thái.",
    );
  }

  const lines: CatalogStockLine[] = [];
  let skippedEmpty = 0;
  let newProductCount = 0;
  let activeCount = 0;
  let stoppedCount = 0;

  for (let i = header.headerIndex + 1; i < matrix.length; i++) {
    const row = matrix[i] || [];
    const maHang = cell(row, header.code);
    if (!maHang) {
      skippedEmpty += 1;
      continue;
    }
    const status = productListStatus(cell(row, header.status));
    const tenHang = cell(row, header.name);
    const dvt = cell(row, header.unit);
    const maVach = cell(row, header.barcode);
    const priceRaw = cell(row, header.price).replace(/[^\d.,-]/g, "").replace(",", ".");
    const price = priceRaw ? Number(priceRaw) : null;
    const productSlug = slugFromMaHang(maHang, tenHang);
    const existing = existingBySlug.get(normalizeOrderCodeText(productSlug));
    const errorNote = !status
      ? "Trạng thái phải là Đang theo dõi hoặc Ngừng theo dõi"
      : !tenHang
        ? "Thiếu tên hàng"
        : "";
    if (!existing && !errorNote) newProductCount += 1;
    if (status === "active") activeCount += 1;
    if (status === "stopped") stoppedCount += 1;
    lines.push({
      rowIndex: i + 1,
      maHang,
      maVach,
      tenHang,
      dvt,
      parentSku: "",
      price: Number.isFinite(price) ? price : null,
      tyLeQuyDoi: null,
      tonKho: null,
      khoRaw: "",
      warehouseCode: null,
      productSlug,
      errorNote,
      willCreate: !existing && !errorNote,
      listStatus: status,
    });
  }

  const validCount = lines.filter((line) => !line.errorNote).length;
  return {
    mode: "catalogFast",
    layout: "productList",
    headerIndex: header.headerIndex,
    columns: {
      maHang: header.code,
      maVach: header.barcode,
      tenHang: header.name,
      dvt: header.unit,
      dvt2: -1,
      parentSku: -1,
      tonKho: -1,
      soLuong: -1,
      labels: {},
      scores: {},
    },
    khoCol: -1,
    lines,
    validCount,
    newProductCount,
    withStockCount: 0,
    skippedJunk: 0,
    skippedEmpty,
    skippedTotals: 0,
    skippedUnknownStore: 0,
    warehouseCounts: {},
    diagnostics: {
      headerRowNumber: header.headerIndex + 1,
      headerCells: (matrix[header.headerIndex] || []).map((c) => String(c ?? "")),
      mappedColumns: {
        maHang: "Mã hàng hóa",
        tenHang: "Tên hàng hóa",
        dvt: "Đơn vị tính",
        maVach: "Mã vạch",
        trangThai: "Trạng thái",
      },
      sampleRows: lines.slice(0, 5).map((line) => [
        line.maHang,
        line.tenHang,
        line.dvt,
        line.listStatus === "stopped" ? "Ngừng theo dõi" : "Đang theo dõi",
        line.maVach,
      ]),
      unknownStores: [],
      sampleSkips: [],
    },
    productListStats: { activeCount, stoppedCount },
  };
}

export function findCatalogOrphans(
  products: ProductListCatalogRow[],
  lines: CatalogStockLine[],
): CatalogOrphan[] {
  const fileCodes = new Set(
    lines
      .filter((line) => !line.errorNote)
      .map((line) => normalizeOrderCodeText(line.productSlug || line.maHang))
      .filter(Boolean),
  );
  const byBarcode = new Map<string, CatalogStockLine[]>();
  const byName = new Map<string, CatalogStockLine[]>();
  for (const line of lines) {
    if (line.errorNote) continue;
    const bc = digits(line.maVach);
    if (bc.length >= 6) {
      const list = byBarcode.get(bc) || [];
      list.push(line);
      byBarcode.set(bc, list);
    }
    const name = foldName(line.tenHang);
    if (name) {
      const list = byName.get(name) || [];
      list.push(line);
      byName.set(name, list);
    }
  }

  const orphans: CatalogOrphan[] = [];
  for (const product of products) {
    if (product.is_active === false) continue;
    const slug = String(product.slug || "").trim();
    if (!slug || fileCodes.has(normalizeOrderCodeText(slug))) continue;

    let match: CatalogStockLine | null = null;
    let matchKind: CatalogOrphan["matchKind"] = null;
    for (const bc of [digits(product.barcode || ""), digits(product.barcode_2 || "")]) {
      const hits = bc.length >= 6 ? byBarcode.get(bc) || [] : [];
      if (hits.length === 1) {
        match = hits[0];
        matchKind = "barcode";
        break;
      }
    }
    if (!match) {
      const hits = byName.get(foldName(product.name)) || [];
      if (hits.length === 1) {
        match = hits[0];
        matchKind = "name";
      }
    }
    orphans.push({
      id: product.id,
      slug,
      name: product.name,
      barcode: product.barcode,
      matchKind,
      matchCode: match?.maHang || null,
      matchName: match?.tenHang || null,
    });
  }
  return orphans.sort((a, b) => a.slug.localeCompare(b.slug, "vi"));
}

export function defaultOrphanDecisions(orphans: CatalogOrphan[]): Record<string, OrphanDecision> {
  const next: Record<string, OrphanDecision> = {};
  for (const orphan of orphans) {
    if (orphan.matchKind) next[orphan.id] = "hide";
  }
  return next;
}

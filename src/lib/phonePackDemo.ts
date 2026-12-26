/**
 * Dữ liệu giả lập chỉ dùng khi chạy local để kiểm tra giao diện soạn/nhận.
 * Bật bằng ?phonePackDemo=1 trên localhost. Không gọi và không ghi production.
 */
import type { Product } from "@/hooks/useProducts";
import type { Warehouse } from "@/hooks/useWarehouses";
import type { WarehouseOrder, WarehouseOrderItem } from "@/hooks/useWarehouseOrders";

export type DemoExtraBarcode = {
  barcode: string;
  unit: string | null;
  ratio: number | null;
};

type DemoProduct = Product & {
  extra_barcodes?: DemoExtraBarcode[];
};

type DemoState = {
  products: DemoProduct[];
  orders: WarehouseOrder[];
  warehouses: Warehouse[];
};

const WH_Q7: Warehouse = {
  id: "demo-wh-q7",
  code: "Q7",
  name: "Kho Q7",
  is_active: true,
  sort_order: 1,
  short_name: "Q7",
};

const WH_Q8: Warehouse = {
  id: "demo-wh-q8",
  code: "Q8",
  name: "Kho Q8",
  is_active: true,
  sort_order: 2,
  short_name: "Q8",
};

function item(
  partial: Partial<WarehouseOrderItem> & {
    id: string;
    product_name: string;
    product_slug: string;
    quantity: number;
  },
): WarehouseOrderItem {
  return {
    stt: 1,
    price: 10000,
    qty_requested: partial.qty_requested ?? partial.quantity,
    qty_packed: partial.qty_packed ?? null,
    qty_received: null,
    barcode: null,
    unit: "Gói",
    ...partial,
  };
}

function order(partial: Omit<WarehouseOrder, "totalRequested" | "totalPacked" | "totalReceived">): WarehouseOrder {
  const items = partial.order_items;
  return {
    ...partial,
    totalRequested: items.reduce((s, i) => s + (i.qty_requested ?? i.quantity ?? 0), 0),
    totalPacked: items.reduce((s, i) => s + (i.qty_packed ?? 0), 0),
    totalReceived: items.reduce((s, i) => s + (i.qty_received ?? 0), 0),
  };
}

function seed(): DemoState {
  const now = new Date().toISOString();
  return {
    warehouses: [WH_Q7, WH_Q8],
    products: [
      {
        id: "demo-p-sp001",
        name: "Thức ăn demo SP001",
        slug: "SP001",
        barcode: "8931110000011",
        unit: "Gói",
        unit_2: null,
        barcode_2: null,
        unit_2_ratio: null,
        price: 15000,
        is_active: true,
        is_new: false,
        category_group: "HANG_HOA",
      },
      {
        id: "demo-p-sp002",
        name: "Thuốc demo SP002",
        slug: "SP002",
        barcode: "8932220000022",
        unit: "Hộp",
        price: 22000,
        is_active: true,
        is_new: false,
        category_group: "HANG_HOA",
      },
      {
        id: "demo-p-sp003",
        name: "Hàng ngoài đơn SP003",
        slug: "SP003",
        barcode: "8933330000033",
        unit: "Cái",
        price: 8000,
        is_active: true,
        is_new: false,
        category_group: "HANG_HOA",
      },
    ],
    orders: [
      order({
        id: "demo-order-pack",
        order_code: "DH-DEMO-01",
        is_locked: false,
        locked_at: null,
        stt_locked_at: null,
        printed_at: null,
        order_kind: "DH",
        customer_name: "Chi nhánh Q8",
        status: "pending",
        created_at: now,
        notes: null,
        warehouse_id: WH_Q8.id,
        source_warehouse_id: WH_Q7.id,
        packing_date: now.slice(0, 10),
        packing_shift: null,
        total_amount: 0,
        source_warehouse: { id: WH_Q7.id, code: "Q7", name: "Kho Q7", short_name: "Q7" },
        warehouse: { id: WH_Q8.id, code: "Q8", name: "Kho Q8", short_name: "Q8" },
        order_items: [
          item({
            id: "demo-item-1",
            stt: 1,
            product_name: "Thức ăn demo SP001",
            product_slug: "SP001",
            barcode: "8931110000011",
            unit: "Gói",
            quantity: 5,
            qty_requested: 5,
            qty_packed: null,
          }),
          item({
            id: "demo-item-2",
            stt: 3,
            product_name: "Thuốc demo SP002",
            product_slug: "SP002",
            barcode: "8932220000022",
            unit: "Hộp",
            quantity: 3,
            qty_requested: 3,
            qty_packed: null,
          }),
        ],
      }),
      order({
        id: "demo-order-recv",
        order_code: "DH-DEMO-02",
        is_locked: false,
        locked_at: null,
        stt_locked_at: null,
        printed_at: null,
        order_kind: "DH",
        customer_name: "Chi nhánh Q8",
        status: "processing",
        created_at: now,
        notes: null,
        warehouse_id: WH_Q8.id,
        source_warehouse_id: WH_Q7.id,
        packing_date: now.slice(0, 10),
        packing_shift: null,
        total_amount: 0,
        source_warehouse: { id: WH_Q7.id, code: "Q7", name: "Kho Q7", short_name: "Q7" },
        warehouse: { id: WH_Q8.id, code: "Q8", name: "Kho Q8", short_name: "Q8" },
        order_items: [
          item({
            id: "demo-item-r1",
            stt: 1,
            product_name: "Thức ăn demo SP001",
            product_slug: "SP001",
            barcode: "8931110000011",
            unit: "Gói",
            quantity: 5,
            qty_requested: 5,
            qty_packed: 4,
          }),
          item({
            id: "demo-item-r2",
            stt: 3,
            product_name: "Thuốc demo SP002",
            product_slug: "SP002",
            barcode: "8932220000022",
            unit: "Hộp",
            quantity: 3,
            qty_requested: 3,
            qty_packed: 3,
          }),
          item({
            id: "demo-item-r3",
            stt: 4,
            product_name: "Hàng không soạn SP003",
            product_slug: "SP003",
            barcode: "8933330000033",
            unit: "Cái",
            quantity: 2,
            qty_requested: 2,
            qty_packed: 0,
          }),
        ],
      }),
    ],
  };
}

let state: DemoState | null = null;

function store(): DemoState {
  if (!state) state = seed();
  return state;
}

export function isPhonePackDemo(): boolean {
  if (!import.meta.env.DEV) return false;
  if (typeof window === "undefined") return false;
  const host = window.location.hostname;
  if (host !== "localhost" && host !== "127.0.0.1") return false;
  return new URLSearchParams(window.location.search).get("phonePackDemo") === "1";
}

export function demoProducts(): DemoProduct[] {
  return store().products.map((p) => ({
    ...p,
    extra_barcodes: [...(p.extra_barcodes || [])],
  }));
}

export function demoWarehouses(): Warehouse[] {
  return store().warehouses.map((w) => ({ ...w }));
}

function cloneOrder(o: WarehouseOrder): WarehouseOrder {
  return {
    ...o,
    order_items: o.order_items.map((it) => ({ ...it })),
    source_warehouse: o.source_warehouse ? { ...o.source_warehouse } : null,
    warehouse: o.warehouse ? { ...o.warehouse } : null,
  };
}

export function demoOrders(): WarehouseOrder[] {
  return store().orders.map(cloneOrder);
}

export function demoOrder(id: string): WarehouseOrder | null {
  const hit = store().orders.find((o) => o.id === id);
  return hit ? cloneOrder(hit) : null;
}

export function demoSavePacking(
  orderId: string,
  lines: { itemId: string; qtyPacked: number; unit?: string | null; barcode?: string | null }[],
) {
  const ord = store().orders.find((o) => o.id === orderId);
  if (!ord) throw new Error("Không tìm thấy phiếu demo.");
  if (ord.status === "completed" || ord.status === "cancelled") {
    throw new Error("Không soạn được phiếu đã nhận / đã hủy.");
  }
  for (const line of lines) {
    const it = ord.order_items.find((row) => row.id === line.itemId);
    if (!it) continue;
    it.qty_packed = line.qtyPacked;
    if (line.unit) it.unit = line.unit;
    if (line.barcode !== undefined) it.barcode = line.barcode;
  }
  ord.status = "processing";
  ord.totalPacked = ord.order_items.reduce((s, i) => s + (i.qty_packed ?? 0), 0);
}

export function demoAddItem(input: {
  orderId: string;
  productName: string;
  productSlug?: string | null;
  quantity: number;
  barcode?: string | null;
  unit?: string | null;
}): string {
  const ord = store().orders.find((o) => o.id === input.orderId);
  if (!ord) throw new Error("Không tìm thấy phiếu demo.");
  const slug = String(input.productSlug || "").trim().toUpperCase();
  if (!store().products.some((p) => String(p.slug).toUpperCase() === slug)) {
    store().products.push({
      id: `demo-p-${slug}`,
      name: input.productName,
      slug,
      barcode: input.barcode || null,
      unit: input.unit || "cái",
      price: 0,
      is_active: true,
      is_new: true,
      category_group: "HANG_HOA",
    });
  }
  if (ord.status === "processing") {
    ord.status = "pending";
    for (const it of ord.order_items) it.qty_packed = null;
  }
  const id = `demo-item-${Date.now()}`;
  ord.order_items.push(
    item({
      id,
      stt: ord.order_items.length + 1,
      product_name: input.productName,
      product_slug: slug,
      barcode: input.barcode || null,
      unit: input.unit || "cái",
      quantity: input.quantity,
      qty_requested: input.quantity,
      qty_packed: null,
    }),
  );
  return id;
}

export function demoConfirmReceive(
  orderId: string,
  lines: { itemId: string; qtyReceived: number }[],
) {
  const ord = store().orders.find((o) => o.id === orderId);
  if (!ord) throw new Error("Không tìm thấy phiếu demo.");
  if (ord.status === "completed") throw new Error("Phiếu đã nhận rồi.");
  for (const line of lines) {
    const it = ord.order_items.find((row) => row.id === line.itemId);
    if (it) it.qty_received = line.qtyReceived;
  }
  ord.status = "completed";
  ord.totalReceived = ord.order_items.reduce((s, i) => s + (i.qty_received ?? 0), 0);
}

export type DemoCatalogChange = {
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

const demoChanges: DemoCatalogChange[] = [];

export function demoCatalogChanges(): DemoCatalogChange[] {
  return demoChanges.map((row) => ({ ...row }));
}

export function demoRecordCatalogChange(
  row: Omit<DemoCatalogChange, "id" | "created_at" | "misa_status" | "misa_marked_at" | "misa_marked_by">,
) {
  demoChanges.unshift({
    ...row,
    id: `demo-change-${demoChanges.length + 1}`,
    created_at: new Date().toISOString(),
    misa_status: "pending",
    misa_marked_at: null,
    misa_marked_by: null,
  });
}

export function demoMarkCatalogChanges(ids: string[], markedBy: string) {
  const now = new Date().toISOString();
  for (const row of demoChanges) {
    if (!ids.includes(row.id)) continue;
    row.misa_status = "updated";
    row.misa_marked_at = now;
    row.misa_marked_by = markedBy;
  }
}

export function demoSaveProductUnit(input: {
  slug: string;
  unit: string;
  barcode: string;
  ratio: number;
  baseUnit: string;
  kind?: "barcode_replace" | "unit_add";
}): { name: string | null; baseUnit: string; oldBarcode: string | null } {
  const slug = input.slug.trim().toUpperCase();
  const product = store().products.find((p) => String(p.slug).toUpperCase() === slug);
  if (!product) throw new Error(`Không tìm thấy mã ${slug} trong danh mục demo.`);
  const unit = input.unit.trim();
  const barcode = input.barcode.trim();
  const base = String(product.unit || input.baseUnit || "").trim();
  const fold = (s: string) => s.trim().toLowerCase();
  const oldBarcode =
    fold(unit) === fold(base)
      ? String(product.barcode || "").trim() || null
      : fold(unit) === fold(String(product.unit_2 || ""))
        ? String(product.barcode_2 || "").trim() || null
        : null;
  if (input.kind === "barcode_replace" && oldBarcode && oldBarcode === barcode) {
    throw new Error("Mã vạch mới trùng mã vạch đang dùng.");
  }
  if (!product.unit) product.unit = unit;
  if (fold(unit) === fold(String(product.unit || ""))) {
    if (barcode) product.barcode = barcode;
  } else if (!product.unit_2 || fold(unit) === fold(String(product.unit_2))) {
    product.unit_2 = unit;
    if (barcode) product.barcode_2 = barcode;
    product.unit_2_ratio = input.ratio > 0 ? input.ratio : 1;
  } else {
    const extras = product.extra_barcodes ? [...product.extra_barcodes] : [];
    const idx = extras.findIndex(
      (e) => fold(String(e.unit || "")) === fold(unit) || e.barcode === barcode,
    );
    const row = { barcode: barcode || `unit:${unit}`, unit, ratio: input.ratio > 0 ? input.ratio : 1 };
    if (idx >= 0) extras[idx] = row;
    else extras.push(row);
    product.extra_barcodes = extras;
  }
  if (barcode) {
    const extras = product.extra_barcodes ? [...product.extra_barcodes] : [];
    if (!extras.some((e) => e.barcode === barcode)) {
      extras.push({
        barcode,
        unit,
        ratio: fold(unit) === fold(base) ? 1 : input.ratio,
      });
      product.extra_barcodes = extras;
    }
  }
  if (oldBarcode && oldBarcode !== barcode) {
    const extras = product.extra_barcodes ? [...product.extra_barcodes] : [];
    if (!extras.some((e) => e.barcode === oldBarcode)) {
      extras.push({ barcode: oldBarcode, unit, ratio: input.ratio > 0 ? input.ratio : 1 });
      product.extra_barcodes = extras;
    }
  }
  return { name: product.name || null, baseUnit: base || unit, oldBarcode };
}

export function demoUpdateItemQty(itemId: string, qty: number) {
  for (const ord of store().orders) {
    const it = ord.order_items.find((row) => row.id === itemId);
    if (!it) continue;
    it.quantity = qty;
    it.qty_requested = qty;
    return;
  }
}

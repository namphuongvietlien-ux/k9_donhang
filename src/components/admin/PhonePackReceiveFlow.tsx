import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Camera, Loader2, Minus, Plus, ScanLine } from "lucide-react";
import BarcodeScanner from "@/components/admin/BarcodeScanner";
import {
  useWarehouseOrder,
  useWarehouseOrderMutations,
  useWarehouseOrders,
  type WarehouseOrderItem,
} from "@/hooks/useWarehouseOrders";
import { useProducts, type Product } from "@/hooks/useProducts";
import { usePackingSourceWarehouse, useStock } from "@/hooks/useStock";
import { useStoreScope } from "@/hooks/useStoreScope";
import { resolveCatalogScan } from "@/lib/catalogSearch";
import { normalizeOrderCodeText } from "@/lib/packingWindows";
import { phoneDisplayStt } from "@/lib/phoneLineStt";
import { warehouseShortLabel } from "@/lib/warehouseMeta";
import { WAREHOUSE_STATUS_LABELS } from "@/lib/warehouseOrders";
import { saveProductUnitBarcode } from "@/lib/saveProductUnit";
import { orderCodesMatch } from "@/lib/orderBarcode";
import { withRetry } from "@/lib/networkRetry";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

type Mode = "pack" | "receive";

type CatalogRow = Product & {
  extra_barcodes?: { barcode: string; unit: string | null; ratio: number | null }[];
};

function orderStoreLabel(order: {
  warehouse?: {
    code?: string | null;
    short_name?: string | null;
    print_name?: string | null;
    name?: string | null;
  } | null;
}) {
  const label = warehouseShortLabel(order.warehouse);
  return label && label !== "—" ? label : "";
}

function OrderCodeWithStore({
  orderCode,
  storeLabel,
  testId,
}: {
  orderCode: string | null | undefined;
  storeLabel: string;
  testId?: string;
}) {
  return (
    <span className="inline-flex min-w-0 items-baseline gap-2" data-testid={testId}>
      <span className="truncate font-mono font-semibold">{orderCode}</span>
      {storeLabel ? (
        <span className="shrink-0 rounded-md bg-sky-100 px-1.5 py-0.5 text-sm font-bold text-sky-800">
          {storeLabel}
        </span>
      ) : null}
    </span>
  );
}

function orderedQty(it: WarehouseOrderItem) {
  return Number(it.qty_requested ?? it.quantity) || 0;
}

function packedQty(it: WarehouseOrderItem, draft: Record<string, number>) {
  if (draft[it.id] != null) return draft[it.id];
  return it.qty_packed == null ? 0 : Number(it.qty_packed) || 0;
}

function receivedQty(it: WarehouseOrderItem, draft: Record<string, number>) {
  if (draft[it.id] != null) return draft[it.id];
  return it.qty_received == null ? 0 : Number(it.qty_received) || 0;
}

function formatStockUploadAt(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value || "";
  return `${pick("day")}/${pick("month")} ${pick("hour")}:${pick("minute")}`;
}

function PhoneLineMeta({
  stt,
  stockQty,
  stockLoading,
  uploadedAt,
  testId,
}: {
  stt: number | null;
  stockQty: number | null;
  stockLoading: boolean;
  uploadedAt: string | null;
  testId: string;
}) {
  const stockLabel =
    stockQty != null ? String(stockQty) : stockLoading ? "…" : "—";
  return (
    <span
      className="text-[10px] leading-tight text-muted-foreground"
      data-testid={testId}
    >
      STT {stt ?? "—"} · tồn Q7 {stockLabel} · {formatStockUploadAt(uploadedAt)}
    </span>
  );
}

function lineMatches(it: WarehouseOrderItem, code: string) {
  const q = normalizeOrderCodeText(code);
  if (!q) return false;
  if (normalizeOrderCodeText(it.product_slug || "") === q) return true;
  const bc = String(it.barcode || "").replace(/\D/g, "");
  const digits = code.replace(/\D/g, "");
  return !!digits && digits.length >= 6 && bc === digits;
}

type PackDraft = {
  packed: Record<string, number>;
  received: Record<string, number>;
};

function draftKey(orderId: string, mode: Mode) {
  return `phone-pack-draft:${mode}:${orderId}`;
}

function readDraft(orderId: string, mode: Mode): PackDraft | null {
  try {
    const raw = sessionStorage.getItem(draftKey(orderId, mode));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PackDraft;
    if (!parsed || typeof parsed !== "object") return null;
    return {
      packed: parsed.packed || {},
      received: parsed.received || {},
    };
  } catch {
    return null;
  }
}

function writeDraft(orderId: string, mode: Mode, draft: PackDraft) {
  try {
    sessionStorage.setItem(draftKey(orderId, mode), JSON.stringify(draft));
  } catch {
    /* ignore quota */
  }
}

function clearDraft(orderId: string, mode: Mode) {
  try {
    sessionStorage.removeItem(draftKey(orderId, mode));
  } catch {
    /* ignore */
  }
}

export default function PhonePackReceiveFlow({ mode }: { mode: Mode }) {
  const { warehouseId: scopedWhId, isStoreScoped } = useStoreScope();
  const {
    data: orders,
    isLoading,
    isError: listError,
    error: listErrorObj,
    refetch: refetchList,
    isFetching: listFetching,
  } = useWarehouseOrders({
    status: "ALL",
    limit: 200,
    warehouseId: isStoreScoped ? scopedWhId : null,
  });
  const eligible = useMemo(() => {
    const list = orders || [];
    if (mode === "pack") {
      return list.filter((o) => o.status === "pending" || o.status === "processing");
    }
    return list.filter((o) => o.status === "pending" || o.status === "processing");
  }, [orders, mode]);

  const [orderId, setOrderId] = useState<string | null>(null);
  const {
    data: order,
    isLoading: detailLoading,
    isError: detailError,
    error: detailErrorObj,
    refetch,
    isFetching: detailFetching,
  } = useWarehouseOrder(orderId);
  const { savePacking, addItem, confirmReceive } = useWarehouseOrderMutations();
  const { products, refreshProducts } = useProducts();
  const { data: q7Warehouse } = usePackingSourceWarehouse();
  const {
    getQty,
    loading: stockLoading,
    latestUpdatedAt,
  } = useStock(q7Warehouse?.id || null, !!orderId);
  const { toast } = useToast();

  const [scan, setScan] = useState("");
  const [orderScan, setOrderScan] = useState("");
  const [orderCameraOpen, setOrderCameraOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [qtyText, setQtyText] = useState("1");
  const [packed, setPacked] = useState<Record<string, number>>({});
  const [received, setReceived] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [loadTimedOut, setLoadTimedOut] = useState(false);
  const hydratedOrderId = useRef<string | null>(null);
  const saveChain = useRef(Promise.resolve());
  const pendingSaves = useRef(0);
  const saveFailed = useRef(false);
  const packedRef = useRef(packed);
  packedRef.current = packed;
  const [overage, setOverage] = useState<null | {
    next: number;
    message: string;
  }>(null);
  const [offOrder, setOffOrder] = useState<null | {
    code: string;
    slug: string;
    name: string;
    unit: string;
    barcode: string;
    inCatalog: boolean;
  }>(null);
  const [unitFormOpen, setUnitFormOpen] = useState(false);
  const [newUnit, setNewUnit] = useState("");
  const [newRatio, setNewRatio] = useState("1");
  const [newBarcode, setNewBarcode] = useState("");
  const [unitScan, setUnitScan] = useState(false);
  const scanRef = useRef<HTMLInputElement>(null);
  const qtyRef = useRef<HTMLInputElement>(null);
  const qtyCardRef = useRef<HTMLDivElement>(null);

  const catalog = useMemo(
    () => (Array.isArray(products) ? (products as CatalogRow[]) : []),
    [products],
  );

  useEffect(() => {
    if (!order) return;
    if (hydratedOrderId.current === order.id) return;
    const draft = readDraft(order.id, mode);
    const nextPacked: Record<string, number> = {};
    const nextRecv: Record<string, number> = {};
    for (const it of order.order_items) {
      nextPacked[it.id] =
        draft?.packed[it.id] != null
          ? draft.packed[it.id]
          : it.qty_packed == null
            ? 0
            : Number(it.qty_packed) || 0;
      nextRecv[it.id] =
        draft?.received[it.id] != null
          ? draft.received[it.id]
          : it.qty_received == null
            ? 0
            : Number(it.qty_received) || 0;
    }
    hydratedOrderId.current = order.id;
    setPacked(nextPacked);
    setReceived(nextRecv);
  }, [order, mode]);

  useEffect(() => {
    if (!orderId || hydratedOrderId.current !== orderId) return;
    writeDraft(orderId, mode, { packed, received });
  }, [orderId, mode, packed, received]);

  useEffect(() => {
    if (!isLoading && !detailLoading) {
      setLoadTimedOut(false);
      return;
    }
    const timer = window.setTimeout(() => setLoadTimedOut(true), 12_000);
    return () => window.clearTimeout(timer);
  }, [isLoading, detailLoading, orderId]);

  const active = order?.order_items.find((it) => it.id === activeId) || null;

  const focusScan = () => {
    requestAnimationFrame(() => {
      scanRef.current?.focus();
      scanRef.current?.select();
    });
  };

  const openLine = (it: WarehouseOrderItem) => {
    setActiveId(it.id);
    setQtyText("1");
    setOffOrder(null);
    requestAnimationFrame(() => {
      qtyCardRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
      qtyRef.current?.focus();
      qtyRef.current?.select();
    });
  };

  const findCatalog = (code: string): CatalogRow | null => {
    const scanHit = resolveCatalogScan(
      catalog.map((p) => ({
        id: p.id,
        name: p.name,
        slug: p.slug || "",
        barcode: p.barcode || null,
        barcode_2: p.barcode_2 || null,
        extra_barcodes: (p.extra_barcodes || []).map((e) => e.barcode),
        unit: p.unit || null,
        unit_2: p.unit_2 || null,
      })),
      code,
    );
    if (scanHit.hit) {
      return catalog.find((p) => p.id === scanHit.hit?.id) || null;
    }
    const q = normalizeOrderCodeText(code);
    return (
      catalog.find((p) => normalizeOrderCodeText(p.slug || "") === q) || null
    );
  };

  const openOrderByBarcode = (raw: string) => {
    const code = raw.trim();
    if (!code) return false;
    const hit = eligible.find((o) => orderCodesMatch(code, o.order_code));
    if (!hit) {
      toast({
        title: "Không tìm thấy phiếu",
        description: `Không có phiếu chờ ${mode === "pack" ? "soạn" : "nhận"} khớp mã đơn “${code}”.`,
        variant: "destructive",
      });
      return false;
    }
    setOrderId(hit.id);
    setActiveId(null);
    setOffOrder(null);
    setOrderScan("");
    setScan("");
    toast({
      title: `Đã mở ${hit.order_code}${
        orderStoreLabel(hit) ? ` ${orderStoreLabel(hit)}` : ""
      }`,
    });
    return true;
  };

  const handleCode = (raw: string) => {
    const code = raw.trim();
    if (!code || !order) return;
    if (eligible.some((o) => orderCodesMatch(code, o.order_code))) {
      openOrderByBarcode(code);
      return;
    }
    const onOrder = order.order_items.find((it) => lineMatches(it, code));
    if (onOrder) {
      openLine(onOrder);
      setScan("");
      return;
    }
    const byCatalogBarcode = order.order_items.find((it) => {
      const p = catalog.find(
        (row) =>
          normalizeOrderCodeText(row.slug || "") ===
          normalizeOrderCodeText(it.product_slug || ""),
      );
      if (!p) return false;
      const digits = code.replace(/\D/g, "");
      const codes = [
        p.barcode,
        p.barcode_2,
        ...(p.extra_barcodes || []).map((e) => e.barcode),
      ]
        .map((c) => String(c || "").replace(/\D/g, ""))
        .filter(Boolean);
      return digits.length >= 6 && codes.includes(digits);
    });
    if (byCatalogBarcode) {
      openLine(byCatalogBarcode);
      setScan("");
      return;
    }
    const hit = findCatalog(code);
    setOffOrder({
      code,
      slug: hit?.slug || normalizeOrderCodeText(code),
      name: hit?.name || "",
      unit: hit?.unit || "cái",
      barcode: hit?.barcode || (/^\d{6,}$/.test(code) ? code : ""),
      inCatalog: !!hit,
    });
    setActiveId(null);
    setScan("");
  };

  const persistPack = async (
    nextPacked: Record<string, number>,
    options?: { lines?: WarehouseOrderItem[]; notify?: boolean; refresh?: boolean },
  ) => {
    if (!order) return;
    const lines = options?.lines || order.order_items;
    await savePacking.mutateAsync({
      orderId: order.id,
      lines: lines.map((it) => ({
        itemId: it.id,
        qtyPacked: nextPacked[it.id] ?? 0,
        unit: it.unit,
        barcode: it.barcode,
      })),
      notify: options?.notify,
      refresh: options?.refresh,
    });
  };

  const queuePackSave = (item: WarehouseOrderItem, nextPacked: Record<string, number>) => {
    pendingSaves.current += 1;
    setSaveState("saving");
    setSaveError(null);
    saveChain.current = saveChain.current
      .catch(() => undefined)
      .then(async () => {
        await persistPack(nextPacked, {
          lines: [item],
          notify: false,
          refresh: false,
        });
      })
      .then(() => {
        pendingSaves.current = Math.max(0, pendingSaves.current - 1);
        if (pendingSaves.current === 0 && !saveFailed.current) setSaveState("saved");
      })
      .catch((e) => {
        pendingSaves.current = Math.max(0, pendingSaves.current - 1);
        saveFailed.current = true;
        setSaveState("error");
        setSaveError(e instanceof Error ? e.message : "Không lưu được số soạn");
      });
  };

  const applyQty = (confirmedOverage: boolean, direction: "add" | "sub" = "add") => {
    if (!order || !active) return;
    const amount = Number(String(qtyText).replace(",", "."));
    if (!Number.isFinite(amount) || amount <= 0) {
      toast({
        title: "Số lượng không hợp lệ",
        description: "Nhập số lượng lớn hơn 0 rồi bấm OK hoặc Giảm.",
        variant: "destructive",
      });
      return;
    }
    const current =
      mode === "pack" ? packedQty(active, packed) : receivedQty(active, received);
    const next = direction === "sub" ? Math.max(0, current - amount) : current + amount;
    const limit = mode === "pack" ? orderedQty(active) : packedQty(active, packed);
    if (direction === "add" && !confirmedOverage && next > limit) {
      setOverage({
        next,
        message:
          mode === "pack"
            ? `Số soạn ${next} lớn hơn số đặt ${limit}. Xác nhận nếu vẫn lưu số vượt.`
            : `Số nhận ${next} lớn hơn số soạn ${limit}. Xác nhận nếu vẫn lưu số vượt.`,
      });
      return;
    }

    if (mode === "pack") {
      const nextPacked = { ...packed, [active.id]: next };
      setPacked(nextPacked);
      queuePackSave(active, nextPacked);
    } else {
      setReceived((prev) => ({ ...prev, [active.id]: next }));
    }
    toast({
      title:
        direction === "sub"
          ? mode === "pack"
            ? "Đã giảm số soạn"
            : "Đã giảm số nhận"
          : mode === "pack"
            ? "Đã cộng số soạn"
            : "Đã cộng số nhận",
      description: `${active.product_slug || active.product_name}: ${direction === "sub" ? "−" : "+"}${amount} → ${next}`,
    });
    setActiveId(null);
    setOverage(null);
    setQtyText("1");
    focusScan();
  };

  const nudgeQty = (delta: number) => {
    if (!order || !active) return;
    const current =
      mode === "pack" ? packedQty(active, packed) : receivedQty(active, received);
    const next = Math.max(0, current + delta);
    if (mode === "pack") {
      const nextPacked = { ...packed, [active.id]: next };
      setPacked(nextPacked);
      queuePackSave(active, nextPacked);
    } else {
      setReceived((prev) => ({ ...prev, [active.id]: next }));
    }
  };

  const retryFailedSave = () => {
    if (!order || mode !== "pack") return;
    const snapshot = { ...packedRef.current };
    pendingSaves.current += 1;
    saveFailed.current = false;
    setSaveState("saving");
    saveChain.current = saveChain.current
      .catch(() => undefined)
      .then(async () => {
        await persistPack(snapshot, { notify: false, refresh: false });
      })
      .then(() => {
        pendingSaves.current = Math.max(0, pendingSaves.current - 1);
        if (pendingSaves.current === 0 && !saveFailed.current) {
          setSaveState("saved");
          setSaveError(null);
        }
      })
      .catch((e) => {
        pendingSaves.current = Math.max(0, pendingSaves.current - 1);
        saveFailed.current = true;
        setSaveState("error");
        setSaveError(e instanceof Error ? e.message : "Không lưu được số soạn");
      });
  };

  const addOffOrder = async () => {
    if (!order || !offOrder) return;
    const name = offOrder.name.trim();
    const slug = normalizeOrderCodeText(offOrder.slug);
    if (!slug || !name) {
      toast({
        title: "Thiếu thông tin mã ngoài",
        description: "Nhập mã hàng và tên hàng trước khi thêm.",
        variant: "destructive",
      });
      return;
    }
    const add = Number(String(qtyText).replace(",", ".")) || 1;
    setBusy(true);
    try {
      const snapshot = { ...packed };
      await addItem.mutateAsync({
        orderId: order.id,
        productName: name,
        productSlug: slug,
        quantity: Math.max(1, add),
        barcode: offOrder.barcode || null,
        unit: offOrder.unit || null,
      });
      const fresh = await refetch();
      const created = fresh.data?.order_items.find(
        (it) => normalizeOrderCodeText(it.product_slug || "") === slug,
      );
      if (mode === "pack" && fresh.data) {
        const nextPacked: Record<string, number> = {};
        for (const it of fresh.data.order_items) {
          nextPacked[it.id] =
            created && it.id === created.id
              ? Math.max(1, add)
              : snapshot[it.id] ?? 0;
        }
        setPacked(nextPacked);
        hydratedOrderId.current = fresh.data.id;
        await savePacking.mutateAsync({
          orderId: order.id,
          lines: fresh.data.order_items.map((it) => ({
            itemId: it.id,
            qtyPacked: nextPacked[it.id] ?? 0,
            unit: it.unit,
            barcode: it.barcode,
          })),
          notify: false,
          refresh: false,
        });
      } else if (created) {
        setReceived((prev) => ({ ...prev, [created.id]: Math.max(1, add) }));
      }
      toast({ title: `Đã thêm mã ngoài ${slug}` });
      setOffOrder(null);
      setActiveId(null);
      focusScan();
    } catch (e) {
      toast({
        title: "Không thêm được mã",
        description: e instanceof Error ? e.message : "Lỗi",
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const saveUnit = async () => {
    const slug = active?.product_slug || offOrder?.slug;
    if (!slug) return;
    setBusy(true);
    try {
      await saveProductUnitBarcode({
        slug,
        unit: newUnit,
        barcode: newBarcode,
        ratio: Number(String(newRatio).replace(",", ".")) || 0,
      });
      await refreshProducts();
      toast({
        title: "Đã lưu đơn vị tính",
        description: `${slug}: ${newUnit.trim()} · tỷ lệ ${newRatio}${
          newBarcode.trim() ? ` · MV ${newBarcode.trim()}` : ""
        }`,
      });
      setUnitFormOpen(false);
      setNewUnit("");
      setNewRatio("1");
      setNewBarcode("");
    } catch (e) {
      toast({
        title: "Không lưu được đơn vị tính",
        description: e instanceof Error ? e.message : "Lỗi",
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const finish = async (acknowledgeOverage = false) => {
    if (!order) return;
    setBusy(true);
    try {
      if (mode === "pack") {
        const over = order.order_items.filter(
          (it) => packedQty(it, packed) > orderedQty(it),
        );
        if (over.length && !acknowledgeOverage) {
          setOverage({
            next: 0,
            message: `${over.length} dòng có số soạn lớn hơn số đặt. Xác nhận để vẫn lưu soạn hàng.`,
          });
          setBusy(false);
          return;
        }
        await saveChain.current.catch(() => undefined);
        await withRetry(() => persistPack(packed, { notify: true, refresh: true }), {
          attempts: 3,
          timeoutMs: 15_000,
          timeoutMessage: "Lưu soạn hàng quá lâu. Kiểm tra mạng rồi thử lại.",
        });
        clearDraft(order.id, mode);
        setSaveState("saved");
        toast({ title: "Đã lưu soạn hàng", description: order.order_code || "" });
      } else {
        if (!order.source_warehouse_id) {
          throw new Error("Phiếu thiếu kho xuất.");
        }
        const over = order.order_items.filter(
          (it) => receivedQty(it, received) > packedQty(it, packed),
        );
        if (over.length && !acknowledgeOverage) {
          setOverage({
            next: 0,
            message: `${over.length} dòng có số nhận lớn hơn số soạn. Xác nhận để vẫn nhận hàng.`,
          });
          setBusy(false);
          return;
        }
        await confirmReceive.mutateAsync({
          orderId: order.id,
          sourceWarehouseId: order.source_warehouse_id,
          lines: order.order_items.map((it) => ({
            itemId: it.id,
            qtyReceived: receivedQty(it, received),
            productSlug: it.product_slug,
            unit: it.unit,
          })),
        });
        toast({ title: "Đã xác nhận nhận hàng", description: order.order_code || "" });
        setOrderId(null);
      }
      setOverage(null);
    } catch (e) {
      toast({
        title: mode === "pack" ? "Lỗi soạn hàng" : "Xác nhận thất bại",
        description: e instanceof Error ? e.message : "Lỗi",
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  if (isLoading || listError) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-12 text-muted-foreground">
        {isLoading && !listError ? (
          <>
            <Loader2 className="h-5 w-5 animate-spin" />
            Đang tải phiếu…
          </>
        ) : (
          <p className="text-sm text-destructive">
            {listErrorObj instanceof Error
              ? listErrorObj.message
              : "Không tải được danh sách phiếu."}
          </p>
        )}
        {(listError || loadTimedOut) && (
          <Button type="button" variant="outline" onClick={() => void refetchList()}>
            {listFetching ? "Đang thử lại…" : "Thử lại"}
          </Button>
        )}
      </div>
    );
  }

  if (!orderId) {
    return (
      <div className="space-y-3" data-testid="phone-order-list">
        <div>
          <h2 className="text-lg font-semibold">
            {mode === "pack" ? "Soạn hàng" : "Nhận hàng"}
          </h2>
          <p className="text-sm text-muted-foreground">
            Quét mã vạch trên phiếu in để mở đúng đơn, hoặc chọn đơn trong danh sách.
          </p>
        </div>
        <div className="rounded-xl border bg-card p-3 space-y-2">
          <Label className="flex items-center gap-1.5 text-sm">
            <ScanLine className="h-4 w-4" />
            Quét mã vạch đơn
          </Label>
          <div className="flex gap-2">
            <Input
              data-testid="phone-order-scan"
              value={orderScan}
              placeholder="Mã đơn trên phiếu, ví dụ DH-100234"
              className="h-12 text-base"
              onChange={(e) => setOrderScan(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  openOrderByBarcode(orderScan);
                }
              }}
            />
            <Button
              type="button"
              className="h-12"
              data-testid="phone-order-scan-submit"
              onClick={() => openOrderByBarcode(orderScan)}
            >
              Mở
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-12 px-3"
              data-testid="phone-order-scan-camera"
              onClick={() => setOrderCameraOpen(true)}
              aria-label="Quét mã đơn bằng camera"
            >
              <Camera className="h-5 w-5" />
            </Button>
          </div>
        </div>
        {orderCameraOpen && (
          <BarcodeScanner
            onDetected={(code) => {
              setOrderCameraOpen(false);
              openOrderByBarcode(code);
            }}
            onClose={() => setOrderCameraOpen(false)}
            onManual={() => setOrderCameraOpen(false)}
          />
        )}
        {!eligible.length ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Không có phiếu chờ {mode === "pack" ? "soạn" : "nhận"}.
          </p>
        ) : (
          <div className="space-y-2">
            {eligible.map((o) => (
              <button
                key={o.id}
                type="button"
                data-testid={`phone-order-${o.order_code}`}
                className="w-full rounded-xl border bg-card p-3 text-left shadow-sm"
                onClick={() => setOrderId(o.id)}
              >
                <div className="flex items-center justify-between gap-2">
                  <OrderCodeWithStore
                    orderCode={o.order_code}
                    storeLabel={orderStoreLabel(o)}
                    testId={`phone-order-label-${o.order_code}`}
                  />
                  <Badge variant="secondary">
                    {WAREHOUSE_STATUS_LABELS[o.status] || o.status}
                  </Badge>
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {warehouseShortLabel(o.source_warehouse)} →{" "}
                  {warehouseShortLabel(o.warehouse)} · {o.order_items.length} dòng
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (detailLoading || detailError || !order) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-12 text-muted-foreground">
        {detailLoading && !detailError ? (
          <>
            <Loader2 className="h-5 w-5 animate-spin" />
            Đang mở phiếu…
          </>
        ) : (
          <p className="text-sm text-destructive">
            {detailErrorObj instanceof Error
              ? detailErrorObj.message
              : "Không mở được phiếu."}
          </p>
        )}
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              hydratedOrderId.current = null;
              setOrderId(null);
            }}
          >
            Về danh sách
          </Button>
          {(detailError || loadTimedOut) && (
            <Button type="button" onClick={() => void refetch()}>
              {detailFetching ? "Đang thử lại…" : "Thử lại"}
            </Button>
          )}
        </div>
      </div>
    );
  }

  const currentRunning = active
    ? mode === "pack"
      ? packedQty(active, packed)
      : receivedQty(active, received)
    : 0;
  const previewAdd = Number(String(qtyText).replace(",", ".")) || 0;

  return (
    <div
      className={cn("space-y-3", active ? "pb-56" : "pb-28")}
      data-testid="phone-scan-screen"
    >
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => {
            hydratedOrderId.current = null;
            setOrderId(null);
            setActiveId(null);
            setOffOrder(null);
          }}
          aria-label="Chọn đơn khác"
        >
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div className="min-w-0">
          <OrderCodeWithStore
            orderCode={order.order_code}
            storeLabel={orderStoreLabel(order)}
            testId="phone-open-order-label"
          />
          <div className="text-xs text-muted-foreground">
            {mode === "pack" ? "Soạn hàng" : "Nhận hàng"} · quét mã rồi OK
          </div>
        </div>
      </div>

      <div className="rounded-xl border bg-card p-3 space-y-2">
        <Label className="flex items-center gap-1.5 text-sm">
          <ScanLine className="h-4 w-4" />
          Quét hoặc nhập mã
        </Label>
        <div className="flex gap-2">
          <Input
            ref={scanRef}
            data-testid="phone-scan-input"
            value={scan}
            placeholder="Mã hàng hoặc mã vạch"
            className="h-12 text-base"
            onChange={(e) => setScan(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleCode(scan);
              }
            }}
          />
          <Button
            type="button"
            className="h-12"
            data-testid="phone-scan-submit"
            onClick={() => handleCode(scan)}
          >
            Tìm
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-12 px-3"
            onClick={() => setCameraOpen(true)}
            aria-label="Quét camera"
          >
            <Camera className="h-5 w-5" />
          </Button>
        </div>
        {!active && (
          <p className="text-xs text-muted-foreground">
            Quét liên tục: nhập số lượng, bấm OK, rồi quét mã tiếp. Số mới được cộng vào số đã đếm.
            Soạn dư thì bấm Giảm.
          </p>
        )}
        {mode === "pack" && saveState !== "idle" && (
          <div
            className={cn(
              "rounded-md px-2 py-1 text-xs",
              saveState === "error"
                ? "bg-destructive/10 text-destructive"
                : "bg-muted text-muted-foreground",
            )}
            data-testid="phone-save-status"
          >
            {saveState === "saving" && "Đang lưu số soạn…"}
            {saveState === "saved" && "Đã lưu số soạn"}
            {saveState === "error" && (
              <span className="flex items-center justify-between gap-2">
                <span>{saveError || "Mất kết nối khi lưu"}</span>
                <Button type="button" size="sm" variant="outline" onClick={retryFailedSave}>
                  Thử lại
                </Button>
              </span>
            )}
          </div>
        )}
      </div>

      {active && (
        <div
          ref={qtyCardRef}
          className="rounded-xl border border-sky-200 bg-sky-50 p-3 space-y-3"
          data-testid="phone-qty-card"
        >
          <div>
            <div className="font-semibold">{active.product_name}</div>
            <div className="font-mono text-xs text-muted-foreground">
              {active.product_slug} · {active.unit || "—"} · MV {active.barcode || "—"}
            </div>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <PhoneLineMeta
                stt={phoneDisplayStt(mode, order.order_items, active.id)}
                stockQty={
                  getQty(active.product_slug, active.unit) ??
                  getQty(active.barcode, active.unit)
                }
                stockLoading={stockLoading}
                uploadedAt={latestUpdatedAt}
                testId="phone-active-line-meta"
              />
              <span className="text-[10px] tabular-nums text-muted-foreground">
                đặt {orderedQty(active)} · soạn {packedQty(active, packed)}
                {mode === "receive" ? ` · nhận ${receivedQty(active, received)}` : ""}
              </span>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-white p-2">
              <div className="text-[11px] text-muted-foreground">SL đặt</div>
              <div className="text-lg font-bold tabular-nums" data-testid="phone-ordered-qty">
                {orderedQty(active)}
              </div>
            </div>
            <div className="rounded-lg bg-white p-2">
              <div className="text-[11px] text-muted-foreground">SL soạn</div>
              <div className="text-lg font-bold tabular-nums" data-testid="phone-packed-qty">
                {packedQty(active, packed)}
              </div>
            </div>
            <div className="rounded-lg bg-white p-2">
              <div className="text-[11px] text-muted-foreground">
                {mode === "pack" ? "Sau OK" : "SL nhận"}
              </div>
              <div className="text-lg font-bold tabular-nums" data-testid="phone-running-qty">
                {mode === "pack"
                  ? currentRunning + previewAdd
                  : receivedQty(active, received) + previewAdd}
              </div>
            </div>
          </div>
          {mode === "receive" && (
            <p className="text-xs text-muted-foreground">
              Đã nhận {receivedQty(active, received)} · sau OK{" "}
              {receivedQty(active, received) + previewAdd}
            </p>
          )}
          <div className="flex items-center justify-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-12 w-12"
              data-testid="phone-qty-minus"
              onClick={() => nudgeQty(-1)}
              aria-label="Giảm 1"
            >
              <Minus className="h-5 w-5" />
            </Button>
            <div className="min-w-16 text-center text-xl font-bold tabular-nums">
              {currentRunning}
            </div>
            <Button
              type="button"
              variant="outline"
              className="h-12 w-12"
              data-testid="phone-qty-plus"
              onClick={() => nudgeQty(1)}
              aria-label="Tăng 1"
            >
              <Plus className="h-5 w-5" />
            </Button>
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-11 flex-1"
              onClick={() => {
                setActiveId(null);
                focusScan();
              }}
            >
              Bỏ qua
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="h-11 flex-1"
              data-testid="phone-add-unit"
              onClick={() => setUnitFormOpen(true)}
            >
              <Plus className="mr-1 h-4 w-4" />
              ĐVT / mã vạch
            </Button>
          </div>
        </div>
      )}

      {offOrder && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2" data-testid="phone-off-order">
          <div className="font-semibold">Mã không có trong đơn</div>
          <p className="text-xs text-muted-foreground">
            {offOrder.inCatalog
              ? "Mã có trong danh mục. Có thể thêm vào đơn này."
              : "Mã ngoài danh mục. Điền tên hàng rồi thêm vào đơn."}
          </p>
          <Input
            data-testid="phone-off-slug"
            value={offOrder.slug}
            onChange={(e) => setOffOrder({ ...offOrder, slug: e.target.value })}
            placeholder="Mã hàng"
          />
          <Input
            data-testid="phone-off-name"
            value={offOrder.name}
            onChange={(e) => setOffOrder({ ...offOrder, name: e.target.value })}
            placeholder="Tên hàng"
          />
          <Input
            value={offOrder.unit}
            onChange={(e) => setOffOrder({ ...offOrder, unit: e.target.value })}
            placeholder="ĐVT"
          />
          <Input
            data-testid="phone-off-qty"
            inputMode="decimal"
            value={qtyText}
            onChange={(e) => setQtyText(e.target.value)}
            placeholder="Số lượng"
          />
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="flex-1" onClick={() => setOffOrder(null)}>
              Hủy
            </Button>
            <Button
              type="button"
              className="flex-1"
              data-testid="phone-add-off-order"
              disabled={busy}
              onClick={() => void addOffOrder()}
            >
              Thêm vào đơn
            </Button>
          </div>
          <Button
            type="button"
            variant="secondary"
            className="w-full"
            onClick={() => setUnitFormOpen(true)}
          >
            Thêm đơn vị tính / mã vạch
          </Button>
        </div>
      )}

      {unitFormOpen && (
        <div className="rounded-xl border bg-card p-3 space-y-2" data-testid="phone-unit-form">
          <div className="font-semibold">Thêm đơn vị tính</div>
          <p className="text-xs text-muted-foreground">
            Lưu ĐVT, tỷ lệ quy đổi và mã vạch vào danh mục.
          </p>
          <Input
            data-testid="phone-unit-name"
            value={newUnit}
            onChange={(e) => setNewUnit(e.target.value)}
            placeholder="Đơn vị tính, ví dụ Thùng"
          />
          <Input
            data-testid="phone-unit-ratio"
            value={newRatio}
            onChange={(e) => setNewRatio(e.target.value)}
            placeholder="1 ĐVT mới = ? ĐVT cơ sở"
            inputMode="decimal"
          />
          <div className="flex gap-2">
            <Input
              data-testid="phone-unit-barcode"
              value={newBarcode}
              onChange={(e) => setNewBarcode(e.target.value)}
              placeholder="Mã vạch — quét hoặc nhập tay"
            />
            <Button type="button" variant="outline" onClick={() => setUnitScan(true)}>
              <Camera className="h-4 w-4" />
            </Button>
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="flex-1" onClick={() => setUnitFormOpen(false)}>
              Đóng
            </Button>
            <Button
              type="button"
              className="flex-1"
              data-testid="phone-save-unit"
              disabled={busy}
              onClick={() => void saveUnit()}
            >
              Lưu đơn vị
            </Button>
          </div>
        </div>
      )}

      <div className="space-y-2">
        <div className="text-sm font-medium">Dòng trên đơn</div>
        {order.order_items.map((it) => {
          const overPack = packedQty(it, packed) > orderedQty(it);
          const overRecv = receivedQty(it, received) > packedQty(it, packed);
          return (
            <button
              key={it.id}
              type="button"
              className={cn(
                "w-full rounded-lg border p-2 text-left text-sm",
                (mode === "pack" ? overPack : overRecv) && "border-amber-400 bg-amber-50",
              )}
              onClick={() => openLine(it)}
            >
              <div className="flex justify-between gap-2">
                <span className="font-mono font-medium">{it.product_slug}</span>
              </div>
              <div className="text-xs text-muted-foreground">{it.product_name}</div>
              <div className="mt-0.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                <PhoneLineMeta
                  stt={phoneDisplayStt(mode, order.order_items, it.id)}
                  stockQty={
                    getQty(it.product_slug, it.unit) ?? getQty(it.barcode, it.unit)
                  }
                  stockLoading={stockLoading}
                  uploadedAt={latestUpdatedAt}
                  testId={`phone-line-meta-${it.product_slug}`}
                />
                <span className="tabular-nums text-muted-foreground">
                  đặt {orderedQty(it)} · soạn {packedQty(it, packed)}
                  {mode === "receive" ? ` · nhận ${receivedQty(it, received)}` : ""}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 p-3 space-y-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {active ? (
          <>
            <div className="space-y-1">
              <Label htmlFor="phone-qty">Số lượng lần này</Label>
              <Input
                id="phone-qty"
                ref={qtyRef}
                data-testid="phone-qty-input"
                inputMode="decimal"
                className="h-12 text-lg font-semibold"
                value={qtyText}
                onChange={(e) => setQtyText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    applyQty(false, "add");
                  }
                }}
              />
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                className="h-12 flex-1"
                data-testid="phone-reduce"
                onClick={() => applyQty(false, "sub")}
              >
                Giảm
              </Button>
              <Button
                type="button"
                className="h-12 flex-[1.4]"
                data-testid="phone-ok"
                onClick={() => applyQty(false, "add")}
              >
                OK
              </Button>
            </div>
          </>
        ) : (
          <Button
            type="button"
            className="h-12 w-full"
            data-testid={mode === "pack" ? "phone-finish-pack" : "phone-finish-receive"}
            disabled={busy}
            onClick={() => void finish()}
          >
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {mode === "pack" ? "Lưu soạn hàng" : "Xác nhận nhận hàng"}
          </Button>
        )}
      </div>

      {cameraOpen && (
        <BarcodeScanner
          onDetected={(code) => {
            setCameraOpen(false);
            handleCode(code);
          }}
          onClose={() => setCameraOpen(false)}
          onManual={() => setCameraOpen(false)}
        />
      )}
      {unitScan && (
        <BarcodeScanner
          onDetected={(code) => {
            setUnitScan(false);
            setNewBarcode(code);
          }}
          onClose={() => setUnitScan(false)}
          onManual={() => setUnitScan(false)}
        />
      )}

      <AlertDialog open={!!overage} onOpenChange={(open) => !open && setOverage(null)}>
        <AlertDialogContent data-testid="phone-overage-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Cảnh báo vượt số lượng</AlertDialogTitle>
            <AlertDialogDescription>{overage?.message}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Quay lại</AlertDialogCancel>
            <AlertDialogAction
              data-testid="phone-overage-confirm"
              onClick={() => {
                if (overage && overage.next === 0) {
                  setOverage(null);
                  void finish(true);
                  return;
                }
                applyQty(true, "add");
              }}
            >
              Vẫn lưu số vượt
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

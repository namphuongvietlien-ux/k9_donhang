import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Camera, Loader2, Plus, ScanLine } from "lucide-react";
import BarcodeScanner from "@/components/admin/BarcodeScanner";
import {
  useWarehouseOrder,
  useWarehouseOrderMutations,
  useWarehouseOrders,
  type WarehouseOrderItem,
} from "@/hooks/useWarehouseOrders";
import { useProducts, type Product } from "@/hooks/useProducts";
import { useStoreScope } from "@/hooks/useStoreScope";
import { resolveCatalogScan } from "@/lib/catalogSearch";
import { normalizeOrderCodeText } from "@/lib/packingWindows";
import { warehouseShortLabel } from "@/lib/warehouseMeta";
import { WAREHOUSE_STATUS_LABELS } from "@/lib/warehouseOrders";
import { saveProductUnitBarcode } from "@/lib/saveProductUnit";
import { orderCodesMatch } from "@/lib/orderBarcode";
import { phoneDisplayStt } from "@/lib/phoneLineStt";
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

function lineMatches(it: WarehouseOrderItem, code: string) {
  const q = normalizeOrderCodeText(code);
  if (!q) return false;
  if (normalizeOrderCodeText(it.product_slug || "") === q) return true;
  const bc = String(it.barcode || "").replace(/\D/g, "");
  const digits = code.replace(/\D/g, "");
  return !!digits && digits.length >= 6 && bc === digits;
}

export default function PhonePackReceiveFlow({ mode }: { mode: Mode }) {
  const { warehouseId: scopedWhId, isStoreScoped } = useStoreScope();
  const { data: orders, isLoading } = useWarehouseOrders({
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
  const { data: order, isLoading: detailLoading, refetch } = useWarehouseOrder(orderId);
  const { savePacking, addItem, confirmReceive } = useWarehouseOrderMutations();
  const { products, refreshProducts } = useProducts();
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
  const [unitKind, setUnitKind] = useState<"barcode_replace" | "unit_add" | null>(null);
  const [unitReview, setUnitReview] = useState(false);
  const [unitAck, setUnitAck] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [attachItemId, setAttachItemId] = useState("");
  const [newUnit, setNewUnit] = useState("");
  const [newRatio, setNewRatio] = useState("1");
  const [newBarcode, setNewBarcode] = useState("");
  const [unitScan, setUnitScan] = useState(false);
  const scanRef = useRef<HTMLInputElement>(null);
  const qtyRef = useRef<HTMLInputElement>(null);

  const catalog = useMemo(
    () => (Array.isArray(products) ? (products as CatalogRow[]) : []),
    [products],
  );

  useEffect(() => {
    if (!order) return;
    const nextPacked: Record<string, number> = {};
    const nextRecv: Record<string, number> = {};
    for (const it of order.order_items) {
      nextPacked[it.id] = it.qty_packed == null ? 0 : Number(it.qty_packed) || 0;
      nextRecv[it.id] = it.qty_received == null ? 0 : Number(it.qty_received) || 0;
    }
    setPacked(nextPacked);
    setReceived(nextRecv);
  }, [order]);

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
    toast({ title: `Đã mở ${hit.order_code}` });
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

  const persistPack = async (nextPacked: Record<string, number>) => {
    if (!order) return;
    await savePacking.mutateAsync({
      orderId: order.id,
      lines: order.order_items.map((it) => ({
        itemId: it.id,
        qtyPacked: nextPacked[it.id] ?? 0,
        unit: it.unit,
        barcode: it.barcode,
      })),
    });
    await refetch();
  };

  const applyQty = async (confirmedOverage: boolean) => {
    if (!order || !active) return;
    const add = Number(String(qtyText).replace(",", "."));
    if (!Number.isFinite(add) || add <= 0) {
      toast({
        title: "Số lượng không hợp lệ",
        description: "Nhập số lượng lớn hơn 0 rồi bấm OK.",
        variant: "destructive",
      });
      return;
    }
    const current =
      mode === "pack" ? packedQty(active, packed) : receivedQty(active, received);
    const next = current + add;
    const limit = mode === "pack" ? orderedQty(active) : packedQty(active, packed);
    if (!confirmedOverage && next > limit) {
      setOverage({
        next,
        message:
          mode === "pack"
            ? `Số soạn ${next} lớn hơn số đặt ${limit}. Xác nhận nếu vẫn lưu số vượt.`
            : `Số nhận ${next} lớn hơn số soạn ${limit}. Xác nhận nếu vẫn lưu số vượt.`,
      });
      return;
    }

    setBusy(true);
    try {
      if (mode === "pack") {
        const nextPacked = { ...packed, [active.id]: next };
        setPacked(nextPacked);
        await persistPack(nextPacked);
      } else {
        setReceived((prev) => ({ ...prev, [active.id]: next }));
      }
      toast({
        title: mode === "pack" ? "Đã cộng số soạn" : "Đã cộng số nhận",
        description: `${active.product_slug || active.product_name}: +${add} → ${next}`,
      });
      setActiveId(null);
      setOverage(null);
      setQtyText("1");
      focusScan();
    } catch (e) {
      toast({
        title: "Không lưu được",
        description: e instanceof Error ? e.message : "Lỗi",
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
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
        await savePacking.mutateAsync({
          orderId: order.id,
          lines: fresh.data.order_items.map((it) => ({
            itemId: it.id,
            qtyPacked: nextPacked[it.id] ?? 0,
            unit: it.unit,
            barcode: it.barcode,
          })),
        });
        await refetch();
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

  const catalogForSlug = (slug: string) =>
    catalog.find(
      (p) => normalizeOrderCodeText(p.slug || "") === normalizeOrderCodeText(slug),
    ) || null;

  const openUnitFlow = (
    kind: "barcode_replace" | "unit_add",
    slug: string,
    barcode = "",
  ) => {
    const product = catalogForSlug(slug);
    setUnitKind(kind);
    setUnitReview(false);
    setUnitAck(false);
    setUnitFormOpen(true);
    setNewBarcode(barcode);
    if (kind === "barcode_replace") {
      setNewUnit(product?.unit || active?.unit || "cái");
      setNewRatio("1");
    } else {
      setNewUnit("");
      setNewRatio("");
    }
  };

  const closeUnitFlow = () => {
    setUnitFormOpen(false);
    setUnitKind(null);
    setUnitReview(false);
    setUnitAck(false);
    setAttachOpen(false);
    setNewUnit("");
    setNewRatio("1");
    setNewBarcode("");
  };

  const reviewUnit = () => {
    const slug = active?.product_slug || (attachItemId
      ? order?.order_items.find((it) => it.id === attachItemId)?.product_slug
      : offOrder?.slug);
    if (!slug || !unitKind) return;
    if (!newBarcode.trim()) {
      toast({
        title: "Thiếu mã vạch",
        description: "Quét mã vạch trên hàng thật rồi mới xác nhận.",
        variant: "destructive",
      });
      return;
    }
    if (unitKind === "unit_add") {
      const ratio = Number(String(newRatio).replace(",", "."));
      if (!newUnit.trim() || !Number.isFinite(ratio) || ratio <= 1) {
        toast({
          title: "Thiếu ĐVT hoặc tỷ lệ",
          description: "Chọn Hộp, Lốc hoặc Thùng và nhập 1 ĐVT mới bằng bao nhiêu ĐVT cơ sở.",
          variant: "destructive",
        });
        return;
      }
    }
    setUnitAck(false);
    setUnitReview(true);
  };

  const saveUnit = async () => {
    const attached = attachItemId
      ? order?.order_items.find((it) => it.id === attachItemId)
      : null;
    const slug = active?.product_slug || attached?.product_slug || offOrder?.slug;
    if (!slug || !unitKind || !unitAck) return;
    setBusy(true);
    try {
      const product = catalogForSlug(slug);
      const ratio =
        unitKind === "barcode_replace"
          ? Number(product?.unit_2_ratio) > 1 &&
            newUnit.trim().toLowerCase() === String(product?.unit_2 || "").trim().toLowerCase()
            ? Number(product?.unit_2_ratio)
            : 1
          : Number(String(newRatio).replace(",", ".")) || 0;
      const saved = await saveProductUnitBarcode({
        slug,
        unit: newUnit,
        barcode: newBarcode,
        ratio,
        kind: unitKind,
        orderCode: order?.order_code || undefined,
      });
      await refreshProducts();
      toast({
        title: unitKind === "barcode_replace" ? "Đã đổi mã vạch" : "Đã thêm đơn vị tính",
        description: `${slug}: ${newUnit.trim()} · MV ${newBarcode.trim()}${
          saved.oldBarcode ? ` · mã cũ ${saved.oldBarcode} vẫn quét được` : ""
        }. Đã ghi vào lịch sử cập nhật MISA.`,
      });
      closeUnitFlow();
      setOffOrder(null);
    } catch (e) {
      toast({
        title: "Không lưu được thay đổi",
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
        await persistPack(packed);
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

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-12 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
        Đang tải phiếu…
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
                  <span className="font-mono font-semibold">{o.order_code}</span>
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

  if (detailLoading || !order) {
    return (
      <div className="flex items-center justify-center gap-2 py-12 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
        Đang mở phiếu…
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
    <div className="space-y-3 pb-36" data-testid="phone-scan-screen">
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => {
            setOrderId(null);
            setActiveId(null);
            setOffOrder(null);
          }}
          aria-label="Chọn đơn khác"
        >
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div className="min-w-0">
          <div className="font-mono font-semibold">{order.order_code}</div>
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
        <p className="text-xs text-muted-foreground">
          Quét liên tục: nhập số lượng, bấm OK, rồi quét mã tiếp. Số mới được cộng vào số đã đếm.
        </p>
      </div>

      {active && (
        <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 space-y-3" data-testid="phone-qty-card">
          <div className="flex items-start gap-3">
            <div
              className="flex h-14 min-w-14 items-center justify-center rounded-lg bg-sky-700 px-2 text-2xl font-bold text-white tabular-nums"
              data-testid="phone-scan-stt"
            >
              {phoneDisplayStt(mode, order.order_items, active.id) ?? "—"}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-medium text-sky-800">
                {mode === "pack" ? "STT trên phiếu soạn" : "STT trên phiếu nhận"}
              </div>
              <div className="font-semibold">{active.product_name}</div>
              <div className="font-mono text-xs text-muted-foreground">
                {active.product_slug} · {active.unit || "—"} · MV {active.barcode || "—"}
              </div>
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
                  : receivedQty(active, received)}
              </div>
            </div>
          </div>
          {mode === "receive" && (
            <p className="text-xs text-muted-foreground">
              Đã nhận {receivedQty(active, received)} · sau OK{" "}
              {receivedQty(active, received) + previewAdd}
            </p>
          )}
          <div className="space-y-1">
            <Label htmlFor="phone-qty">Số lượng lần này (cộng dồn)</Label>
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
                  void applyQty(false);
                }
              }}
            />
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-12 flex-1"
              onClick={() => {
                setActiveId(null);
                focusScan();
              }}
            >
              Bỏ qua
            </Button>
            <Button
              type="button"
              className="h-12 flex-1"
              data-testid="phone-ok"
              disabled={busy}
              onClick={() => void applyQty(false)}
            >
              OK
            </Button>
          </div>
          <div className="grid grid-cols-1 gap-2">
            <Button
              type="button"
              variant="secondary"
              className="w-full"
              data-testid="phone-replace-barcode"
              onClick={() => openUnitFlow("barcode_replace", active.product_slug || "")}
            >
              Mã vạch đã đổi
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="w-full"
              data-testid="phone-add-unit"
              onClick={() => openUnitFlow("unit_add", active.product_slug || "")}
            >
              <Plus className="mr-1 h-4 w-4" />
              Thêm ĐVT hộp / lốc / thùng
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
          {!offOrder.inCatalog && /^\d{6,}$/.test(offOrder.code) && (
            <Button
              type="button"
              variant="secondary"
              className="w-full"
              data-testid="phone-attach-barcode"
              onClick={() => {
                setAttachOpen(true);
                setAttachItemId(order?.order_items[0]?.id || "");
              }}
            >
              Mã vạch mới của hàng trên đơn
            </Button>
          )}
        </div>
      )}

      {attachOpen && order && offOrder && (
        <div className="rounded-xl border bg-card p-3 space-y-2" data-testid="phone-attach-form">
          <div className="font-semibold">Gắn mã vạch mới</div>
          <p className="text-xs text-muted-foreground">
            Mã vừa quét: <span className="font-mono">{offOrder.code}</span>. Chọn đúng mã hàng trên đơn. Chưa lưu ở bước này.
          </p>
          <select
            className="h-11 w-full rounded-md border bg-background px-3 text-sm"
            data-testid="phone-attach-line"
            value={attachItemId}
            onChange={(e) => setAttachItemId(e.target.value)}
          >
            {order.order_items.map((it) => (
              <option key={it.id} value={it.id}>
                {it.product_slug} · {it.product_name}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="flex-1" onClick={() => setAttachOpen(false)}>
              Hủy
            </Button>
            <Button
              type="button"
              className="flex-1"
              data-testid="phone-attach-next"
              onClick={() => {
                const line = order.order_items.find((it) => it.id === attachItemId);
                if (!line?.product_slug) return;
                setActiveId(line.id);
                openUnitFlow("barcode_replace", line.product_slug, offOrder.code);
              }}
            >
              Tiếp tục đối chiếu
            </Button>
          </div>
        </div>
      )}

      {unitFormOpen && unitKind && (
        <div className="rounded-xl border bg-card p-3 space-y-2" data-testid="phone-unit-form">
          <div className="font-semibold">
            {unitKind === "barcode_replace" ? "Đổi mã vạch" : "Thêm đơn vị tính"}
          </div>
          <p className="text-xs text-muted-foreground">
            {unitReview
              ? "Đối chiếu lại với hàng thật. Chỉ lưu khi đã tick xác nhận."
              : "Bước 1: nhập thông tin. Bước 2: xác nhận. Chưa ghi danh mục ở bước này."}
          </p>
          {!unitReview ? (
            <>
              {unitKind === "unit_add" && (
                <div className="flex flex-wrap gap-2">
                  {["Hộp", "Lốc", "Thùng"].map((unit) => (
                    <Button
                      key={unit}
                      type="button"
                      size="sm"
                      variant={newUnit === unit ? "default" : "outline"}
                      onClick={() => setNewUnit(unit)}
                    >
                      {unit}
                    </Button>
                  ))}
                </div>
              )}
              <Input
                data-testid="phone-unit-name"
                value={newUnit}
                onChange={(e) => setNewUnit(e.target.value)}
                placeholder={unitKind === "unit_add" ? "Đơn vị tính" : "ĐVT đang đổi mã vạch"}
              />
              {unitKind === "unit_add" && (
                <Input
                  data-testid="phone-unit-ratio"
                  value={newRatio}
                  onChange={(e) => setNewRatio(e.target.value)}
                  placeholder="1 ĐVT mới = ? ĐVT cơ sở"
                  inputMode="decimal"
                />
              )}
              <div className="flex gap-2">
                <Input
                  data-testid="phone-unit-barcode"
                  value={newBarcode}
                  onChange={(e) => setNewBarcode(e.target.value)}
                  placeholder="Mã vạch mới — quét hoặc nhập tay"
                />
                <Button type="button" variant="outline" onClick={() => setUnitScan(true)}>
                  <Camera className="h-4 w-4" />
                </Button>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" className="flex-1" onClick={closeUnitFlow}>
                  Đóng
                </Button>
                <Button
                  type="button"
                  className="flex-1"
                  data-testid="phone-review-unit"
                  onClick={reviewUnit}
                >
                  Xem lại
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm space-y-1" data-testid="phone-unit-review">
                <div>Mã hàng: <strong>{active?.product_slug || offOrder?.slug}</strong></div>
                <div>Tên: {active?.product_name || offOrder?.name || "—"}</div>
                <div>ĐVT: {newUnit}</div>
                {unitKind === "unit_add" && <div>Tỷ lệ: 1 {newUnit} = {newRatio} ĐVT cơ sở</div>}
                <div>Mã vạch mới: <span className="font-mono">{newBarcode}</span></div>
                {unitKind === "barcode_replace" && (
                  <div>
                    Mã vạch cũ:{" "}
                    <span className="font-mono">
                      {catalogForSlug(active?.product_slug || offOrder?.slug || "")?.barcode || "chưa có"}
                    </span>
                    . Mã cũ vẫn quét được sau khi lưu.
                  </div>
                )}
              </div>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  data-testid="phone-unit-ack"
                  checked={unitAck}
                  onChange={(e) => setUnitAck(e.target.checked)}
                />
                <span>Tôi đã đối chiếu đúng mã hàng, đúng ĐVT và mã vạch trên hàng thật.</span>
              </label>
              <div className="flex gap-2">
                <Button type="button" variant="outline" className="flex-1" onClick={() => setUnitReview(false)}>
                  Sửa lại
                </Button>
                <Button
                  type="button"
                  className="flex-1"
                  data-testid="phone-save-unit"
                  disabled={busy || !unitAck}
                  onClick={() => void saveUnit()}
                >
                  Lưu và ghi lịch sử
                </Button>
              </div>
            </>
          )}
        </div>
      )}

      <div className="space-y-2">
        <div className="text-sm font-medium">
          {mode === "pack" ? "Dòng trên đơn · STT phiếu soạn" : "Dòng trên đơn · STT phiếu nhận mới"}
        </div>
        {order.order_items.map((it) => {
          const overPack = packedQty(it, packed) > orderedQty(it);
          const overRecv = receivedQty(it, received) > packedQty(it, packed);
          const stt = phoneDisplayStt(mode, order.order_items, it.id);
          return (
            <button
              key={it.id}
              type="button"
              data-testid={`phone-line-${it.product_slug}`}
              className={cn(
                "w-full rounded-lg border p-2 text-left text-sm",
                (mode === "pack" ? overPack : overRecv) && "border-amber-400 bg-amber-50",
              )}
              onClick={() => openLine(it)}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="flex items-center gap-2 font-mono font-medium">
                  <span
                    className="inline-flex h-7 min-w-7 items-center justify-center rounded-md bg-slate-800 px-1.5 text-sm font-bold text-white tabular-nums"
                    data-testid={`phone-line-stt-${it.product_slug}`}
                  >
                    {stt ?? "—"}
                  </span>
                  {it.product_slug}
                </span>
                <span className="tabular-nums text-muted-foreground">
                  đặt {orderedQty(it)} · soạn {packedQty(it, packed)}
                  {mode === "receive" ? ` · nhận ${receivedQty(it, received)}` : ""}
                </span>
              </div>
              <div className="text-xs text-muted-foreground">
                {it.product_name}
                {mode === "receive" && stt == null ? " · không có trên phiếu nhận" : ""}
              </div>
            </button>
          );
        })}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 p-3">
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
                void applyQty(true);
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

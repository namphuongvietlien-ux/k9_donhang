import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import {
  catalogChangeKindLabel,
  exportCatalogChangesWorkbook,
  listCatalogChanges,
  markCatalogChangesUpdated,
  type CatalogChangeRow,
} from "@/lib/catalogChangeHistory";

export default function CatalogChangeHistoryPanel() {
  const { toast } = useToast();
  const { user } = useAuth();
  const [rows, setRows] = useState<CatalogChangeRow[]>([]);
  const [onlyPending, setOnlyPending] = useState(true);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setBusy(true);
    try {
      setRows(await listCatalogChanges());
    } catch (e) {
      toast({
        title: "Không tải được lịch sử",
        description: e instanceof Error ? e.message : "Lỗi",
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void load();
    // Tải một lần khi mở trang lịch sử.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visible = useMemo(
    () => (onlyPending ? rows.filter((row) => row.misa_status === "pending") : rows),
    [onlyPending, rows],
  );
  const selectedIds = visible.filter((row) => selected[row.id]).map((row) => row.id);

  const exportRows = () => {
    const source = selectedIds.length
      ? visible.filter((row) => selected[row.id])
      : visible;
    if (!source.length) {
      toast({ title: "Không có dòng để xuất", variant: "destructive" });
      return;
    }
    exportCatalogChangesWorkbook(source);
  };

  const markUpdated = async () => {
    if (!selectedIds.length) {
      toast({ title: "Chọn dòng đã cập nhật trên MISA", variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      await markCatalogChangesUpdated(selectedIds, user?.email || "không rõ");
      setSelected({});
      await load();
      toast({ title: `Đã đánh dấu ${selectedIds.length} dòng` });
    } catch (e) {
      toast({
        title: "Không đánh dấu được",
        description: e instanceof Error ? e.message : "Lỗi",
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3" data-testid="catalog-change-history">
      <div>
        <h2 className="text-lg font-semibold">Lịch sử ĐVT và mã vạch</h2>
        <p className="text-sm text-muted-foreground">
          Các lần soạn hàng đổi mã vạch hoặc thêm hộp / lốc / thùng. Xuất Excel để cập nhật MISA, rồi đánh dấu đã cập nhật.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant={onlyPending ? "default" : "outline"} onClick={() => setOnlyPending(true)}>
          Chưa cập nhật MISA
        </Button>
        <Button type="button" variant={!onlyPending ? "default" : "outline"} onClick={() => setOnlyPending(false)}>
          Tất cả
        </Button>
        <Button type="button" variant="outline" onClick={() => void load()} disabled={busy}>
          Tải lại
        </Button>
        <Button type="button" data-testid="catalog-change-export" onClick={exportRows}>
          Xuất Excel MISA
        </Button>
        <Button type="button" variant="secondary" data-testid="catalog-change-mark" disabled={busy} onClick={() => void markUpdated()}>
          Đánh dấu đã cập nhật
        </Button>
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left">
            <tr>
              <th className="p-2">Chọn</th>
              <th className="p-2">Loại</th>
              <th className="p-2">Mã hàng</th>
              <th className="p-2">ĐVT</th>
              <th className="p-2">Tỷ lệ</th>
              <th className="p-2">Mã vạch cũ</th>
              <th className="p-2">Mã vạch mới</th>
              <th className="p-2">Đơn</th>
              <th className="p-2">Người ghi</th>
              <th className="p-2">MISA</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.id} className="border-t">
                <td className="p-2">
                  <input
                    type="checkbox"
                    checked={!!selected[row.id]}
                    onChange={(e) => setSelected((prev) => ({ ...prev, [row.id]: e.target.checked }))}
                  />
                </td>
                <td className="p-2">{catalogChangeKindLabel(row.change_kind)}</td>
                <td className="p-2 font-mono">{row.product_slug}</td>
                <td className="p-2">{row.unit}</td>
                <td className="p-2">{row.ratio ?? "—"}</td>
                <td className="p-2 font-mono">{row.old_barcode || "—"}</td>
                <td className="p-2 font-mono">{row.new_barcode || "—"}</td>
                <td className="p-2">{row.order_code || "—"}</td>
                <td className="p-2">{row.created_by || "—"}</td>
                <td className="p-2">{row.misa_status === "updated" ? "Đã cập nhật" : "Chưa"}</td>
              </tr>
            ))}
            {!visible.length && (
              <tr>
                <td className="p-3 text-muted-foreground" colSpan={10}>
                  {busy ? "Đang tải…" : "Chưa có thay đổi."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * STT trên màn soạn / nhận điện thoại.
 * Soạn hàng: giữ STT gốc của phiếu, có thể đứt quãng.
 * Nhận hàng: đánh lại 1, 2, 3… trên các dòng đã soạn, khớp phiếu xuất mới.
 */

export type SttLine = {
  id: string;
  stt?: number | null;
  qty_packed?: number | null;
};

function originalStt(line: SttLine, index: number): number {
  const stt = Number(line.stt);
  return Number.isFinite(stt) && stt > 0 ? stt : index + 1;
}

function sortByOriginalStt<T extends SttLine>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const aStt = Number(a.stt);
    const bStt = Number(b.stt);
    const aOk = Number.isFinite(aStt) && aStt > 0;
    const bOk = Number.isFinite(bStt) && bStt > 0;
    if (aOk && bOk && aStt !== bStt) return aStt - bStt;
    if (aOk !== bOk) return aOk ? -1 : 1;
    return String(a.id).localeCompare(String(b.id));
  });
}

/** STT hiện trên phiếu nhân viên đang cầm. null = dòng không có trên phiếu nhận. */
export function phoneDisplayStt(
  mode: "pack" | "receive",
  items: SttLine[],
  itemId: string,
): number | null {
  const ordered = sortByOriginalStt(items);
  if (mode === "pack") {
    const index = ordered.findIndex((line) => line.id === itemId);
    if (index < 0) return null;
    return originalStt(ordered[index], index);
  }

  let next = 0;
  for (const line of ordered) {
    if ((Number(line.qty_packed) || 0) <= 0) continue;
    next += 1;
    if (line.id === itemId) return next;
  }
  return null;
}

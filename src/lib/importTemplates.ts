/** File mẫu CSV (mở được bằng Excel) — khớp cột import K9/GAS */

export type TemplateKind =
  | "stockQ7"
  | "stockFlat"
  | "catalogFast"
  | "orderDhDc"
  | "transferDc";

const TEMPLATES: Record<
  TemplateKind,
  { filename: string; headers: string[]; sampleRows: string[][] }
> = {
  /** MISA TỔNG HỢP TỒN KHO — tải file xlsx trong public/, không dùng CSV */
  stockQ7: {
    filename: "TONG_HOP_TON_KHO.xlsx",
    headers: ["Tên hàng hóa", "Mã hàng hóa", "Đơn vị tính", "Đầu kỳ", "Nhập kho", "Xuất kho", "Cuối kỳ", "Cửa hàng"],
    sampleRows: [],
  },
  /** Cấu trúc cũ (GAS TON_Q7): một kho, mã chưa có được tạo mới */
  stockFlat: {
    filename: "mau-ton-kho-Q7.csv",
    headers: ["Mã hàng", "Mã vạch", "Tên hàng", "ĐVT", "Tồn kho"],
    sampleRows: [
      ["TAM1014", "", "Tăm nhựa Vinon hộp 100", "Hộp", "120"],
      ["SUA001", "", "Sữa tắm chó 500ml", "Chai", "45"],
    ],
  },
  catalogFast: {
    filename: "mau-danh-sach-hang-hoa.csv",
    headers: ["Mã hàng hóa", "TEN HANG HOA", "Đơn vị tính", "Trạng thái", "Mã vạch", "Giá bán"],
    sampleRows: [
      ["TAM1014", "Tăm nhựa Vinon hộp 100", "Hộp", "Đang theo dõi", "8936000000001", "15000"],
      ["TAM1014-L", "Tăm nhựa Vinon lẻ", "Cái", "Ngừng theo dõi", "", "2000"],
    ],
  },
  orderDhDc: {
    filename: "mau-phieu-DH-DC.csv",
    headers: ["Mã hàng", "Tên hàng", "ĐVT", "Số lượng"],
    sampleRows: [
      ["TAM1014", "Tăm nhựa Vinon hộp 100", "Hộp", "10"],
      ["SUA001", "Sữa tắm chó 500ml", "Chai", "5"],
    ],
  },
  transferDc: {
    filename: "mau-dieu-chuyen-DC.csv",
    headers: [
      "Mã lệnh",
      "Mã hàng",
      "Tên hàng",
      "ĐVT",
      "Số lượng xuất",
      "Kho xuất",
      "Kho nhận",
      "Ghi chú",
    ],
    sampleRows: [
      ["DC-100001", "TAM1014", "Tăm nhựa Vinon hộp 100", "Hộp", "20", "Q7", "Q8", ""],
      ["DC-100001", "SUA001", "Sữa tắm chó 500ml", "Chai", "8", "Q7", "Q8", ""],
      ["", "CAT002", "Cát vệ sinh 5kg", "Bao", "3", "Q7", "Q5", "Giao buổi sáng"],
    ],
  },
};

function toCsv(headers: string[], rows: string[][]): string {
  const esc = (v: string) => {
    if (/[",\n\r]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
    return v;
  };
  return ["\uFEFF" + headers.map(esc).join(",")]
    .concat(rows.map((r) => r.map(esc).join(",")))
    .join("\r\n");
}

export function downloadImportTemplate(kind: TemplateKind) {
  if (kind === "stockQ7") {
    const a = document.createElement("a");
    a.href = "/mau-tong-hop-ton-kho.xlsx";
    a.download = "TONG_HOP_TON_KHO.xlsx";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return;
  }
  const t = TEMPLATES[kind];
  const blob = new Blob([toCsv(t.headers, t.sampleRows)], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = t.filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

export function getTemplateLabel(kind: TemplateKind): string {
  switch (kind) {
    case "stockQ7":
      return "Mẫu TỔNG HỢP TỒN KHO";
    case "stockFlat":
      return "Mẫu file tồn kho (1 kho)";
    case "catalogFast":
      return "Mẫu danh sách hàng hóa";
    case "orderDhDc":
      return "Mẫu phiếu DH/DC";
    case "transferDc":
      return "Mẫu điều chuyển DC";
  }
}

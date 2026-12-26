/**
 * Mã vạch phiếu kho: giá trị in = mã đơn (order_code), ví dụ DH-100234.
 * Code 128-B, đủ chữ, số và dấu gạch.
 */

const CODE128_B_START = 104;
const CODE128_STOP = 106;

/** Mẫu vạch Code 128, chỉ số 0–106. */
const PATTERNS = [
  "11011001100", "11001101100", "11001100110", "10010011000", "10010001100",
  "10001001100", "10011001000", "10011000100", "10001100100", "11001001000",
  "11001000100", "11000100100", "10110011100", "10011011100", "10011001110",
  "10111001100", "10011101100", "10011100110", "11001110010", "11001011100",
  "11001001110", "11011100100", "11001110100", "11101101110", "11101001100",
  "11100101100", "11100100110", "11101100100", "11100110100", "11100110010",
  "11011011000", "11011000110", "11000110110", "10100011000", "10001011000",
  "10001000110", "10110001000", "10001101000", "10001100010", "11010001000",
  "11000101000", "11000100010", "10110111000", "10110001110", "10001101110",
  "10111011000", "10111000110", "10001110110", "11101110110", "11010001110",
  "11000101110", "11011101000", "11011100010", "11011101110", "11101011000",
  "11101000110", "11100010110", "11101101000", "11101100010", "11100011010",
  "11101111010", "11001000010", "11110001010", "10100110000", "10100001100",
  "10010110000", "10010000110", "10000101100", "10000100110", "10110010000",
  "10110000100", "10011010000", "10011000010", "10000110100", "10000110010",
  "11000010010", "11001010000", "11110111010", "11000010100", "10001111010",
  "10100111100", "10010111100", "10010011110", "10111100100", "10011110100",
  "10011110010", "11110100100", "11110010100", "11110010010", "11011011110",
  "11011110110", "11110110110", "10101111000", "10100011110", "10001011110",
  "10111101000", "10111100010", "11110101000", "11110100010", "10111011110",
  "10111101110", "11101011110", "11110101110", "11010000100", "11010010000",
  "11010011100", "1100011101011",
];

/** Giá trị mã vạch in trên phiếu = mã đơn, đã trim. */
export function orderBarcodeValue(orderCode: string | null | undefined): string {
  return String(orderCode || "").trim();
}

export function normalizeOrderBarcode(raw: string | null | undefined): string {
  return orderBarcodeValue(raw).toUpperCase().replace(/\s+/g, "");
}

export function orderCodesMatch(
  scanned: string | null | undefined,
  orderCode: string | null | undefined,
): boolean {
  const a = normalizeOrderBarcode(scanned);
  const b = normalizeOrderBarcode(orderCode);
  if (!a || !b) return false;
  if (a === b) return true;
  const compact = (s: string) => s.replace(/[^A-Z0-9]/g, "");
  return compact(a) === compact(b) && compact(a).length >= 4;
}

function code128Values(text: string): number[] | null {
  const values: number[] = [CODE128_B_START];
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (code < 32 || code > 126) return null;
    values.push(code - 32);
  }
  let sum = values[0];
  for (let i = 1; i < values.length; i++) sum += values[i] * i;
  values.push(sum % 103);
  values.push(CODE128_STOP);
  return values;
}

/** SVG mã vạch Code 128. Trả về chuỗi rỗng nếu mã không in được. */
export function orderBarcodeSvg(
  orderCode: string | null | undefined,
  opts?: { height?: number; module?: number },
): string {
  const value = orderBarcodeValue(orderCode);
  if (!value) return "";
  const symbols = code128Values(value);
  if (!symbols) return "";
  const modulePx = opts?.module ?? 1.6;
  const height = opts?.height ?? 48;
  let x = 10;
  const rects: string[] = [];
  for (const symbol of symbols) {
    const pattern = PATTERNS[symbol];
    if (!pattern) return "";
    for (const bit of pattern) {
      if (bit === "1") {
        rects.push(
          `<rect x="${x.toFixed(2)}" y="0" width="${modulePx}" height="${height}" fill="#0f172a"/>`,
        );
      }
      x += modulePx;
    }
  }
  const width = x + 10;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Mã vạch đơn ${escapeXml(value)}" ` +
    `width="${width.toFixed(1)}" height="${height}" viewBox="0 0 ${width.toFixed(1)} ${height}">` +
    `<rect width="100%" height="100%" fill="#fff"/>` +
    rects.join("") +
    `</svg>`
  );
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

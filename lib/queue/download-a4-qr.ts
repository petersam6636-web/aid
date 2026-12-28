const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
const PRINTED_QR_SIZE_MM = 180;
const HEADING_QR_GAP_MM = 12;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function getSvgDimension(svg: SVGElement): number {
  const viewBoxAttr = svg.getAttribute("viewBox");
  if (viewBoxAttr) {
    const parts = viewBoxAttr
      .trim()
      .split(/[\s,]+/)
      .map((part) => Number(part));
    if (parts.length === 4 && Number.isFinite(parts[2]) && parts[2] > 0) {
      return parts[2];
    }
  }

  const widthAttr = Number(svg.getAttribute("width"));
  if (Number.isFinite(widthAttr) && widthAttr > 0) {
    return widthAttr;
  }

  return 0;
}

export function buildCenteredA4QrSvg({
  qrInnerHtml,
  qrViewBoxSize,
  heading,
}: {
  qrInnerHtml: string;
  qrViewBoxSize: number;
  heading?: string;
}): string {
  if (!Number.isFinite(qrViewBoxSize) || qrViewBoxSize <= 0) {
    throw new Error("The QR code has no printable dimensions.");
  }

  const trimmedHeading = heading?.trim() ?? "";
  const qrOffsetX = (A4_WIDTH_MM - PRINTED_QR_SIZE_MM) / 2;
  const scale = PRINTED_QR_SIZE_MM / qrViewBoxSize;

  if (!trimmedHeading) {
    const qrOffsetY = (A4_HEIGHT_MM - PRINTED_QR_SIZE_MM) / 2;
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${A4_WIDTH_MM}mm" height="${A4_HEIGHT_MM}mm" viewBox="0 0 ${A4_WIDTH_MM} ${A4_HEIGHT_MM}">`,
      `<rect width="${A4_WIDTH_MM}" height="${A4_HEIGHT_MM}" fill="#ffffff"/>`,
      `<g transform="translate(${qrOffsetX} ${qrOffsetY}) scale(${scale})">${qrInnerHtml}</g>`,
      "</svg>",
    ].join("");
  }

  const fontSize = trimmedHeading.length > 18 ? 11.5 : 14;
  const totalHeight = fontSize + HEADING_QR_GAP_MM + PRINTED_QR_SIZE_MM;
  const topY = (A4_HEIGHT_MM - totalHeight) / 2;
  const headingBaselineY = topY + fontSize * 0.85;
  const qrOffsetY = topY + fontSize + HEADING_QR_GAP_MM;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${A4_WIDTH_MM}mm" height="${A4_HEIGHT_MM}mm" viewBox="0 0 ${A4_WIDTH_MM} ${A4_HEIGHT_MM}">`,
    `<rect width="${A4_WIDTH_MM}" height="${A4_HEIGHT_MM}" fill="#ffffff"/>`,
    `<text x="${A4_WIDTH_MM / 2}" y="${headingBaselineY.toFixed(2)}" text-anchor="middle" fill="#0B1220" font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif" font-size="${fontSize}" font-weight="800" letter-spacing="-0.2">${escapeXml(trimmedHeading)}</text>`,
    `<g transform="translate(${qrOffsetX} ${qrOffsetY.toFixed(2)}) scale(${scale})">${qrInnerHtml}</g>`,
    "</svg>",
  ].join("");
}

export function downloadCenteredA4QrSheet({
  container,
  fileName,
  heading,
}: {
  container: HTMLElement | null;
  fileName: string;
  heading?: string;
}): void {
  const qrSvg = container?.querySelector("svg");
  if (!qrSvg) {
    throw new Error("The QR code is not ready to download yet.");
  }

  const qrSize = getSvgDimension(qrSvg);
  if (!qrSize) {
    throw new Error("The QR code has no printable dimensions.");
  }

  const svgDocument = buildCenteredA4QrSvg({
    qrInnerHtml: qrSvg.innerHTML,
    qrViewBoxSize: qrSize,
    heading,
  });

  const safeFileName =
    fileName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "buzaid-qr";

  const objectUrl = URL.createObjectURL(
    new Blob([svgDocument], { type: "image/svg+xml;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = `${safeFileName}.svg`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000);
}

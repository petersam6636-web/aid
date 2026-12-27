"use client";

export function downloadCenteredA4QrSheet({
  container,
  fileName,
}: {
  container: HTMLElement | null;
  fileName: string;
}): void {
  const qrSvg = container?.querySelector("svg");
  if (!qrSvg) {
    throw new Error("The QR code is not ready to download yet.");
  }

  const qrSize = qrSvg.viewBox.baseVal.width;
  if (!qrSize) {
    throw new Error("The QR code has no printable dimensions.");
  }

  const printedQrSize = 172;
  const offsetX = (210 - printedQrSize) / 2;
  const offsetY = (297 - printedQrSize) / 2;
  const svgDocument = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="297mm" viewBox="0 0 210 297">',
    '<rect width="210" height="297" fill="#ffffff"/>',
    `<g transform="translate(${offsetX} ${offsetY}) scale(${printedQrSize / qrSize})">${qrSvg.innerHTML}</g>`,
    "</svg>",
  ].join("");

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

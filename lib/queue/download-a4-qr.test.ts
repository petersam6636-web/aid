import test from "node:test";
import assert from "node:assert/strict";
import { buildCenteredA4QrSvg } from "./download-a4-qr";

test("buildCenteredA4QrSvg renders Scan to serve centered vertically and horizontally on A4", () => {
  const svg = buildCenteredA4QrSvg({
    qrInnerHtml: '<path d="M0 0h10v10H0z"/>',
    qrViewBoxSize: 35,
    heading: "Scan to serve",
  });

  assert.match(svg, /width="210mm" height="297mm" viewBox="0 0 210 297"/);
  assert.match(svg, />Scan to serve<\/text>/);
  assert.match(svg, /x="105"[^>]*text-anchor="middle"/);
  // Horizontal offset for 180mm QR on 210mm sheet is 15mm
  assert.match(svg, /translate\(15 /);

  const yMatch = svg.match(/translate\(15 ([0-9.]+)\) scale/);
  assert.ok(yMatch);
  const qrTop = Number(yMatch[1]);
  const bottomMargin = 297 - (qrTop + 180);
  // Heading top margin = qrTop - (14 + 12) = qrTop - 26; should equal bottomMargin
  const topMargin = qrTop - 26;
  assert.ok(Math.abs(topMargin - bottomMargin) < 0.05);
});

test("buildCenteredA4QrSvg renders Scan to join our business centered and escapes XML", () => {
  const svg = buildCenteredA4QrSvg({
    qrInnerHtml: '<path d="M0 0h10v10H0z"/>',
    qrViewBoxSize: 35,
    heading: "Scan to join our business",
  });

  assert.match(svg, />Scan to join our business<\/text>/);
  assert.match(svg, /font-size="11\.5"/);
  assert.match(svg, /translate\(15 /);

  const escaped = buildCenteredA4QrSvg({
    qrInnerHtml: '<path d="M0 0h10v10H0z"/>',
    qrViewBoxSize: 35,
    heading: "A & B <Serve>",
  });
  assert.match(escaped, />A &amp; B &lt;Serve&gt;<\/text>/);
});

import assert from "node:assert/strict";
import test from "node:test";

import {
  MAX_CROP_ZOOM,
  MIN_CROP_ZOOM,
  clampCropOffset,
  clampCropZoom,
  getCoverScale,
  getCropSourceRect,
  getPointDistance,
} from "./image-crop";

test("clampCropZoom keeps zoom inside allowed bounds", () => {
  assert.equal(clampCropZoom(0.4), MIN_CROP_ZOOM);
  assert.equal(clampCropZoom(5), MAX_CROP_ZOOM);
  assert.equal(clampCropZoom(1.75), 1.75);
  assert.equal(clampCropZoom(Number.NaN), MIN_CROP_ZOOM);
});

test("getCoverScale always covers square viewport for landscape and portrait photos", () => {
  assert.equal(getCoverScale(1600, 800, 280), 280 / 800);
  assert.equal(getCoverScale(800, 1600, 280), 280 / 800);
  assert.equal(getCoverScale(500, 500, 250), 0.5);
});

test("clampCropOffset prevents blank edges inside the crop circle", () => {
  // Square image at 1x cannot pan away from center.
  const squareAt1x = clampCropOffset({ x: 80, y: -60 }, 500, 500, 250, 1);
  assert.deepEqual(squareAt1x, { x: 0, y: 0 });

  // Landscape 1000x500 in 250px viewport renders 500x250 at 1x -> max x offset is 125px, y is 0px.
  const landscapeAt1x = clampCropOffset({ x: 999, y: 50 }, 1000, 500, 250, 1);
  assert.deepEqual(landscapeAt1x, { x: 125, y: 0 });

  // At 2x zoom, square 500x500 renders 500x500 in 250px viewport -> max offset is +/-125px.
  const squareAt2x = clampCropOffset({ x: -200, y: 90 }, 500, 500, 250, 2);
  assert.deepEqual(squareAt2x, { x: -125, y: 90 });
});

test("getCropSourceRect maps center, zoom, and pan cleanly to source coordinates", () => {
  const centered = getCropSourceRect(1000, 500, 250, 1, { x: 0, y: 0 });
  assert.equal(centered.sx, 250);
  assert.equal(centered.sy, 0);
  assert.equal(centered.sw, 500);
  assert.equal(centered.sh, 500);

  // Moving image right (positive x) shows the left portion of the photo.
  const pannedRight = getCropSourceRect(1000, 500, 250, 1, { x: 125, y: 0 });
  assert.equal(pannedRight.sx, 0);
  assert.equal(pannedRight.sy, 0);
  assert.equal(pannedRight.sw, 500);
  assert.equal(pannedRight.sh, 500);

  // Zooming 2x halves the cropped source dimensions.
  const zoomed = getCropSourceRect(1000, 1000, 250, 2, { x: 0, y: 0 });
  assert.equal(zoomed.sx, 250);
  assert.equal(zoomed.sy, 250);
  assert.equal(zoomed.sw, 500);
  assert.equal(zoomed.sh, 500);
});

test("getPointDistance computes Euclidean distance for pinch gestures", () => {
  assert.equal(getPointDistance({ x: 0, y: 0 }, { x: 3, y: 4 }), 5);
});

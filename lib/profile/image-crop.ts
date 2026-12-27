export const MIN_CROP_ZOOM = 1;
export const MAX_CROP_ZOOM = 3;

export type CropOffset = {
  x: number;
  y: number;
};

export type CropSourceRect = {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
};

export function clampCropZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return MIN_CROP_ZOOM;
  return Math.min(MAX_CROP_ZOOM, Math.max(MIN_CROP_ZOOM, zoom));
}

export function getCoverScale(
  naturalWidth: number,
  naturalHeight: number,
  viewportSize: number,
): number {
  if (naturalWidth <= 0 || naturalHeight <= 0 || viewportSize <= 0) {
    return 1;
  }
  return Math.max(viewportSize / naturalWidth, viewportSize / naturalHeight);
}

export function clampCropOffset(
  offset: CropOffset,
  naturalWidth: number,
  naturalHeight: number,
  viewportSize: number,
  zoom: number,
): CropOffset {
  const safeZoom = clampCropZoom(zoom);
  const coverScale = getCoverScale(naturalWidth, naturalHeight, viewportSize);
  const renderedWidth = naturalWidth * coverScale * safeZoom;
  const renderedHeight = naturalHeight * coverScale * safeZoom;

  const maxOffsetX = Math.max(0, (renderedWidth - viewportSize) / 2);
  const maxOffsetY = Math.max(0, (renderedHeight - viewportSize) / 2);

  const clampedX = Math.min(
    maxOffsetX,
    Math.max(-maxOffsetX, Number.isFinite(offset.x) ? offset.x : 0),
  );
  const clampedY = Math.min(
    maxOffsetY,
    Math.max(-maxOffsetY, Number.isFinite(offset.y) ? offset.y : 0),
  );

  return {
    x: clampedX === 0 ? 0 : clampedX,
    y: clampedY === 0 ? 0 : clampedY,
  };
}

export function getCropSourceRect(
  naturalWidth: number,
  naturalHeight: number,
  viewportSize: number,
  zoom: number,
  offset: CropOffset,
): CropSourceRect {
  const safeZoom = clampCropZoom(zoom);
  const coverScale = getCoverScale(naturalWidth, naturalHeight, viewportSize);
  const effectiveScale = coverScale * safeZoom;
  const clamped = clampCropOffset(
    offset,
    naturalWidth,
    naturalHeight,
    viewportSize,
    safeZoom,
  );

  const cropSize = viewportSize / effectiveScale;
  const centerX = naturalWidth / 2 - clamped.x / effectiveScale;
  const centerY = naturalHeight / 2 - clamped.y / effectiveScale;

  const sx = Math.max(0, Math.min(naturalWidth - cropSize, centerX - cropSize / 2));
  const sy = Math.max(0, Math.min(naturalHeight - cropSize, centerY - cropSize / 2));

  return {
    sx,
    sy,
    sw: cropSize,
    sh: cropSize,
  };
}

export function getPointDistance(
  first: { x: number; y: number },
  second: { x: number; y: number },
): number {
  return Math.hypot(second.x - first.x, second.y - first.y);
}

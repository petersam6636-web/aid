"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import {
  Check,
  LoaderCircle,
  Minus,
  Move,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import { getFriendlyErrorMessage } from "@/lib/errors";

import {
  MAX_CROP_ZOOM,
  MIN_CROP_ZOOM,
  clampCropOffset,
  clampCropZoom,
  getCoverScale,
  getCropSourceRect,
  getPointDistance,
  type CropOffset,
} from "@/lib/profile/image-crop";

type ProfilePhotoCropModalProps = {
  file: File;
  onCancel: () => void;
  onConfirm: (croppedFile: File) => void;
};

const VIEWPORT_SIZE = 280;
const OUTPUT_SIZE = 512;

export default function ProfilePhotoCropModal({
  file,
  onCancel,
  onConfirm,
}: ProfilePhotoCropModalProps) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [zoom, setZoom] = useState(MIN_CROP_ZOOM);
  const [offset, setOffset] = useState<CropOffset>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const imageRef = useRef<HTMLImageElement | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragStartRef = useRef<{
    pointerX: number;
    pointerY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const pinchStartRef = useRef<{
    distance: number;
    originZoom: number;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const objectUrl = URL.createObjectURL(file);
    queueMicrotask(() => {
      if (active) setImageUrl(objectUrl);
    });
    return () => {
      active = false;
      URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !processing) {
        event.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onCancel, processing]);

  const applyZoom = useCallback(
    (nextZoom: number) => {
      const clampedZoom = clampCropZoom(nextZoom);
      setZoom(clampedZoom);
      if (naturalSize) {
        setOffset((current) =>
          clampCropOffset(
            current,
            naturalSize.width,
            naturalSize.height,
            VIEWPORT_SIZE,
            clampedZoom,
          ),
        );
      }
    },
    [naturalSize],
  );

  const handleImageLoad = () => {
    const img = imageRef.current;
    if (!img || !img.naturalWidth || !img.naturalHeight) return;
    setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight });
    setZoom(MIN_CROP_ZOOM);
    setOffset({ x: 0, y: 0 });
    setError(null);
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!naturalSize || processing) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });

    if (pointersRef.current.size === 1) {
      dragStartRef.current = {
        pointerX: event.clientX,
        pointerY: event.clientY,
        originX: offset.x,
        originY: offset.y,
      };
      pinchStartRef.current = null;
      setIsDragging(true);
    } else if (pointersRef.current.size === 2) {
      const [first, second] = [...pointersRef.current.values()];
      pinchStartRef.current = {
        distance: Math.max(1, getPointDistance(first, second)),
        originZoom: zoom,
      };
      dragStartRef.current = null;
      setIsDragging(false);
    }
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!naturalSize || !pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const [first, second] = [...pointersRef.current.values()];
      const nextDistance = getPointDistance(first, second);
      const scaleRatio = nextDistance / pinchStartRef.current.distance;
      applyZoom(pinchStartRef.current.originZoom * scaleRatio);
      return;
    }

    if (pointersRef.current.size === 1 && dragStartRef.current) {
      const deltaX = event.clientX - dragStartRef.current.pointerX;
      const deltaY = event.clientY - dragStartRef.current.pointerY;
      setOffset(
        clampCropOffset(
          {
            x: dragStartRef.current.originX + deltaX,
            y: dragStartRef.current.originY + deltaY,
          },
          naturalSize.width,
          naturalSize.height,
          VIEWPORT_SIZE,
          zoom,
        ),
      );
    }
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(event.pointerId);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    if (pointersRef.current.size === 0) {
      dragStartRef.current = null;
      pinchStartRef.current = null;
      setIsDragging(false);
    } else if (pointersRef.current.size === 1) {
      const [remaining] = [...pointersRef.current.values()];
      pinchStartRef.current = null;
      dragStartRef.current = {
        pointerX: remaining.x,
        pointerY: remaining.y,
        originX: offset.x,
        originY: offset.y,
      };
      setIsDragging(true);
    }
  };

  const handleWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    if (!naturalSize || processing) return;
    event.preventDefault();
    const step = event.deltaY < 0 ? 0.12 : -0.12;
    applyZoom(zoom + step);
  };

  const handleReset = () => {
    setZoom(MIN_CROP_ZOOM);
    setOffset({ x: 0, y: 0 });
  };

  const handleConfirm = async () => {
    const img = imageRef.current;
    if (!img || !naturalSize || processing) return;

    setProcessing(true);
    setError(null);

    try {
      const rect = getCropSourceRect(
        naturalSize.width,
        naturalSize.height,
        VIEWPORT_SIZE,
        zoom,
        offset,
      );

      const canvas = document.createElement("canvas");
      canvas.width = OUTPUT_SIZE;
      canvas.height = OUTPUT_SIZE;
      const context = canvas.getContext("2d");
      if (!context) {
        throw new Error("Could not prepare the photo editor on this device.");
      }

      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.drawImage(
        img,
        rect.sx,
        rect.sy,
        rect.sw,
        rect.sh,
        0,
        0,
        OUTPUT_SIZE,
        OUTPUT_SIZE,
      );

      const mimeType = file.type === "image/png" ? "image/png" : "image/jpeg";
      const extension = mimeType === "image/png" ? "png" : "jpg";
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, mimeType, mimeType === "image/jpeg" ? 0.92 : undefined),
      );
      if (!blob) {
        throw new Error("Could not crop the selected image. Please try another photo.");
      }

      const baseName =
        file.name.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9-_]+/g, "-") ||
        "profile-photo";
      const croppedFile = new File([blob], `${baseName}.${extension}`, {
        type: mimeType,
        lastModified: Date.now(),
      });

      onConfirm(croppedFile);
    } catch (cropError) {
      setError(
        getFriendlyErrorMessage(
          cropError,
          "Could not process the selected photo. Please try a different image.",
          "ProfilePhotoCropModal",
        ),
      );
      setProcessing(false);
    }
  };

  const coverScale = naturalSize
    ? getCoverScale(naturalSize.width, naturalSize.height, VIEWPORT_SIZE)
    : 1;
  const renderedWidth = naturalSize ? naturalSize.width * coverScale : VIEWPORT_SIZE;
  const renderedHeight = naturalSize ? naturalSize.height * coverScale : VIEWPORT_SIZE;

  return (
    <div
      className="fixed inset-0 z-[350] flex items-center justify-center bg-[#070D18]/85 p-4 backdrop-blur-md"
      onClick={(event) => {
        event.stopPropagation();
        if (!processing) onCancel();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="crop-profile-photo-title"
        className="w-full max-w-sm overflow-hidden rounded-3xl border border-white/10 bg-[#111C2E] text-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Header */}
        <header className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="min-w-0">
            <h2
              id="crop-profile-photo-title"
              className="text-base font-bold text-white"
            >
              Adjust photo
            </h2>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-400">
              <Move size={12} aria-hidden="true" />
              Drag to reposition · Pinch or slide to zoom
            </p>
          </div>
          <button
            type="button"
            disabled={processing}
            onClick={onCancel}
            aria-label="Cancel photo crop"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        {/* Interactive Circular Crop Viewport */}
        <div className="flex flex-col items-center px-5 py-6">
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={handleWheel}
            style={{ width: VIEWPORT_SIZE, height: VIEWPORT_SIZE }}
            className={`relative touch-none select-none overflow-hidden rounded-2xl bg-[#0B1220] ring-1 ring-white/10 ${
              isDragging ? "cursor-grabbing" : "cursor-grab"
            }`}
          >
            {imageUrl ? (
              // Use native img so canvas drawImage and pixel measurements work reliably with blob URLs.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                ref={imageRef}
                src={imageUrl}
                alt="Crop preview"
                onLoad={handleImageLoad}
                draggable={false}
                style={{
                  width: renderedWidth,
                  height: renderedHeight,
                  transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
                  transformOrigin: "center center",
                }}
                className="pointer-events-none absolute left-1/2 top-1/2 max-w-none select-none"
              />
            ) : null}

            {/* WhatsApp-style darkened circular cutout overlay */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full border-2 border-white/90 shadow-[0_0_0_9999px_rgba(7,13,24,0.7)]"
            />

            {/* Subtle alignment guides while dragging */}
            {isDragging ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 rounded-full overflow-hidden opacity-45"
              >
                <span className="border-b border-r border-white/60" />
                <span className="border-b border-r border-white/60" />
                <span className="border-b border-white/60" />
                <span className="border-b border-r border-white/60" />
                <span className="border-b border-r border-white/60" />
                <span className="border-b border-white/60" />
                <span className="border-r border-white/60" />
                <span className="border-r border-white/60" />
                <span />
              </div>
            ) : null}

            {!naturalSize ? (
              <div className="absolute inset-0 flex items-center justify-center bg-[#0B1220]">
                <LoaderCircle
                  size={24}
                  className="animate-spin text-blue-400"
                  aria-hidden="true"
                />
              </div>
            ) : null}
          </div>

          {/* Zoom Controls */}
          <div className="mt-5 flex w-full max-w-[280px] items-center gap-3">
            <button
              type="button"
              disabled={!naturalSize || zoom <= MIN_CROP_ZOOM || processing}
              onClick={() => applyZoom(zoom - 0.15)}
              aria-label="Zoom out"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-200 transition hover:bg-white/10 disabled:opacity-40"
            >
              <Minus size={15} aria-hidden="true" />
            </button>

            <input
              type="range"
              min={MIN_CROP_ZOOM}
              max={MAX_CROP_ZOOM}
              step={0.01}
              value={zoom}
              disabled={!naturalSize || processing}
              onChange={(event) => applyZoom(Number(event.target.value))}
              aria-label="Zoom level"
              className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/15 accent-blue-500 disabled:opacity-40"
            />

            <button
              type="button"
              disabled={!naturalSize || zoom >= MAX_CROP_ZOOM || processing}
              onClick={() => applyZoom(zoom + 0.15)}
              aria-label="Zoom in"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-200 transition hover:bg-white/10 disabled:opacity-40"
            >
              <Plus size={15} aria-hidden="true" />
            </button>
          </div>

          <div className="mt-3 flex w-full max-w-[280px] items-center justify-between text-xs text-slate-400">
            <span>{Math.round(zoom * 100)}% zoom</span>
            <button
              type="button"
              disabled={!naturalSize || processing || (zoom === MIN_CROP_ZOOM && offset.x === 0 && offset.y === 0)}
              onClick={handleReset}
              className="inline-flex items-center gap-1 font-medium text-blue-400 transition hover:text-blue-300 disabled:opacity-40"
            >
              <RotateCcw size={12} aria-hidden="true" />
              Reset
            </button>
          </div>

          {error ? (
            <p
              role="alert"
              className="mt-3 w-full rounded-xl border border-red-500/30 bg-red-500/15 px-3 py-2 text-center text-xs text-red-200"
            >
              {error}
            </p>
          ) : null}
        </div>

        {/* Footer Actions */}
        <footer className="grid grid-cols-2 gap-3 border-t border-white/10 bg-[#0B1220]/70 px-5 py-4">
          <button
            type="button"
            disabled={processing}
            onClick={onCancel}
            className="min-h-11 rounded-xl border border-white/15 bg-transparent px-4 text-sm font-semibold text-slate-200 transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!naturalSize || processing}
            onClick={() => void handleConfirm()}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm shadow-blue-600/30 transition hover:bg-blue-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:opacity-50"
          >
            {processing ? (
              <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
            ) : (
              <Check size={16} aria-hidden="true" />
            )}
            {processing ? "Applying…" : "Use photo"}
          </button>
        </footer>
      </section>
    </div>
  );
}

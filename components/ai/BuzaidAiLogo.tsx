"use client";

import Image from "next/image";

/**
 * Custom blue-scheme BuzAid AI brand emblem (Deep Navy + Electric Blue + Cyan).
 */
export default function BuzaidAiLogo({
  size = 32,
  className = "",
  priority = false,
  alt = "BuzAid ai logo",
}: {
  size?: number;
  className?: string;
  priority?: boolean;
  alt?: string;
}) {
  return (
    <Image
      src="/buzaid-ai-logo.jpg"
      alt={alt}
      width={size}
      height={size}
      priority={priority}
      unoptimized
      className={`shrink-0 object-cover select-none ${className}`}
    />
  );
}

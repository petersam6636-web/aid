"use client";

import Image from "next/image";

/**
 * Custom Electric Blue BuzAid AI brand emblem matching BuzAid's blue identity.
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
      src="/buzaid-ai-logo.jpg?v=2"
      alt={alt}
      width={size}
      height={size}
      priority={priority}
      unoptimized
      className={`shrink-0 object-cover select-none ${className}`}
    />
  );
}

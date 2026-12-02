const WIDTHS = [256, 384, 640, 768, 1024, 1280, 1600];

function optimizedUrl(src: string, width: number) {
  return `/_next/image?url=${encodeURIComponent(src)}&w=${width}&q=75`;
}

interface ResponsiveImageProps {
  src: string;
  alt: string;
  width: number;
  height: number;
  sizes: string;
  className?: string;
  priority?: boolean;
}

/**
 * Lightweight responsive image that still uses Next's image optimizer. The
 * native element keeps the image runtime out of the initial client bundle
 * while preserving srcset, lazy loading and priority hints.
 */
export function ResponsiveImage({
  src,
  alt,
  width,
  height,
  sizes,
  className,
  priority = false,
}: ResponsiveImageProps) {
  const srcSet = WIDTHS.map((size) => `${optimizedUrl(src, size)} ${size}w`).join(", ");

  return (
    // eslint-disable-next-line @next/next/no-img-element -- native img keeps the image runtime out of the initial bundle
    <img
      src={optimizedUrl(src, 1600)}
      srcSet={srcSet}
      sizes={sizes}
      alt={alt}
      width={width}
      height={height}
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : undefined}
      decoding="async"
      className={className}
    />
  );
}

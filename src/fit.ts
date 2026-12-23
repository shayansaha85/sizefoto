// Finds a JPEG encoding whose byte size lands in [minBytes, maxBytes].
// Searches quality first (best looking result), then changes pixel dimensions
// only when quality alone cannot reach the range. Returns the closest miss if
// the range is unreachable.

export type Encoder<B extends { size: number }> = (scale: number, quality: number) => Promise<B>;
export type Fit<B> = { blob: B; scale: number; quality: number };

const MIN_QUALITY = 0.05;
const MAX_SCALE = 3;
const MIN_SCALE = 0.05;

export async function fitToRange<B extends { size: number }>(
  encode: Encoder<B>,
  minBytes: number,
  maxBytes: number,
  onTry?: (bytes: number) => void,
): Promise<Fit<B>> {
  const miss = (n: number) => (n < minBytes ? minBytes - n : n > maxBytes ? n - maxBytes : 0);
  let best: Fit<B> | null = null;

  const attempt = async (scale: number, quality: number) => {
    const blob = await encode(scale, quality);
    onTry?.(blob.size);
    const fit = { blob, scale, quality };
    if (!best || miss(blob.size) < miss(best.blob.size)) best = fit;
    return blob.size;
  };

  let scale = 1;
  for (let step = 0; step < 16; step++) {
    const top = await attempt(scale, 1);
    if (miss(top) === 0) return best!;
    if (top < minBytes) {
      if (scale >= MAX_SCALE) break;
      scale = Math.min(MAX_SCALE, scale * 1.25);
      continue;
    }
    const bottom = await attempt(scale, MIN_QUALITY);
    if (miss(bottom) === 0) return best!;
    if (bottom > maxBytes) {
      if (scale <= MIN_SCALE) break;
      scale = Math.max(MIN_SCALE, scale * 0.75);
      continue;
    }
    // The range sits between lowest and highest quality at this scale.
    let lo = MIN_QUALITY;
    let hi = 1;
    for (let i = 0; i < 12; i++) {
      const q = (lo + hi) / 2;
      const size = await attempt(scale, q);
      if (miss(size) === 0) return best!;
      if (size > maxBytes) hi = q;
      else lo = q;
    }
    break;
  }
  return best!;
}

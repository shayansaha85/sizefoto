// Run: node --experimental-strip-types fit.check.ts
import assert from "node:assert/strict";
import { fitToRange } from "./src/fit.ts";

// Fake JPEG: size grows with pixel area and quality, like the real thing.
const fake = (baseKB: number) => async (scale: number, q: number) => ({
  size: Math.round(baseKB * 1024 * scale * scale * (0.1 + 0.9 * q)),
});

const inRange = (n: number, min: number, max: number) => n >= min * 1024 && n <= max * 1024;

for (const [base, min, max] of [
  [3000, 20, 50], // big photo, tight portal limit -> must shrink
  [200, 50, 100], // quality alone is enough
  [10, 50, 100], // too small -> must upscale
  [60, 0, 80], // already fits
  [20000, 10, 12], // huge photo, tiny window
]) {
  const r = await fitToRange(fake(base), min * 1024, max * 1024);
  assert.ok(inRange(r.blob.size, min, max), `${base}KB -> ${min}-${max}: got ${r.blob.size}`);
}

// Unreachable: even 3x at q=1 stays under min -> returns the closest (largest) try.
const r = await fitToRange(fake(1), 500 * 1024, 600 * 1024);
assert.equal(r.scale, 3);
assert.equal(r.quality, 1);
console.log("fit.ts ok");

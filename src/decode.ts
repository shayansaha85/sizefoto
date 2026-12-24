// Opens photos the browser can't (HEIC, TIFF, camera RAW, PSD, JPEG XL...) with ImageMagick
// compiled to WebAssembly. It runs on the device, and is downloaded only when first needed.
import type { MagickFormat } from "@imagemagick/magick-wasm";

// Extension -> ImageMagick reader. An allowlist, so a file is never handed to
// ImageMagick's script/text coders (MSL, MVG, TXT...) by content sniffing.
const FORMATS: Record<string, string> = {
  heic: "HEIC", heif: "HEIF", hif: "HEIF", avif: "AVIF", jxl: "JXL",
  tif: "TIFF", tiff: "TIFF", psd: "PSD", psb: "PSB", xcf: "XCF",
  jp2: "JP2", j2k: "J2K", jpc: "JPC", jpe: "JPE", jpg: "JPG", jpeg: "JPEG", jfif: "JPEG",
  png: "PNG", apng: "APNG", gif: "GIF", webp: "WEBP", bmp: "BMP", ico: "ICO", cur: "CUR",
  tga: "TGA", qoi: "QOI", dds: "DDS", exr: "EXR", hdr: "HDR", pcx: "PCX", sgi: "SGI",
  ppm: "PPM", pgm: "PGM", pbm: "PBM", pnm: "PNM", pam: "PAM", pfm: "PFM", xbm: "XBM", xpm: "XPM",
  dcm: "DCM", fits: "FITS", fts: "FTS", wbmp: "WBMP", mng: "MNG", jng: "JNG", mpo: "MPO",
  // camera RAW
  dng: "DNG", cr2: "CR2", cr3: "CR3", crw: "CRW", nef: "NEF", nrw: "NRW", arw: "ARW", srf: "SRF",
  sr2: "SR2", raf: "RAF", orf: "ORF", rw2: "RW2", rwl: "RWL", pef: "PEF", srw: "SRW", x3f: "X3F",
  "3fr": "3FR", erf: "ERF", kdc: "KDC", dcr: "DCR", mrw: "MRW", mos: "MOS", iiq: "IIQ", mef: "MEF", fff: "FFF",
};

const ext = (name: string) => (name.includes(".") ? name.split(".").pop()!.toLowerCase() : "");
export const canConvert = (file: File) => ext(file.name) in FORMATS;
// For the file picker, so Windows/Android show .heic, .dng etc. next to normal images.
export const ACCEPT = ["image/*", ...Object.keys(FORMATS).map((e) => `.${e}`)].join(",");

let magick: Promise<typeof import("@imagemagick/magick-wasm")> | null = null;
function load() {
  magick ??= (async () => {
    const [m, wasm] = await Promise.all([
      import("@imagemagick/magick-wasm"),
      import("@imagemagick/magick-wasm/magick.wasm?url"),
    ]);
    await m.initializeImageMagick(new URL(wasm.default, location.href));
    return m;
  })().catch((e) => {
    magick = null; // let a later file retry, e.g. after a dropped connection
    throw e;
  });
  return magick;
}

/** Decodes `file` and returns it as a PNG the browser can draw, at most `maxPixels` large. */
export async function toPng(file: File, maxPixels: number): Promise<Blob> {
  const m = await load();
  const data = new Uint8Array(await file.arrayBuffer());
  return m.ImageMagick.read(data, FORMATS[ext(file.name)] as MagickFormat, (img) => {
    img.autoOrient();
    const scale = Math.sqrt(maxPixels / (img.width * img.height));
    if (scale < 1) img.resize(Math.round(img.width * scale), Math.round(img.height * scale));
    return img.write(m.MagickFormat.Png, (png) => new Blob([png], { type: "image/png" }));
  });
}

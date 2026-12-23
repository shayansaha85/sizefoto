# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary: people filling in online application, exam, government or job portals that accept a photo or signature only within a strict file-size range in KB (for example 20–50 KB). They arrive with a single image, often on a phone, often under deadline pressure, and want a file the portal will accept on the first try.

Secondary: anyone who needs an image under a size cap, such as an email attachment, an upload limit or a CMS.

## Product Purpose

SizeFoto takes one image and a minimum and maximum size in KB, then produces a downloadable image inside that range. Success means the user gets an accepted file in one pass, with no trial and error in other tools. The project is meant to be a real, used utility and also a showcase of craft.

## Positioning

The user sets the target as a KB range, not as a quality slider or pixel dimensions, and the tool does the search for them. Processing happens entirely in the browser, so the image never leaves the device. It is free and needs no signup.

## Operating Context

- Used alongside a portal's upload page that states the KB limits. The user copies those numbers in, processes the image, downloads it and uploads it to the portal.
- Mobile browsers matter as much as desktop.
- Live at https://sizefoto.vercel.app/ (Vercel).

## Capabilities and Constraints

- Stack in place: React 18, Vite, TypeScript, Tailwind CSS, lucide-react icons. Single screen (`src/App.tsx`).
- Algorithm: HTML5 canvas re-encode. A binary search on JPEG quality, then iterative downscaling if quality alone cannot get under the max. It upscales (up to 3x) to try to reach the min. If the range cannot be met, it reports the best result it reached.
- Output is currently always JPEG. Whether to support other formats is undecided.
- Batch workspace: many photos, a default limit plus per-photo overrides, single download or ZIP (`src/zip.ts`, store-only; self-check `zip.check.ts`).
- Search logic lives in `src/fit.ts` (fit checked on exact bytes); self-check: `node --experimental-strip-types fit.check.ts`.

## Brand Commitments

- Name: SizeFoto. Logo (Dec 2026): black outline rounded square with two inward arrows, wordmark in Outfit Medium (prodwok's wordmark font), outlined to paths. Sources in `brand/` (mark, wordmark, lockup; `-white` for dark). Favicon: `favicon.svg` (switches to white in dark browsers), `favicon.ico`/`favicon.png` fallbacks, `docs/sizefoto-logo.png`. The old `src/images/sizephotologo.png` is retired.
- Light and dark themes: colours are CSS variables in `src/index.css`; saved choice in localStorage `sizefoto-theme`, else the system setting.
- Privacy promise ("your images never leave your device") is a headline commitment and must stay true.
- Free, no accounts, no paywall, no ads.
- Endorsed by prodwok, using the classic brand (black mark + wordmark, indigo `hsl(232 76% 52%)`, system font), not the Christmas variant. It shows as a "by prodwok" badge in the header and a footer linking to www.prodwok.com. SizeFoto stays the product name.

## Evidence on Hand

- App screenshot: `docs/snapshot.png`. Footer image asset: `src/images/footerimage.png`.
- No testimonials, usage numbers or press exist. Do not invent any.

## Product Principles

1. The portal's numbers are the interface: entering a KB range and getting a file that fits it is the whole job.
2. Earn trust through privacy that is visible and true. Never add anything that uploads the image.
3. First try, no detours: clear limits, a clear result, and honest feedback when the range cannot be reached.
4. It has to work just as well on a phone under deadline pressure as on a desktop.

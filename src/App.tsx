import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  Download,
  Eye,
  FolderDown,
  ImagePlus,
  Loader2,
  Lock,
  Moon,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  X,
} from "lucide-react";
import sizefotoLogo from "../brand/sizefoto-lockup.svg";
import sizefotoLogoWhite from "../brand/sizefoto-lockup-white.svg";import prodwokMark from "./images/prodwok-mark.png";
import prodwokWordmark from "./images/prodwok-wordmark.png";
import { ACCEPT, canConvert, toPng } from "./decode";
import { fitToRange } from "./fit";
import { zip } from "./zip";

/* ---------- model ---------- */

const KB = 1024;
const MAX_PIXELS = 16_000_000; // Safari's canvas ceiling

type Limit = { min: number; max: number };
type Result = Limit & { blob: Blob; url: string; bytes: number; width: number; height: number };
type Status = "loading" | "queued" | "working" | "done" | "error";
type Item = {
  id: number;
  file: File;
  url: string;
  img: HTMLImageElement | null;
  limit: Limit | null; // null = follows the default limit
  status: Status;
  live: number | null;
  result: Result | null;
  error: string | null;
};
type Toast = { id: number; text: string; undo?: () => void };

const PRESETS: (Limit & { label: string })[] = [
  { label: "Photo 20–50", min: 20, max: 50 },
  { label: "Signature 10–20", min: 10, max: 20 },
  { label: "≤ 100 KB", min: 0, max: 100 },
  { label: "≤ 200 KB", min: 0, max: 200 },
  { label: "≤ 1 MB", min: 0, max: 1024 },
];

// shortcut: one decimal, rounded up, so a 50.04 KB file never reads as "50 KB"
const kb = (bytes: number) => Math.ceil(bytes / (KB / 10)) / 10;
const human = (bytes: number) => (bytes >= KB * KB ? `${(bytes / KB / KB).toFixed(1)} MB` : `${kb(bytes)} KB`);
const rangeText = (l: Limit) => (l.min > 0 ? `${l.min}–${l.max} KB` : `Under ${l.max} KB`);
const sameLimit = (a: Limit | null, b: Limit | null) => !!a && !!b && a.min === b.min && a.max === b.max;
const fits = (r: Result) => r.bytes >= r.min * KB && r.bytes <= r.max * KB;
const outName = (item: Item) =>
  `${item.file.name.replace(/\.[^.]+$/, "") || "photo"}-${Math.floor(kb(item.result!.bytes))}kb.jpg`;

function parseLimit(minText: string, maxText: string): { limit: Limit | null; error: string | null } {
  const min = minText.trim() === "" ? 0 : Number(minText);
  const max = maxText.trim() === "" ? null : Number(maxText);
  if (Number.isNaN(min) || min < 0) return { limit: null, error: "Minimum must be a positive number." };
  if (max === null) return { limit: null, error: "Enter a maximum size." };
  if (Number.isNaN(max) || max <= 0) return { limit: null, error: "Maximum must be a positive number." };
  if (min >= max) return { limit: null, error: "Minimum must be smaller than maximum." };
  return { limit: { min, max }, error: null };
}

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("decode"));
    img.src = url;
  });
}

async function resize(img: HTMLImageElement, limit: Limit, onTry: (bytes: number) => void) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  const cap = Math.sqrt(MAX_PIXELS / (img.naturalWidth * img.naturalHeight));
  const encode = (scale: number, quality: number) => {
    const s = Math.min(scale, cap);
    canvas.width = Math.max(1, Math.round(img.naturalWidth * s));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * s));
    ctx.fillStyle = "#fff"; // transparent PNGs would turn black in JPEG
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const { width, height } = canvas;
    return new Promise<{ size: number; blob: Blob; width: number; height: number }>((ok, fail) =>
      canvas.toBlob((b) => (b ? ok({ size: b.size, blob: b, width, height }) : fail(new Error("encode"))), "image/jpeg", quality),
    );
  };
  const { blob } = await fitToRange(encode, limit.min * KB, limit.max * KB, onTry);
  return blob;
}

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- app ---------- */

let nextId = 1;

export default function App() {
  const [items, setItems] = useState<Item[]>([]);
  const [minText, setMinText] = useState("20");
  const [maxText, setMaxText] = useState("50");
  const [committed, setCommitted] = useState<Limit | null>({ min: 20, max: 50 });
  const [dragging, setDragging] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [zipping, setZipping] = useState(false);
  const [tick, setTick] = useState(0);
  const busy = useRef(false);
  const dragDepth = useRef(0);
  const pickerRef = useRef<HTMLInputElement>(null);

  const { limit: typedDefault, error: defaultError } = parseLimit(minText, maxText);
  // Re-run the queue only once typing pauses.
  useEffect(() => {
    const t = setTimeout(() => setCommitted(typedDefault), 350);
    return () => clearTimeout(t);
  }, [typedDefault?.min, typedDefault?.max]); // eslint-disable-line react-hooks/exhaustive-deps

  const say = useCallback((text: string, undo?: () => void) => setToast({ id: Date.now(), text, undo }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.undo ? 5000 : 2600);
    return () => clearTimeout(t);
  }, [toast]);

  const patch = (id: number, p: Partial<Item> | ((i: Item) => Partial<Item>)) =>
    setItems((list) => list.map((i) => (i.id === id ? { ...i, ...(typeof p === "function" ? p(i) : p) } : i)));

  const addFiles = useCallback(
    (files: FileList | File[] | null | undefined) => {
      const all = Array.from(files ?? []);
      const images = all.filter((f) => f.type.startsWith("image/") || canConvert(f));
      const skipped = all.length - images.length;
      if (images.length === 0) {
        if (skipped) say(skipped === 1 ? "That file isn't an image." : `Those ${skipped} files aren't images.`);
        return;
      }
      const fresh: Item[] = images.map((file) => ({
        id: nextId++, file, url: URL.createObjectURL(file), img: null, limit: null,
        status: "loading", live: null, result: null, error: null,
      }));
      setItems((list) => [...list, ...fresh]);
      say(`Added ${images.length} photo${images.length > 1 ? "s" : ""}${skipped ? ` · skipped ${skipped} non-image` : ""}`);
      for (const item of fresh) {
        loadImage(item.url)
          .then((img) => ({ img, url: item.url }))
          .catch(async () => {
            // The browser can't decode it (HEIC, TIFF, RAW...): convert on-device, then preview that.
            if (!canConvert(item.file)) throw new Error("decode");
            const url = URL.createObjectURL(await toPng(item.file, MAX_PIXELS));
            URL.revokeObjectURL(item.url);
            return { img: await loadImage(url), url };
          })
          .then(
            ({ img, url }) => patch(item.id, { img, url, status: "queued" }),
            () => patch(item.id, { status: "error", error: "Can't open this file. Try saving it as JPG or PNG." }),
          );
      }
    },
    [say],
  );

  // Page-wide drop target + paste.
  useEffect(() => {
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => { if (hasFiles(e)) { dragDepth.current++; setDragging(true); } };
    const leave = () => { dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDragging(false); };
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => { e.preventDefault(); dragDepth.current = 0; setDragging(false); addFiles(e.dataTransfer?.files); };
    const paste = (e: ClipboardEvent) => addFiles(e.clipboardData?.files);
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    window.addEventListener("paste", paste);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
      window.removeEventListener("paste", paste);
    };
  }, [addFiles]);

  // Queue: resize one photo at a time, redo any whose limit changed.
  const effective = (i: Item) => i.limit ?? committed;
  useEffect(() => {
    if (busy.current) return;
    const next = items.find((i) => {
      const lim = effective(i);
      return i.img && lim && (i.status === "queued" || (i.status === "done" && !sameLimit(i.result, lim)));
    });
    if (!next) return;
    const lim = effective(next)!;
    busy.current = true;
    patch(next.id, { status: "working", live: next.file.size });
    resize(next.img!, lim, (bytes) => patch(next.id, { live: bytes }))
      .then((b) =>
        patch(next.id, (i) => {
          if (i.result) URL.revokeObjectURL(i.result.url);
          const result = { ...lim, blob: b.blob, url: URL.createObjectURL(b.blob), bytes: b.size, width: b.width, height: b.height };
          return { status: "done", live: null, result };
        }),
      )
      .catch(() => patch(next.id, { status: "error", live: null, error: "Something went wrong while resizing this photo." }))
      .finally(() => { busy.current = false; setTick((t) => t + 1); });
  }, [items, committed, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const remove = (id: number) => {
    const index = items.findIndex((i) => i.id === id);
    const item = items[index];
    if (!item) return;
    setItems((list) => list.filter((i) => i.id !== id));
    // shortcut: removed photos keep their object URLs so Undo works; freed on page close
    say(`Removed ${item.file.name}`, () =>
      setItems((list) => { const copy = [...list]; copy.splice(index, 0, item.status === "working" ? { ...item, status: "queued" } : item); return copy; }),
    );
  };

  const clearAll = () => {
    const snapshot = items;
    setItems([]);
    say(`Cleared ${snapshot.length} photos`, () => setItems(snapshot.map((i) => (i.status === "working" ? { ...i, status: "queued" } : i))));
  };

  const done = items.filter((i) => i.status === "done" && i.result);
  const pending = items.filter((i) => i.status === "loading" || i.status === "queued" || i.status === "working").length;
  const fitCount = done.filter((i) => fits(i.result!)).length;
  const saved = done.reduce((n, i) => n + Math.max(0, i.file.size - i.result!.bytes), 0);

  const downloadAll = async () => {
    if (!done.length) return;
    setZipping(true);
    try {
      const used = new Map<string, number>();
      const entries = await Promise.all(
        done.map(async (i) => {
          let name = outName(i);
          const n = (used.get(name) ?? 0) + 1;
          used.set(name, n);
          if (n > 1) name = name.replace(/\.jpg$/, ` (${n}).jpg`);
          return { name, data: new Uint8Array(await i.result!.blob.arrayBuffer()) };
        }),
      );
      saveBlob(new Blob([zip(entries)], { type: "application/zip" }), "sizefoto-photos.zip");
      say(`Downloaded ${entries.length} photo${entries.length > 1 ? "s" : ""} as a ZIP`);
    } finally {
      setZipping(false);
    }
  };

  const openPicker = () => pickerRef.current?.click();
  const empty = items.length === 0;

  return (
    <div className="relative min-h-screen flex flex-col">
      <input ref={pickerRef} type="file" accept={ACCEPT} multiple className="sr-only" tabIndex={-1}
        onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />

      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-line/70 bg-card/75 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-[1400px] items-center justify-between gap-4 px-4 sm:px-8">
          <span>
            <img src={sizefotoLogo} alt="SizeFoto" className="h-7 w-auto dark:hidden sm:h-8" />
            <img src={sizefotoLogoWhite} alt="SizeFoto" className="hidden h-7 w-auto dark:block sm:h-8" />
          </span>
          <div className="flex items-center gap-2 sm:gap-3">
            <span className="hidden items-center gap-1.5 rounded-full bg-ok-soft px-3 py-1.5 text-xs font-medium text-ok sm:inline-flex">
              <Lock className="h-3.5 w-3.5" aria-hidden /> 0 bytes uploaded
            </span>
            <ThemeToggle />
            <ProdwokBadge />
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="dot-grid pointer-events-none absolute inset-0" aria-hidden />
        <div className={`relative mx-auto max-w-[1400px] px-4 sm:px-8 transition-[padding] duration-500 ${empty ? "pt-10 pb-8 sm:pt-14 sm:pb-10" : "pt-6 pb-5"}`}>
          {/* One line at every width: size scales with the viewport, capped on desktop. */}
          <h1 className={`whitespace-nowrap font-semibold leading-tight tracking-[-0.04em] ${empty ? "text-[clamp(1.5rem,7.5vw,3.25rem)]" : "text-[clamp(1.25rem,6.5vw,2rem)]"}`}>
            Fits the form. <span className="text-brand">Every time.</span>
          </h1>
        </div>
      </section>

      {/* Workspace */}
      <main className="mx-auto grid w-full max-w-[1400px] flex-1 gap-6 px-4 pb-32 sm:px-8 lg:grid-cols-[400px_minmax(0,1fr)] lg:gap-8 lg:pb-16">
        {/* Control column */}
        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <LimitPanel
            minText={minText} maxText={maxText} setMinText={setMinText} setMaxText={setMaxText}
            error={defaultError} active={typedDefault}
          />

          <section className="hidden rounded-3xl border border-line bg-card p-6 shadow-card lg:block">
            <Summary total={items.length} done={done.length} fitCount={fitCount} pending={pending} saved={saved} />
            <DownloadAllButton count={done.length} pending={pending} zipping={zipping} onClick={downloadAll} />
          </section>
        </aside>

        {/* Queue column */}
        <section aria-label="Your photos" className="min-w-0">
          {empty ? (
            <EmptyDrop onPick={openPicker} dragging={dragging} />
          ) : (
            <>
              <div className="mb-4 flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold tracking-tight">
                  {items.length} photo{items.length > 1 ? "s" : ""}
                  <span className="ml-2 text-sm font-normal text-muted" aria-live="polite">
                    {pending ? `${pending} resizing…` : `${fitCount} fit`}
                  </span>
                </h2>
                <div className="flex items-center gap-1">
                  <button type="button" onClick={clearAll} className="rounded-lg px-3 py-2 text-sm text-muted transition hover:bg-card hover:text-ink active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
                    Clear all
                  </button>
                  <button type="button" onClick={openPicker} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-2 text-sm font-medium shadow-card transition hover:border-ink/20 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
                    <Plus className="h-4 w-4" aria-hidden /> Add photos
                  </button>
                </div>
              </div>

              <ul className="grid gap-4 xl:grid-cols-2">
                {items.map((item, n) => (
                  <PhotoCard
                    key={item.id}
                    item={item}
                    index={n}
                    limit={item.limit ?? typedDefault}
                    onLimit={(limit) => patch(item.id, { limit })}
                    onRemove={() => remove(item.id)}
                    onDownload={() => { saveBlob(item.result!.blob, outName(item)); say(`Downloaded ${outName(item)}`); }}
                  />
                ))}
                <li>
                  <button type="button" onClick={openPicker}
                    className="group flex h-full min-h-[120px] w-full flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-line text-muted transition hover:border-brand/40 hover:bg-card hover:text-brand active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
                    <Plus className="h-6 w-6 transition-transform duration-300 group-hover:rotate-90" aria-hidden />
                    <span className="text-sm font-medium">Add more</span>
                  </button>
                </li>
              </ul>
            </>
          )}
        </section>
      </main>

      {/* Mobile action bar */}
      {!empty && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card/90 px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 backdrop-blur-xl lg:hidden">
          <DownloadAllButton count={done.length} pending={pending} zipping={zipping} onClick={downloadAll} />
        </div>
      )}

      <Footer />

      {/* Page-wide drop overlay */}
      <div aria-hidden className={`pointer-events-none fixed inset-0 z-50 grid place-items-center bg-brand/10 backdrop-blur-[2px] transition-opacity duration-200 ${dragging && !empty ? "opacity-100" : "opacity-0"}`}>
        <div className={`rounded-3xl border-2 border-dashed border-brand bg-card/95 px-10 py-8 text-center shadow-lift transition-transform duration-300 ${dragging ? "scale-100" : "scale-95"}`}>
          <ImagePlus className="mx-auto h-8 w-8 text-brand" />
          <p className="mt-2 font-semibold">Drop to add photos</p>
        </div>
      </div>

      {/* Toast */}
      {toast && (
        <div key={toast.id} role="status"
          className="fixed bottom-28 left-1/2 z-40 flex items-center gap-3 rounded-2xl bg-night px-4 py-3 text-sm text-white shadow-lift motion-safe:animate-toast lg:bottom-8"
          style={{ transform: "translateX(-50%)" }}>
          <span className="max-w-[60vw] truncate">{toast.text}</span>
          {toast.undo && (
            <button type="button" onClick={() => { toast.undo!(); setToast(null); }}
              className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 font-medium transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">
              <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------- pieces ---------- */

// Starts from the class index.html set before first paint (saved choice, else system).
function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  const flip = () => {
    const next = !dark;
    document.documentElement.classList.toggle("dark", next);
    try { localStorage.setItem("sizefoto-theme", next ? "dark" : "light"); } catch { /* private mode */ }
    setDark(next);
  };
  return (
    <button type="button" onClick={flip} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} title={dark ? "Light mode" : "Dark mode"}
      className="relative grid h-9 w-9 place-items-center overflow-hidden rounded-full border border-line bg-card text-ink transition hover:border-ink/25 active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
      <Sun className={`absolute h-4 w-4 transition duration-300 ${dark ? "rotate-0 scale-100 opacity-100" : "-rotate-90 scale-50 opacity-0"}`} aria-hidden />
      <Moon className={`absolute h-4 w-4 transition duration-300 ${dark ? "rotate-90 scale-50 opacity-0" : "rotate-0 scale-100 opacity-100"}`} aria-hidden />
    </button>
  );
}

function ProdwokBadge() {
  return (
    <a href="https://www.prodwok.com" target="_blank" rel="noopener"
      className="group inline-flex items-center gap-1.5 rounded-full border border-line bg-card px-3 py-1.5 text-xs text-muted transition hover:border-ink/25 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
      by
      <img src={prodwokMark} alt="" className="h-4 w-4 dark:invert transition-transform duration-300 group-hover:-rotate-12" />
      <img src={prodwokWordmark} alt="prodwok" className="h-3 w-auto dark:invert" />
    </a>
  );
}

function LimitPanel(props: {
  minText: string; maxText: string; setMinText: (v: string) => void; setMaxText: (v: string) => void;
  error: string | null; active: Limit | null;
}) {
  const { active } = props;
  return (
    <section className="relative overflow-hidden rounded-3xl bg-night p-6 text-white shadow-lift dark:ring-1 dark:ring-white/10">
      <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-brand/40 blur-3xl" />
      <div className="relative">
        <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-white/55">Size limit</h2>

        <div className="mt-4 flex items-end gap-3">
          <BigField id="def-min" label="Min" value={props.minText} onChange={props.setMinText} placeholder="0" />
          <span className="pb-4 text-white/40" aria-hidden>–</span>
          <BigField id="def-max" label="Max" value={props.maxText} onChange={props.setMaxText} placeholder="50" />
        </div>

        <p aria-live="polite" className="text-sm text-amber-300 empty:hidden mt-3">{props.error}</p>

        <div className="mt-4 flex flex-wrap gap-2">
          {PRESETS.map((p) => {
            const on = sameLimit(active, p);
            return (
              <button key={p.label} type="button" aria-pressed={on}
                onClick={() => { props.setMinText(p.min ? String(p.min) : ""); props.setMaxText(String(p.max)); }}
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 ${
                  on ? "bg-brand text-white shadow-[0_0_0_1px_hsl(228_81%_62%)]" : "bg-white/[0.07] text-white/80 hover:bg-white/[0.13]"
                }`}>
                {p.label}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function BigField({ id, label, value, onChange, placeholder }: { id: string; label: string; value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="flex-1">
      <label htmlFor={id} className="text-xs text-white/50">{label}</label>
      <div className="mt-1.5 flex items-baseline rounded-2xl bg-white/[0.06] px-4 ring-1 ring-white/10 transition focus-within:bg-white/[0.09] focus-within:ring-2 focus-within:ring-brand-glow">
        <input id={id} inputMode="decimal" autoComplete="off" value={value} placeholder={placeholder}
          onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))}
          className="w-full min-w-0 bg-transparent py-3 text-3xl font-semibold tracking-tight outline-none placeholder:text-white/25" />
        <span className="pl-2 text-sm text-white/45">KB</span>
      </div>
    </div>
  );
}

function Summary({ total, done, fitCount, pending, saved }: { total: number; done: number; fitCount: number; pending: number; saved: number }) {
  const stats = [
    { label: "Photos", value: String(total) },
    { label: "Fit", value: total ? `${fitCount}/${done || 0}` : "–" },
    { label: "Saved", value: saved ? human(saved) : "–" },
  ];
  return (
    <>
      <div className="grid grid-cols-3 divide-x divide-line">
        {stats.map((s) => (
          <div key={s.label} className="px-3 first:pl-0">
            <p className="text-xs text-muted">{s.label}</p>
            <p className="mt-1 text-xl font-semibold tracking-tight">{s.value}</p>
          </div>
        ))}
      </div>
      <div className="mt-5 h-1 overflow-hidden rounded-full bg-surface" aria-hidden>
        <div className="h-full rounded-full bg-brand transition-[width] duration-500 ease-out" style={{ width: `${total ? ((total - pending) / total) * 100 : 0}%` }} />
      </div>
    </>
  );
}

function DownloadAllButton({ count, pending, zipping, onClick }: { count: number; pending: number; zipping: boolean; onClick: () => void }) {
  const disabled = count === 0 || zipping;
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className={`mt-0 flex w-full items-center justify-center gap-2 rounded-2xl px-5 py-3.5 font-medium transition duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 lg:mt-5 ${
        disabled ? "cursor-not-allowed bg-surface text-muted ring-1 ring-line" : "bg-brand text-white shadow-[0_8px_24px_-8px_hsl(232_76%_52%/.6)] hover:bg-brand-hover active:scale-[0.99]"
      }`}>
      {zipping ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> : <FolderDown className="h-4 w-4" aria-hidden />}
      {zipping ? "Zipping…" : count ? `Download all (${count}) · ZIP` : pending ? "Resizing…" : "Download all"}
    </button>
  );
}

function EmptyDrop({ onPick, dragging }: { onPick: () => void; dragging: boolean }) {
  return (
    <button type="button" onClick={onPick}
      className={`group relative flex min-h-[420px] w-full flex-col items-center justify-center overflow-hidden rounded-3xl border-2 border-dashed bg-card px-6 py-12 text-center shadow-card transition duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 lg:min-h-[520px] ${
        dragging ? "border-brand bg-brand-soft motion-safe:scale-[1.01]" : "border-line hover:border-brand/40"
      }`}>
      {/* Illustration: a photo that shrinks from MB to KB */}
      <div className="relative h-44 w-60" aria-hidden>
        <div className="absolute inset-0 overflow-hidden rounded-2xl bg-gradient-to-br from-[hsl(228_81%_70%)] via-brand to-night shadow-lift motion-safe:animate-squeeze">
          <div className="absolute right-8 top-7 h-10 w-10 rounded-full bg-amber-200/90" />
          <div className="absolute -bottom-10 -left-6 h-28 w-40 rounded-[50%] bg-night/70" />
          <div className="absolute -bottom-12 right-[-30px] h-28 w-44 rounded-[50%] bg-night/90" />
        </div>
      </div>

      <p className="mt-10 text-2xl font-semibold tracking-tight">{dragging ? "Drop them here" : "Drop photos here"}</p>
      <span className="mt-6 inline-flex items-center gap-2 rounded-2xl bg-ink px-5 py-3 font-medium text-card transition group-hover:bg-ink/90 group-active:scale-[0.98]">
        <ImagePlus className="h-4 w-4" aria-hidden /> Choose photos
      </span>
      <p className="mt-4 text-xs text-muted">Any size · Any number</p>
    </button>
  );
}

function PhotoCard({ item, index, limit, onLimit, onRemove, onDownload }: {
  item: Item; index: number; limit: Limit | null;
  onLimit: (l: Limit | null) => void; onRemove: () => void; onDownload: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [peek, setPeek] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const r = item.result;
  const stale = r && limit && !sameLimit(r, limit);
  const ok = r ? fits(r) : false;
  const working = item.status === "working" || item.status === "loading" || item.status === "queued" || !!stale;

  const status =
    item.status === "error" ? { text: "Can't open", cls: "bg-bad-soft text-bad" }
    : item.status === "working" ? { text: "Resizing", cls: "bg-brand-soft text-brand" }
    : item.status === "loading" || item.status === "queued" || stale ? { text: "Waiting", cls: "bg-surface text-muted" }
    : ok ? { text: "Fits", cls: "bg-ok-soft text-ok" }
    : { text: "Closest", cls: "bg-warn-soft text-warn" };

  const shownBytes = item.status === "working" ? item.live : r?.bytes ?? null;

  return (
    <li className="motion-safe:animate-rise" style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }}>
      <article className={`group/card rounded-3xl border bg-card p-4 shadow-card transition duration-300 hover:shadow-lift sm:p-5 ${item.status === "working" ? "border-brand/30" : "border-line"}`}>
        <div className="flex gap-4">
          {/* Thumbnail: press and hold to compare with the original */}
          <button type="button" disabled={!r}
            onPointerDown={() => setPeek(true)} onPointerUp={() => setPeek(false)} onPointerLeave={() => setPeek(false)}
            onKeyDown={(e) => e.key === " " && setPeek(true)} onKeyUp={() => setPeek(false)}
            onContextMenu={(e) => e.preventDefault()}
            aria-label={r ? "Hold to see the original" : undefined}
            className="relative h-24 w-24 select-none [-webkit-touch-callout:none] flex-none overflow-hidden rounded-2xl bg-surface ring-1 ring-line focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:h-28 sm:w-28">
            <img src={r && !peek ? r.url : item.url} alt="" className="h-full w-full object-cover transition duration-300" draggable={false} />
            {item.status === "working" && (
              <span className="absolute inset-0 overflow-hidden" aria-hidden>
                <span className="absolute inset-0 bg-gradient-to-r from-transparent via-white/60 to-transparent motion-safe:animate-scan" />
              </span>
            )}
            {r && peek && (
              <span className="absolute inset-x-1.5 bottom-1.5 rounded-lg bg-night/75 px-1.5 py-0.5 text-center text-[10px] font-medium text-white backdrop-blur">
                Original
              </span>
            )}
            {r && !peek && (
              <span className="absolute bottom-1.5 right-1.5 grid h-6 w-6 place-items-center rounded-full bg-night/70 text-white backdrop-blur" title="Hold to see the original">
                <Eye className="h-3.5 w-3.5" aria-hidden />
              </span>
            )}
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <p className="truncate font-medium" title={item.file.name}>{item.file.name}</p>
              <button type="button" onClick={onRemove} aria-label={`Remove ${item.file.name}`}
                className="-mr-1.5 -mt-1 rounded-lg p-1.5 text-muted opacity-100 transition hover:bg-surface hover:text-ink active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:opacity-0 lg:group-hover/card:opacity-100 lg:focus-visible:opacity-100">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-1 flex flex-wrap items-baseline gap-x-2 text-sm">
              <span className="text-muted">{human(item.file.size)}</span>
              {shownBytes !== null && item.status !== "error" && (
                <>
                  <ArrowRight className="h-3.5 w-3.5 self-center text-muted" aria-hidden />
                  <span className={`text-lg font-semibold tracking-tight ${item.status === "working" ? "text-brand" : ok ? "text-ok" : "text-warn"}`}>
                    {human(shownBytes)}
                  </span>
                  {r && item.status !== "working" && item.file.size > r.bytes && (
                    <span className="text-xs text-muted">−{Math.round((1 - r.bytes / item.file.size) * 100)}%</span>
                  )}
                </>
              )}
            </div>

            {limit && item.status !== "error" && (
              <div className="mt-3"><Rail limit={limit} bytes={shownBytes} tone={item.status === "working" ? "work" : ok ? "ok" : "warn"} /></div>
            )}
          </div>
        </div>

        {item.status === "error" ? (
          <p className="mt-4 flex items-start gap-2 rounded-2xl bg-bad-soft p-3 text-sm text-bad">
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" aria-hidden /> {item.error}
          </p>
        ) : r && !ok && !working ? (
          <p className="mt-4 rounded-2xl bg-warn-soft p-3 text-sm text-warn">
            {r.bytes < r.min * KB ? `Can't reach ${r.min} KB. Try a bigger photo.` : `Can't go under ${r.max} KB. Try cropping it.`}
          </p>
        ) : null}

        <div className="mt-4 flex items-center gap-2">
          <button type="button" onClick={() => setEditing((v) => !v)} aria-expanded={editing}
            className={`inline-flex min-w-0 items-center gap-1.5 rounded-xl px-3 py-2 text-sm transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
              item.limit ? "bg-brand-soft text-brand" : "bg-surface text-ink hover:bg-tint"
            }`}>
            <SlidersHorizontal className="h-3.5 w-3.5 flex-none" aria-hidden />
            <span className="truncate">{limit ? rangeText(limit) : "No limit"}</span>
            <ChevronDown className={`h-3.5 w-3.5 flex-none transition-transform duration-200 ${editing ? "rotate-180" : ""}`} aria-hidden />
          </button>

          <span className={`ml-auto inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${status.cls}`}>
            {item.status === "working" && <Loader2 className="h-3 w-3 motion-safe:animate-spin" aria-hidden />}
            {status.text === "Fits" && <Check className="h-3 w-3 motion-safe:animate-pop" aria-hidden />}
            {status.text}
          </span>

          <button type="button" disabled={!r || working}
            onClick={() => { onDownload(); setJustSaved(true); setTimeout(() => setJustSaved(false), 1800); }}
            aria-label={`Download ${item.file.name}`}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium transition duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
              !r || working ? "cursor-not-allowed bg-surface text-muted/60" : justSaved ? "bg-emerald-600 text-white" : "bg-ink text-card hover:bg-ink/90 active:scale-[0.96]"
            }`}>
            {justSaved ? <Check className="h-4 w-4 motion-safe:animate-pop" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}
            <span className="hidden sm:inline">{justSaved ? "Saved" : "Download"}</span>
          </button>
        </div>

        {/* Per-photo limit editor */}
        <div className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${editing ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
          <div className="overflow-hidden">
            <LimitEditor item={item} limit={limit} onLimit={onLimit} visible={editing} />
          </div>
        </div>
      </article>
    </li>
  );
}

function LimitEditor({ item, limit, onLimit, visible }: { item: Item; limit: Limit | null; onLimit: (l: Limit | null) => void; visible: boolean }) {
  const [minText, setMinText] = useState(limit?.min ? String(limit.min) : "");
  const [maxText, setMaxText] = useState(limit ? String(limit.max) : "");
  const { error } = parseLimit(minText, maxText);
  // Follow outside changes (preset click, default change) while not custom.
  useEffect(() => {
    if (!item.limit && limit) { setMinText(limit.min ? String(limit.min) : ""); setMaxText(String(limit.max)); }
  }, [item.limit, limit?.min, limit?.max]); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = (mn: string, mx: string) => {
    setMinText(mn); setMaxText(mx);
    const parsed = parseLimit(mn, mx);
    if (parsed.limit) onLimit(parsed.limit);
  };

  return (
    <div className={`mt-4 rounded-2xl bg-surface p-4 ${visible ? "" : "invisible"}`}>
      <div className="flex items-end gap-2">
        <SmallField id={`min-${item.id}`} label="Min" value={minText} onChange={(v) => commit(v, maxText)} />
        <span className="pb-2.5 text-muted" aria-hidden>–</span>
        <SmallField id={`max-${item.id}`} label="Max" value={maxText} onChange={(v) => commit(minText, v)} />
      </div>
      {error && <p className="mt-2 text-xs text-bad">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {PRESETS.map((p) => (
          <button key={p.label} type="button" onClick={() => commit(p.min ? String(p.min) : "", String(p.max))}
            className={`rounded-full px-2.5 py-1 text-xs transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
              item.limit && sameLimit(item.limit, p) ? "bg-brand text-white" : "bg-card text-ink ring-1 ring-line hover:ring-ink/20"
            }`}>
            {p.label}
          </button>
        ))}
        {item.limit && (
          <button type="button" onClick={() => onLimit(null)}
            className="ml-auto inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs text-muted transition hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
            <RotateCcw className="h-3 w-3" aria-hidden /> Use default
          </button>
        )}
      </div>
    </div>
  );
}

function SmallField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex-1">
      <label htmlFor={id} className="text-xs text-muted">{label}</label>
      <div className="mt-1 flex items-baseline rounded-xl bg-card px-3 ring-1 ring-line transition focus-within:ring-2 focus-within:ring-brand">
        <input id={id} inputMode="decimal" autoComplete="off" value={value}
          onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))}
          className="w-full min-w-0 bg-transparent py-2 font-semibold outline-none" />
        <span className="pl-1 text-xs text-muted">KB</span>
      </div>
    </div>
  );
}

// Track from 0 to 1.6× max; the shaded window is the allowed range and the
// marker slides with each attempt, so the search is visible.
function Rail({ limit, bytes, tone }: { limit: Limit; bytes: number | null; tone: "work" | "ok" | "warn" }) {
  const span = limit.max * 1.6;
  const pct = (v: number) => Math.min(100, Math.max(0, (v / span) * 100));
  const pos = bytes === null ? null : pct(bytes / KB);
  return (
    <div aria-hidden>
      <div className="relative h-5">
        <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-surface ring-1 ring-line" />
        <div className="absolute top-1/2 h-2.5 -translate-y-1/2 rounded-full bg-brand/15 ring-1 ring-brand/35 transition-all duration-300"
          style={{ left: `${pct(limit.min)}%`, width: `${pct(limit.max) - pct(limit.min)}%` }} />
        {pos !== null && (
          <div className={`absolute top-1/2 h-4 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full transition-[left,background-color] duration-300 ease-out ${
            tone === "work" ? "bg-brand" : tone === "ok" ? "bg-emerald-600" : "bg-amber-500"
          }`} style={{ left: `${pos}%` }} />
        )}
      </div>
      <div className="relative mt-0.5 h-3.5 text-[10px] text-muted">
        {limit.min > 0 && <span className="absolute -translate-x-1/2" style={{ left: `${pct(limit.min)}%` }}>{limit.min}</span>}
        <span className="absolute -translate-x-1/2" style={{ left: `${pct(limit.max)}%` }}>{limit.max} KB</span>
        {pos === 100 && <span className="absolute right-0">more →</span>}
      </div>
    </div>
  );
}

function Footer() {
  return (
    <footer className="border-t border-line bg-card">
      <div className="mx-auto flex max-w-[1400px] flex-col gap-6 px-4 py-10 pb-36 sm:px-8 lg:flex-row lg:items-center lg:pb-10">
        <div className="flex items-center gap-4">
          <img src={prodwokMark} alt="" className="h-11 w-11 dark:invert" />
          <p className="font-semibold">A free tool by prodwok</p>
        </div>
        <a href="https://www.prodwok.com" target="_blank" rel="noopener"
          className="group inline-flex items-center gap-2 self-start rounded-xl bg-ink px-4 py-2.5 text-sm font-medium text-card transition hover:bg-ink/90 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 lg:ml-auto lg:self-auto">
          Visit prodwok.com
          <ArrowRight className="h-4 w-4 transition-transform duration-200 motion-safe:group-hover:translate-x-0.5" aria-hidden />
        </a>
      </div>
    </footer>
  );
}

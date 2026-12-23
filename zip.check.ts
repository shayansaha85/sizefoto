// Run: node --experimental-strip-types zip.check.ts <out.zip>
// Then unzip <out.zip> with any tool and compare against the printed contents.
import { writeFileSync } from "node:fs";
import { zip } from "./src/zip.ts";

const enc = new TextEncoder();
const files = [
  { name: "photo-46kb.jpg", data: enc.encode("hello sizefoto") },
  { name: "signature (2).jpg", data: new Uint8Array(70000).map((_, i) => i % 251) },
];
writeFileSync(process.argv[2] ?? "check.zip", zip(files));
console.log("wrote", files.map((f) => `${f.name}:${f.data.length}`).join(", "));

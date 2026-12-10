import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

/** Copy essentia.js browser WASM assets into /public so the worker can load them
 * without going through Turbopack (the .es.js glue still `require("fs")`). */
function copyEssentiaPublicAssets() {
  const dist = path.join(projectRoot, "node_modules/essentia.js/dist");
  const dest = path.join(projectRoot, "public/essentia");
  fs.mkdirSync(dest, { recursive: true });
  for (const file of [
    "essentia-wasm.web.js",
    "essentia-wasm.web.wasm",
    "essentia.js-core.umd.js",
  ]) {
    const from = path.join(dist, file);
    const to = path.join(dest, file);
    if (!fs.existsSync(from)) {
      throw new Error(`Missing Essentia asset: ${from}`);
    }
    const srcStat = fs.statSync(from);
    let needsCopy = true;
    try {
      const destStat = fs.statSync(to);
      needsCopy = destStat.size !== srcStat.size || destStat.mtimeMs < srcStat.mtimeMs;
    } catch {
      needsCopy = true;
    }
    if (needsCopy) fs.copyFileSync(from, to);
  }

  // The web glue is ENVIRONMENT=web, so ENVIRONMENT_IS_WORKER is false and it
  // reads document.currentScript unguarded. Patch that so classic workers boot.
  const webJsPath = path.join(dest, "essentia-wasm.web.js");
  const webJs = fs.readFileSync(webJsPath, "utf8");
  const patched = webJs.replaceAll(
    "else if(document.currentScript)",
    'else if(typeof document!=="undefined"&&document.currentScript)'
  );
  if (patched !== webJs) fs.writeFileSync(webJsPath, patched);
}

copyEssentiaPublicAssets();

/** Copy onnxruntime-web's WebGPU/WASM build (glue + binary) into /public/ort
 * for the stem separation worker (`ort.env.wasm.wasmPaths = "/ort/"`), so it's
 * served from our own origin instead of a CDN. */
function copyOrtPublicAssets() {
  const dist = path.join(projectRoot, "node_modules/onnxruntime-web/dist");
  const dest = path.join(projectRoot, "public/ort");
  fs.mkdirSync(dest, { recursive: true });
  for (const file of ["ort-wasm-simd-threaded.asyncify.mjs", "ort-wasm-simd-threaded.asyncify.wasm"]) {
    const from = path.join(dist, file);
    const to = path.join(dest, file);
    if (!fs.existsSync(to) || fs.statSync(to).size !== fs.statSync(from).size) fs.copyFileSync(from, to);
  }
}

copyOrtPublicAssets();

/** Copy Signalsmith Stretch unbundled into /public/studio: its AudioWorklet
 * must load the original file (bundling breaks the code it stringifies). */
function copyStretchPublicAsset() {
  const from = path.join(projectRoot, "node_modules/signalsmith-stretch/SignalsmithStretch.mjs");
  const dest = path.join(projectRoot, "public/studio");
  const to = path.join(dest, "signalsmith-stretch.mjs");
  fs.mkdirSync(dest, { recursive: true });
  if (!fs.existsSync(to) || fs.statSync(to).size !== fs.statSync(from).size) fs.copyFileSync(from, to);
}

copyStretchPublicAsset();

/** @type {import('next').NextConfig} */
const nextConfig = {
  async redirects() {
    // A stage's or nav label's own URL goes to its page: the Dig stage lives under /gigs, Plan is the
    // Set Planner at /setlist, and Venues sits under /gigs. Old links and bookmarks still say /dig.
    return [
      { source: "/dig", destination: "/gigs", permanent: false },
      { source: "/dig/:path*", destination: "/gigs/:path*", permanent: false },
      { source: "/plan", destination: "/setlist", permanent: false },
      { source: "/set-planner", destination: "/setlist", permanent: false },
      { source: "/venues", destination: "/gigs/venues", permanent: false },
      { source: "/venues/:path*", destination: "/gigs/venues/:path*", permanent: false },
    ];
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  turbopack: {
    root: projectRoot,
  },
  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "i.scdn.co",
      },
    ],
  },
  allowedDevOrigins: ["*.vusercontent.net"],
  // Cross-origin isolation lets the Studio's stem model use multi-threaded WASM.
  // `credentialless` keeps cross-origin artwork loading without CORP headers.
  // Workers started from an isolated page must carry COEP themselves, so the
  // worker scripts get it too; on ordinary scripts the header does nothing.
  async headers() {
    const coep = { key: "Cross-Origin-Embedder-Policy", value: "credentialless" };
    return [
      { source: "/studio", headers: [{ key: "Cross-Origin-Opener-Policy", value: "same-origin" }, coep] },
      { source: "/essentia/:path*", headers: [coep] },
      { source: "/ort/:path*", headers: [coep] },
      { source: "/_next/static/:path*", headers: [coep] },
    ];
  },
}

export default nextConfig

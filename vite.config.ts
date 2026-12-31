import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import fs from "fs";
import { VitePWA } from "vite-plugin-pwa";

/**
 * The entry chunk and the css needed to paint anything, filled in after the
 * bundle is written. The service worker precaches only these, so a visitor no
 * longer downloads every lazily loaded page on arrival.
 */
const coreShell: string[] = [];

const collectCoreShell = () => {
  const outputDir = path.resolve(process.cwd(), "dist");
  const found = new Set<string>();

  // The entry chunks plus everything index.html actually asks for. The shell
  // without these cannot start, so they must be precached; lazily loaded route
  // chunks are deliberately left out.
  try {
    const html = fs.readFileSync(path.join(outputDir, "index.html"), "utf8");
    for (const match of html.matchAll(/assets\/[A-Za-z0-9_-]+\.(?:js|css)/g)) {
      const url = `/${match[0]}`;
      // Only precache what actually got written to disk.
      if (fs.existsSync(path.join(outputDir, match[0]))) found.add(url);
    }
  } catch {
    // No dist yet; the plugin will surface a real build error.
  }

  coreShell.length = 0;
  coreShell.push(...found);
};

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd());

  // One name everywhere: the install dialog, the home-screen icon, the splash
  // screen and iOS's add-to-home-sheet. The browser truncates short_name to
  // about 12 characters, so a shortened brand that reads fine in the manifest
  // is the only place it appears otherwise.
  const appName = env.VITE_APP_TITLE || "MNR Astory";

  const faviconUrl = env.VITE_APP_FAVICON_URL || "/icons/astory/favicon.png";
  const appleIconUrl = env.VITE_APP_APPLE_ICON_URL || "/icons/astory/pwa-512x512.png";
  const pwa192Url = env.VITE_APP_PWA_192_URL || "/icons/astory/pwa-192x192.png";
  const pwa512Url = env.VITE_APP_PWA_512_URL || "/icons/astory/pwa-512x512.png";

  const includeAssetUrls = [...new Set(
    [faviconUrl, appleIconUrl, pwa192Url, pwa512Url]
      .filter((url) => !/^https?:\/\//i.test(url))
      .map((url) => url.replace(/^\/+/, ""))
      .concat("mnr.svg")
  )];

  return {
    plugins: [
      react(),
      {
      // The PWA plugin generates sw.js in closeBundle as well, so this has to
      // run first to have the entry names ready for its manifest.
      name: "collect-core-shell",
      closeBundle() {
        collectCoreShell();
      },
    },
    VitePWA({
        // promptMode: without autoUpdate, vite-plugin-pwa does not inject
        // skipWaiting/clientsClaim. With autoUpdate it generated an
        // unconditional skipWaiting(), so a deploy reloaded the page on its
        // own — taking the playback queue with it, mid-listen.
        registerType: "prompt",
        injectRegister: null,
        includeAssets: includeAssetUrls,
        manifest: {
          name: appName,
          short_name: env.VITE_APP_HEADER || appName,
          description: env.VITE_APP_DESCRIPTION || "Your personalized Audio Story library.",
          // Matches the app's own background so install doesn't flash white.
          background_color: "#0F0F0F",
          theme_color: "#0F0F0F",
          lang: "en",
          id: "/",
          icons: [
            {
              src: pwa192Url,
              sizes: "192x192",
              type: "image/png",
            },
            {
              src: pwa512Url,
              sizes: "512x512",
              type: "image/png",
            },
            {
              src: pwa512Url,
              sizes: "512x512",
              type: "image/png",
              purpose: "any maskable",
            },
          ],
        },
        workbox: {
          // The web font was missing here, so a first offline visit rendered
          // the whole app in a fallback face.
          //
          // Deliberately no `js` here. Precache used to include every lazily
          // loaded chunk — the 409 KB Profile bundle alone — so a visitor
          // downloaded ~640 KB of pages they may never open, on a metered
          // connection. The shell that the first visit actually needs (index
          // html, its css and js, the icon and the font) is added below by
          // name, and route chunks are then fetched and cached by the
          // navigation handler as they are really visited.
          globPatterns: ["**/*.{html,ico,png,svg,woff,woff2}"],
          globIgnores: ["**/sw.js", "**/workbox-*.js"],
          additionalManifestEntries: coreShell,
          maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/rest\//,
            // The legacy MNR ID callback is handled by the server function.
            /^\/auth\/callback/,
          ],
          runtimeCaching: [
            {
              // Only build assets, not every same-origin GET — this used to
              // match any future /api request and cache user data with no
              // expiry.
              urlPattern: ({ url }) =>
                url.origin === self.location.origin &&
                /\.(?:js|css|woff2?|png|svg|ico|webp)$/.test(url.pathname),
              handler: "StaleWhileRevalidate",
              options: {
                cacheName: "local-assets",
                // cacheableResponse has to be named first and expiration last.
                // Workbox runs the plugins in order, and ExpirationPlugin only
                // knows whether to keep an entry once it can see that the
                // response was cacheable. Listed the other way round it silently
                // does nothing: this cache held 182 entries against a limit of
                // 80, growing with every deploy because each one adds a new set
                // of hashed filenames.
                cacheableResponse: { statuses: [0, 200] },
                expiration: {
                  maxEntries: 80,
                  maxAgeSeconds: 30 * 24 * 60 * 60,
                },
              },
            },
            {
              // Cover art comes from a remote CDN. Caching it means a card that
              // has been seen before renders with no network request at all.
              //
              // Two days rather than seven: a cross-origin <img> response is
              // opaque, so a throttled or errored response is indistinguishable
              // from a good one and would otherwise be replayed from the cache
              // for a week after a momentary outage. The page repairs the cache
              // itself on failure — see src/lib/image-cache.ts — but a shorter
              // life is the cheaper second line of defence.
              urlPattern: ({ url }) =>
                url.origin !== self.location.origin && url.pathname.match(/\.(png|jpe?g|webp|svg|gif|avif)$/i),
              handler: "CacheFirst",
              options: {
                // Versioned: an unversioned runtime cache survives every deploy,
                // so a cache poisoned by an outage would never be replaced. The
                // page drops the superseded one on startup — see
                // src/lib/image-cache.ts. v3 renames the cache so the opaque
                // entries v2 left behind are deleted on the next page load
                // rather than counted against the quota forever.
                cacheName: "remote-images-v3",
                // 200 only, and no 0.
                //
                // A status of 0 is an opaque response: a cross-origin <img>
                // fetched without `crossorigin`, where nothing about the
                // response can be inspected — not its status, not its bytes, not
                // whether it is a real image or a 503 error page. Chromium pads
                // opaque entries stored here with several MB of synthetic bytes,
                // so a few hundred small covers reported 500-600 MB of quota on
                // /downloads while occupying about 16 MB on disk.
                //
                // PodcastCover now requests covers with crossorigin="anonymous",
                // which makes a CORS-capable host's response non-opaque and
                // therefore honestly measurable and storable at 200. Hosts that
                // send no Access-Control-Allow-Origin (archive.org and
                // gitlab.com, about half the catalogue) cannot be fetched that
                // way at all: the component falls back to an opaque load, and
                // excluding status 0 means the worker passes that response
                // straight through without storing it. The browser's own HTTP
                // cache still serves it, which is how those covers behaved
                // before the service worker existed.
                //
                // This also closes the original poisoning hole for good: an error
                // body arriving with a real status is no longer cacheable
                // either, so src/lib/image-cache.ts no longer has to guess which
                // opaque body is a 429.
                //
                // cacheableResponse has to stay named before expiration: Workbox
                // runs the plugins in order, and ExpirationPlugin only knows
                // whether to keep an entry once it can see the response was
                // cacheable. Listed the other way round the limit silently does
                // nothing and this cache grows without limit.
                cacheableResponse: { statuses: [200] },
                // Measured covers average 63 KB, so 250 entries is about 16 MB —
                // enough to hold everything a listener has browsed this week,
                // and small enough to matter on a 32 GB phone. Only CORS-capable
                // covers are stored now, so the realistic ceiling is lower.
                expiration: {
                  maxEntries: 250,
                  maxAgeSeconds: 2 * 24 * 60 * 60,
                  // Evict the least recently used entries first.
                  purgeOnQuotaError: true,
                },
              },
            },
          ],
        },
      }),
    ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@admin": path.resolve(__dirname, "./src/admin"),
    },
  },
  server: {
    port: 9002,
    proxy: {
      // The local Neon Functions dev server (npm run dev:functions) listens
      // on 127.0.0.1:8787. Proxy all /api requests there so /api/public/*,
      // /api/admin/*, /api/auth/*, and /api/me stay same-origin in the
      // browser and need no CORS.
      "/api": {
        target: "http://127.0.0.1:8787",
        changeOrigin: true,
      },
    },
  },
};
});

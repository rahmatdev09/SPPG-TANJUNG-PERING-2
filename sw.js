const CACHE_NAME = "mbg-pwa-v292-pm-filter-global";
const APP_SHELL = [
  "./",
  "./index.html",
  "./admin-penerimaan.html",
  "./pic-sekolah.html",
  "./pic-sekolah.webmanifest",
  "./admin-pwa.webmanifest?v=3",
  "./absensi-relawan.webmanifest?v=3",
  "./barang.html",
  "./barang.html?jenis=operasional",
  "./master-barang.html",
  "./absensi.html",
  "./absensi-relawan.html",
  "./menu.html",
  "./limbah.html",
  "./user.html",
  "./supplier.html",
  "./pm.html",
  "./distribusi.html",
  "./dokumen.html",
  "./setting.html",
  "./surat.html",
  "./tentang.html",
  "./referensi-menu.html",
  "./styles.css",
  "./app.js",
  "./app.js?v=291",
  "./app.js?v=292",
  "./assets/js/referensi-menu.js?v=4",
  "./manifest.webmanifest",
  "./assets/icon-192.svg",
  "./assets/icon-512.svg",
  "./assets/pwa-admin-192.svg",
  "./assets/pwa-admin-512.svg",
  "./assets/pwa-absensi-192.svg",
  "./assets/pwa-absensi-512.svg",
  "./assets/pwa-admin-192.svg?v=3",
  "./assets/pwa-admin-512.svg?v=3",
  "./assets/pwa-absensi-192.svg?v=2",
  "./assets/pwa-absensi-512.svg?v=2",
  "./assets/pwa-pic-sekolah-192.svg",
  "./assets/pwa-pic-sekolah-512.svg",
  "./assets/poster/template.png",
  "./assets/alur-operasional-mbg.svg",
  "./assets/surat/BERITA ACARA MBG.docx",
  "./assets/surat/BERITA ACARA MBG.pdf",
  "./assets/surat/bast-emblem.png",
  "./assets/surat/bast-emblem-square.png",
  "./assets/surat/bast-pdf-preview.js",
  "./assets/fonts/Carlito-Regular.ttf",
  "./assets/fonts/Carlito-Bold.ttf",
  "./assets/fonts/OFL.txt",
  "./landing-page/index.html",
  "./landing-page/console.html",
  "./landing-page/admin.html",
  "./landing-page/styles.css",
  "./landing-page/firebase.js",
  "./landing-page/landing.js",
  "./landing-page/console.js",
  "./landing-page/admin.js",
  "./landing-page/assets/sppg-smart.svg",
  "./landing-page/assets/sppg-smart-icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        return response;
      })
      .catch(() =>
        caches
          .match(event.request)
          .then((cached) => cached || caches.match("./index.html")),
      ),
  );
});










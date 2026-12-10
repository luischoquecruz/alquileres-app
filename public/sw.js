// Service worker propio de la app (PWA).
// - Solo intercepta GET del mismo origen: nunca script.google.com (backend) ni POST.
// - Navegación: primero la red (para recibir versiones nuevas), con respaldo en caché sin conexión.
// - /assets/*: primero la caché (los nombres llevan hash, así que nunca cambian).
// Cambie VERSION para descartar las cachés anteriores.
const VERSION = "v1";
const CACHE_PAGINAS = `alquileres-paginas-${VERSION}`;
const CACHE_ASSETS = `alquileres-assets-${VERSION}`;
const PRECARGA = ["./", "./manifest.webmanifest", "./favicon.svg", "./icon-192.png"];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_PAGINAS).then(cache => cache.addAll(PRECARGA)).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", event => {
  const vigentes = [CACHE_PAGINAS, CACHE_ASSETS];
  event.waitUntil(
    caches.keys()
      .then(claves => Promise.all(claves.filter(c => c.startsWith("alquileres-") && !vigentes.includes(c)).map(c => caches.delete(c))))
      .then(() => self.clients.claim()),
  );
});

const guardar = (nombreCache, request, response) => {
  if (response && response.ok && response.type === "basic") {
    const copia = response.clone();
    caches.open(nombreCache).then(cache => cache.put(request, copia));
  }
  return response;
};

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // backend y CDNs: directo a la red

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then(res => guardar(CACHE_PAGINAS, "./", res))
        .catch(() => caches.match("./", { cacheName: CACHE_PAGINAS }).then(r => r || Response.error())),
    );
    return;
  }

  if (url.pathname.includes("/assets/")) {
    event.respondWith(
      caches.match(request).then(r => r || fetch(request).then(res => guardar(CACHE_ASSETS, request, res))),
    );
    return;
  }

  // Otros archivos estáticos (íconos, manifest): red primero, caché si no hay conexión.
  event.respondWith(
    fetch(request).then(res => guardar(CACHE_PAGINAS, request, res)).catch(() => caches.match(request).then(r => r || Response.error())),
  );
});

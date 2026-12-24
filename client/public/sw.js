// The same site lives at two addresses. If this one is down, go to the other, but only once it is known to be up.
const SITES = ["https://love-weld-seven.vercel.app", "https://mylove-s5ea.onrender.com"];
const PATIENCE = 8000;

const other = SITES.includes(self.location.origin) && SITES.find((site) => site !== self.location.origin);

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  if (other && event.request.mode === "navigate" && event.request.method === "GET") {
    event.respondWith(visit(event.request));
  }
});

// The hosts answer for a missing or paused site themselves, and mark it with these headers.
const isDown = (res) => res.status >= 500 || res.headers.has("x-vercel-error") || res.headers.has("x-render-routing");

async function otherIsUp() {
  try {
    return (await fetch(`${other}/up.txt`, { cache: "no-store", signal: AbortSignal.timeout(PATIENCE) })).ok;
  } catch {
    return false;
  }
}

async function visit(request) {
  const page = fetch(request).catch(() => null);
  const slow = new Promise((resolve) => setTimeout(resolve, PATIENCE, "slow"));
  const first = await Promise.race([page, slow]);
  if (first && first !== "slow" && !isDown(first)) return first;
  // A good answer from here still wins if it arrives before the other site has answered.
  const recovered = page.then((res) => (res && !isDown(res) ? res : new Promise(() => {})));
  const backup = otherIsUp().then(async (up) => {
    if (!up) return (await page) ?? Response.error();
    const { pathname, search } = new URL(request.url);
    return Response.redirect(other + pathname + search, 302);
  });
  return Promise.race([recovered, backup]);
}

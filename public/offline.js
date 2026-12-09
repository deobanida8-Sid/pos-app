// Shared offline helpers: saved data on the device + a queue of sales waiting to sync
const OfflinePOS = (() => {
  function open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open("pos-offline", 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore("kv");
        db.createObjectStore("queue", { keyPath: "id" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function run(store, mode, action) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const request = action(t.objectStore(store));
      t.oncomplete = () => { db.close(); resolve(request ? request.result : undefined); };
      t.onerror = () => { db.close(); reject(t.error); };
      t.onabort = () => { db.close(); reject(t.error); };
    });
  }

  const get = (key) => run("kv", "readonly", (s) => s.get(key));
  const set = (key, value) => run("kv", "readwrite", (s) => s.put(value, key));
  const queueAdd = (sale) => run("queue", "readwrite", (s) => s.put(sale));
  const queueAll = () => run("queue", "readonly", (s) => s.getAll());
  const queueRemove = (id) => run("queue", "readwrite", (s) => s.delete(id));

  function fetchWithTimeout(url, options = {}, ms = 8000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
  }

  let syncing = false;

  // Send waiting sales to the server, oldest first
  async function syncSales() {
    const token = localStorage.getItem("token");
    if (syncing || !token) return { synced: 0 };
    syncing = true;
    let synced = 0;
    try {
      const pending = (await queueAll()).sort((a, b) => a.soldAt.localeCompare(b.soldAt));
      for (const sale of pending) {
        let res;
        try {
          res = await fetchWithTimeout("/api/sales", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
            body: JSON.stringify({
              id: sale.id,
              items: sale.items,
              paymentMethod: sale.paymentMethod,
              soldAt: sale.soldAt,
              offline: true,
            }),
          });
        } catch (e) {
          break; // still no connection
        }
        if (res.ok) {
          await queueRemove(sale.id);
          synced++;
        } else if (res.status === 401 || res.status >= 500) {
          break; // log in again, or try later
        } else {
          const data = await res.json().catch(() => ({}));
          await queueAdd({ ...sale, error: data.error || "The server rejected this sale." });
        }
      }
    } finally {
      syncing = false;
    }
    return { synced };
  }

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    });
  }

  return { get, set, queueAdd, queueAll, queueRemove, fetchWithTimeout, syncSales };
})();
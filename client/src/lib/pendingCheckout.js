const storageKey = 'dynease.pendingCheckout';
let pending;

function read() {
  try { return JSON.parse(sessionStorage.getItem(storageKey)) || pending; } catch { return pending; }
}

export function checkoutKey(session, body) {
  const fingerprint = JSON.stringify([session.restaurant.slug, session.qrToken, body.tableId,
    body.items, body.specialInstructions || '']);
  const existing = read();
  if (existing?.fingerprint === fingerprint) return existing.key;
  const key = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  pending = { fingerprint, key };
  try { sessionStorage.setItem(storageKey, JSON.stringify(pending)); } catch { /* In-memory retry remains available. */ }
  return key;
}

export function completeCheckout(key) {
  if (read()?.key !== key) return;
  pending = undefined;
  try { sessionStorage.removeItem(storageKey); } catch { /* Storage unavailable. */ }
}

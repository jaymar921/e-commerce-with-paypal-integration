import { useSyncExternalStore } from "react";

/**
 * The cart lives in localStorage as product ids and quantities, and nothing
 * else. Names and prices are never trusted from here: the checkout page asks
 * the server to price it, and the server prices it again when the order is
 * created.
 */

const KEY = "store.cart.v1";
const listeners = new Set();

function read() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter((l) => typeof l?.productId === "string" && /^[a-f0-9]{24}$/.test(l.productId) && Number.isInteger(l.quantity) && l.quantity > 0)
      : [];
  } catch {
    return [];
  }
}

let snapshot = read();

function write(lines) {
  snapshot = lines;
  localStorage.setItem(KEY, JSON.stringify(lines));
  for (const listener of listeners) listener();
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === KEY) {
      snapshot = read();
      for (const listener of listeners) listener();
    }
  });
}

export const cart = {
  add(productId, quantity = 1, { single = false } = {}) {
    const lines = snapshot.filter((l) => l.productId !== productId);
    const existing = snapshot.find((l) => l.productId === productId);
    const next = single ? 1 : Math.min(99, (existing?.quantity ?? 0) + quantity);
    write([...lines, { productId, quantity: next }]);
  },
  set(productId, quantity) {
    if (quantity <= 0) return cart.remove(productId);
    write(snapshot.map((l) => (l.productId === productId ? { ...l, quantity: Math.min(99, quantity) } : l)));
  },
  remove(productId) {
    write(snapshot.filter((l) => l.productId !== productId));
  },
  clear() {
    write([]);
  },
};

export function useCart() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => snapshot,
  );
}

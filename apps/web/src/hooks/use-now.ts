"use client";

/**
 * [ARCTOS-FULL-2026-08-31 · OP-245] `useNow` — the time of day as an
 * external store instead of as `Date.now()` during render.
 *
 * `react-hooks/purity` (eslint-plugin-react-hooks 7.1.1) reports nine places
 * where `Date.now()` was called during render — each in an "x minutes ago"
 * helper. The compiler is right: the value changes on every call without
 * React knowing about it, so it can neither be memoised nor reliably
 * refreshed. Up to 7.0.1 the rule did not see this; the code had been like
 * that since Wave 7b.
 *
 * The resolution follows Wave 7b, Shape C/D: a clock is an external store,
 * and that is what `useSyncExternalStore` is for. The hook returns a
 * timestamp that refreshes at the chosen rate (default: once per minute) —
 * which, as a side effect, makes the "x minutes ago" displays actually keep
 * up for the first time; before, they stood still until the next render.
 *
 * Server snapshot: the moment this module was loaded.
 * `useSyncExternalStore` uses it on the server AND in the hydrating first
 * client render, so both sides see the same value; after that the client
 * clock applies. For displays in days or minutes, the gap between module
 * start and first render is irrelevant.
 */
import { useSyncExternalStore } from "react";

type Listener = () => void;

const MODULE_EPOCH = Date.now();

const listeners = new Map<number, Set<Listener>>();
const timers = new Map<number, ReturnType<typeof setInterval>>();
const snapshots = new Map<number, number>();

function subscribeFor(intervalMs: number) {
  return (listener: Listener) => {
    let set = listeners.get(intervalMs);
    if (!set) {
      set = new Set();
      listeners.set(intervalMs, set);
    }
    set.add(listener);
    if (!timers.has(intervalMs)) {
      timers.set(
        intervalMs,
        setInterval(() => {
          snapshots.set(intervalMs, Date.now());
          for (const l of listeners.get(intervalMs) ?? []) l();
        }, intervalMs),
      );
    }
    return () => {
      set?.delete(listener);
      if (set && set.size === 0) {
        const t = timers.get(intervalMs);
        if (t) clearInterval(t);
        timers.delete(intervalMs);
        listeners.delete(intervalMs);
        snapshots.delete(intervalMs);
      }
    };
  };
}

function getSnapshotFor(intervalMs: number) {
  return () => {
    let v = snapshots.get(intervalMs);
    if (v === undefined) {
      v = Date.now();
      snapshots.set(intervalMs, v);
    }
    return v;
  };
}

function getServerSnapshot(): number {
  return MODULE_EPOCH;
}

const subscribers = new Map<number, ReturnType<typeof subscribeFor>>();
const getters = new Map<number, ReturnType<typeof getSnapshotFor>>();

/**
 * Current timestamp (ms since epoch), refreshed every `intervalMs`
 * milliseconds. Replacement for `Date.now()` during render.
 */
export function useNow(intervalMs = 60_000): number {
  let subscribe = subscribers.get(intervalMs);
  if (!subscribe) {
    subscribe = subscribeFor(intervalMs);
    subscribers.set(intervalMs, subscribe);
  }
  let getSnapshot = getters.get(intervalMs);
  if (!getSnapshot) {
    getSnapshot = getSnapshotFor(intervalMs);
    getters.set(intervalMs, getSnapshot);
  }
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

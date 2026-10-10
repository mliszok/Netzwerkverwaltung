import { useEffect, useLayoutEffect, useRef, useState } from 'react';
type Entry = { label: string; save?: () => Promise<unknown> | void };
const entries = new Map<symbol, Entry>();
const listeners = new Set<() => void>();
let version = 0;
let bypass = false;
let transition: (() => void) | undefined;
let scope: symbol | undefined;
const emit = () => {
  version++;
  listeners.forEach((fn) => fn());
};
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
export function requestLeave(action: () => void, owner?: symbol) {
  if (bypass || (owner ? !entries.has(owner) : !entries.size)) action();
  else {
    scope = owner;
    transition = action;
    emit();
  }
}
export function useUnsavedChanges(dirty: boolean, label: string, save?: Entry['save']) {
  const [id] = useState(() => Symbol(label));
  const latest = useRef(save);
  useLayoutEffect(() => {
    latest.current = save;
  }, [save]);
  const canSave = !!save;
  useEffect(() => {
    if (!dirty) return;
    const key = id;
    entries.set(key, { label, save: canSave ? () => latest.current?.() : undefined });
    emit();
    return () => {
      entries.delete(key);
      emit();
    };
  }, [dirty, label, canSave, id]);
  return id;
}

export const unsavedChanges = {
  entries,
  get activeEntries() { return scope ? new Map([...entries].filter(([key]) => key === scope)) : entries; },
  subscribe,
  getSnapshot: () => version,
  shouldBlock: () => entries.size > 0 && !bypass,
  get pending() {
    return !!transition;
  },
  cancel() {
    transition = undefined;
    scope = undefined;
    emit();
  },
  proceed() {
    const next = transition;
    transition = undefined;
    scope = undefined;
    emit();
    bypass = true;
    try {
      next?.();
    } finally {
      queueMicrotask(() => {
        bypass = false;
      });
    }
  },
};

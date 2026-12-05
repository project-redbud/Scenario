import { useSyncExternalStore } from 'react';
import { fetchLore } from './api';
import type { LoreEntry } from '../types';

/**
 * 设定集条目的轻量外部 store：
 * 侧栏和正文页共用同一份数据，创建 / 删除 / 同步后调 refreshLore(true) 即可同步两边。
 */

export interface LoreState {
  entries: LoreEntry[];
  loading: boolean;
  loaded: boolean;
  error: string;
}

let snapshot: LoreState = { entries: [], loading: false, loaded: false, error: '' };
const listeners = new Set<() => void>();
let inflight: Promise<void> | null = null;

function emit() {
  for (const listener of listeners) listener();
}

function setState(patch: Partial<LoreState>) {
  snapshot = { ...snapshot, ...patch };
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot() {
  return snapshot;
}

export function useLoreStore(): LoreState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function refreshLore(force = false): Promise<void> {
  if (inflight) return inflight;
  if (snapshot.loaded && !force) return Promise.resolve();
  inflight = (async () => {
    setState({ loading: true, error: '' });
    try {
      const data = await fetchLore();
      setState({ entries: data.entries, loading: false, loaded: true });
    } catch (err) {
      setState({
        loading: false,
        error: err instanceof Error ? err.message : '读取设定集失败',
      });
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

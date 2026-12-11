import { useCallback, useEffect, useState } from 'react';
import type { Route } from '../types';

export function parseHash(): Route {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const [rawPath, rawQuery = ''] = raw.split('?');
  const focus = new URLSearchParams(rawQuery).get('line') || undefined;
  const parts = rawPath.split('/').filter(Boolean).map((part) => decodeURIComponent(part));
  const [head, id, sub, sceneId, beatId] = parts;

  if (head === 'site' && id) return { name: 'site', siteId: id };
  if (head === 'project' && id) {
    return sub === 'characters'
      ? { name: 'project', projectId: id, view: 'characters' }
      : { name: 'project', projectId: id };
  }
  if (head === 'trash') return { name: 'trash' };
  if (head === 'lore') return { name: 'lore', entryId: id };
  if (head === 'script' && id) {
    if (sub === 'scene' && sceneId) {
      return { name: 'script', scriptId: id, view: 'scene', sceneId, beatId, focus };
    }
    if (sub === 'characters') {
      return { name: 'script', scriptId: id, view: 'characters' };
    }
    if (sub === 'print') {
      return { name: 'script', scriptId: id, view: 'print' };
    }
    return { name: 'script', scriptId: id, view: 'overview' };
  }
  return { name: 'sites' };
}

export const href = {
  sites: () => '#/',
  trash: () => '#/trash',
  site: (siteId: string) => `#/site/${encodeURIComponent(siteId)}`,
  project: (projectId: string) => `#/project/${encodeURIComponent(projectId)}`,
  projectCharacters: (projectId: string) =>
    `#/project/${encodeURIComponent(projectId)}/characters`,
  script: (scriptId: string) => `#/script/${encodeURIComponent(scriptId)}`,
  scene: (scriptId: string, sceneId: string, beatId?: string, lineId?: string) =>
    `#/script/${encodeURIComponent(scriptId)}/scene/${encodeURIComponent(sceneId)}${
      beatId ? `/${encodeURIComponent(beatId)}` : ''
    }${lineId ? `?line=${encodeURIComponent(lineId)}` : ''}`,
  characters: (scriptId: string) => `#/script/${encodeURIComponent(scriptId)}/characters`,
  print: (scriptId: string) => `#/script/${encodeURIComponent(scriptId)}/print`,
  lore: (entryId?: string) =>
    entryId ? `#/lore/${encodeURIComponent(entryId)}` : '#/lore',
};

export function navigate(path: string): void {
  const target = path.startsWith('#') ? path : `#${path}`;
  if (window.location.hash === target) return;
  window.location.hash = target;
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash());
  useEffect(() => {
    const onChange = () => setRoute(parseHash());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

export type Theme = 'light' | 'dark';

export function useTheme(): { theme: Theme; toggle: () => void } {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      return localStorage.getItem('scenario:theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.classList.toggle('light', theme === 'light');
    try {
      localStorage.setItem('scenario:theme', theme);
    } catch {
      /* ignore */
    }
  }, [theme]);

  return { theme, toggle: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')) };
}

export type ReadingScale = 'compact' | 'normal' | 'large';

const SCALE_ORDER: ReadingScale[] = ['compact', 'normal', 'large'];

export function useReadingScale(): { scale: ReadingScale; cycle: () => void } {
  const [scale, setScale] = useState<ReadingScale>(() => {
    try {
      const stored = localStorage.getItem('scenario:scale');
      if (stored === 'compact' || stored === 'normal' || stored === 'large') return stored;
    } catch {
      /* ignore */
    }
    return 'normal';
  });

  useEffect(() => {
    document.documentElement.dataset.reading = scale;
    try {
      localStorage.setItem('scenario:scale', scale);
    } catch {
      /* ignore */
    }
  }, [scale]);

  return {
    scale,
    cycle: () =>
      setScale((current) => SCALE_ORDER[(SCALE_ORDER.indexOf(current) + 1) % SCALE_ORDER.length]),
  };
}

export function useScrollSpy(ids: string[], offset = 120): string {
  const [active, setActive] = useState(ids[0] || '');
  const key = ids.join('|');

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      let current = ids[0] || '';
      for (const id of ids) {
        const el = document.getElementById(id);
        if (!el) continue;
        if (el.getBoundingClientRect().top - offset <= 0) current = id;
      }
      // 滚到底时，最后几节可能永远到不了顶部，直接把最后一项判为当前
      const doc = document.documentElement;
      if (window.innerHeight + window.scrollY >= doc.scrollHeight - 4) {
        current = ids[ids.length - 1] || current;
      }
      setActive((prev) => (prev === current ? prev : current));
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, offset]);

  return active;
}

export function useIsMobile(query = '(max-width: 1023px)'): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

export function useDebounced<T>(value: T, delay = 200): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

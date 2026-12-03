import { useCallback, useEffect, useMemo, useState } from 'react';
import type { MotionPattern } from '../types/motion';
import { readSettings, type CardSettings } from '../utils/cardSettings';

const STORAGE_KEY = 'katakata_motion_favorites_v1';
type Favorites = Record<string, CardSettings | null>;

function readFavorites(patterns: readonly MotionPattern[]): Favorites {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    // The first version stored only an array of pattern IDs.
    const entries = Array.isArray(raw) ? raw.map(id => [id, null]) : Object.entries(raw);
    const result: Favorites = {};
    for (const [id, value] of entries) {
      const pattern = patterns.find(item => item.id === id);
      if (pattern) result[id] = value && typeof value === 'object' ? readSettings(pattern, value) : null;
    }
    return result;
  } catch { return {}; }
}

export function useFavorites(patterns: readonly MotionPattern[]) {
  const [saved, setSaved] = useState(() => readFavorites(patterns));
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(saved)); }
    catch { /* The current session still works without local storage. */ }
  }, [saved]);
  const favoriteSet = useMemo(() => new Set(Object.keys(saved)), [saved]);
  const toggleFavorite = useCallback((id: string, settings: CardSettings) => {
    setSaved(prev => {
      const next = { ...prev };
      if (Object.prototype.hasOwnProperty.call(next, id)) delete next[id];
      else next[id] = settings;
      return next;
    });
  }, []);
  const updateFavorite = useCallback((id: string, settings: CardSettings) => {
    setSaved(prev => Object.prototype.hasOwnProperty.call(prev, id) ? { ...prev, [id]: settings } : prev);
  }, []);
  return { saved, favoriteSet, favoriteCount: favoriteSet.size, toggleFavorite, updateFavorite };
}

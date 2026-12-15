/** The local tournament lives on the device, one at a time. */
import type { Tournament } from '../engine/tournament';

const KEY = 'dhayam.tournament';

export function loadTour(): Tournament | null {
  try {
    const t = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Tournament | null;
    return t && t.v === 1 && Array.isArray(t.matches) ? t : null;
  } catch {
    return null;
  }
}
export function saveTour(t: Tournament) {
  try {
    localStorage.setItem(KEY, JSON.stringify(t));
  } catch {
    /* ignore */
  }
}
export function clearTour() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

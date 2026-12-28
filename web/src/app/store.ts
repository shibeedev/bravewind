/**
 * What this browser remembers. A second window opened with ?player=2 keeps its own wallet and seat,
 * so one person can try a match against themselves.
 */
const who = new URLSearchParams(location.search).get('player')?.replace(/\W/g, '').slice(0, 12) ?? '';
export const PROFILE = who ? `arena-${who}` : 'arena';
export const isSecondPlayer = who !== '';

export function remember<T>(key: string, value: T | null) {
  try {
    if (value === null) localStorage.removeItem(`${PROFILE}:${key}`);
    else localStorage.setItem(`${PROFILE}:${key}`, JSON.stringify(value));
  } catch {
    // Private windows may refuse storage. The game still works, it just forgets.
  }
}

export function recall<T>(key: string): T | null {
  try {
    const text = localStorage.getItem(`${PROFILE}:${key}`);
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    return null;
  }
}

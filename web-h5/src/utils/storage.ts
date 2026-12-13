import type { PersistedSessionSnapshot } from '../types/contract';

export const STORAGE_KEY = 'rider_recruit_h5_session_v1';
export const CHANNEL_KEY = 'rider_recruit_h5_channel_v1';

export function loadSnapshot(): PersistedSessionSnapshot | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedSessionSnapshot;
    if (!parsed.session_id || !parsed.session_token || !parsed.candidate) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveSnapshot(snapshot: PersistedSessionSnapshot): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors in restricted WebViews
  }
}

export function saveChannel(channel: string): void {
  try {
    window.localStorage.setItem(CHANNEL_KEY, channel);
  } catch {
    // ignore
  }
}

export function loadChannel(): string | null {
  try {
    return window.localStorage.getItem(CHANNEL_KEY);
  } catch {
    return null;
  }
}

export function clearAllClientData(): void {
  try {
    window.localStorage.clear();
  } catch {
    // ignore
  }
  try {
    window.sessionStorage.clear();
  } catch {
    // ignore
  }
}

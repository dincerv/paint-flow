/**
 * Key-value persistence behind an interface. The browser build uses localStorage;
 * M4 swaps in Capacitor Preferences on device. Tests use MemoryStore.
 */
export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export class LocalStorageStore implements KeyValueStore {
  constructor(private prefix = 'paintflow:') {}

  async get(key: string): Promise<string | null> {
    try {
      return localStorage.getItem(this.prefix + key);
    } catch {
      return null; // private mode / storage disabled: play without saving
    }
  }

  async set(key: string, value: string): Promise<void> {
    try {
      localStorage.setItem(this.prefix + key, value);
    } catch {
      /* ignore */
    }
  }
}

export class MemoryStore implements KeyValueStore {
  private data = new Map<string, string>();

  async get(key: string): Promise<string | null> {
    return this.data.get(key) ?? null;
  }

  async set(key: string, value: string): Promise<void> {
    this.data.set(key, value);
  }
}

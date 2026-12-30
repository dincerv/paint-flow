import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';

/**
 * Key-value persistence behind an interface. The browser uses localStorage, the phone app the
 * phone's own settings storage. Tests use MemoryStore.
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

/** In the phone app. The system may clear a web view's localStorage when space runs low, but not this. */
export class PreferencesStore implements KeyValueStore {
  async get(key: string): Promise<string | null> {
    try {
      return (await Preferences.get({ key })).value;
    } catch {
      return null;
    }
  }

  async set(key: string, value: string): Promise<void> {
    try {
      await Preferences.set({ key, value });
    } catch {
      /* ignore */
    }
  }
}

/** The store that lasts on this device. */
export const deviceStore = (): KeyValueStore => (Capacitor.isNativePlatform() ? new PreferencesStore() : new LocalStorageStore());

export class MemoryStore implements KeyValueStore {
  private data = new Map<string, string>();

  async get(key: string): Promise<string | null> {
    return this.data.get(key) ?? null;
  }

  async set(key: string, value: string): Promise<void> {
    this.data.set(key, value);
  }
}

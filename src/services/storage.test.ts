import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deviceStore, LocalStorageStore, PreferencesStore } from './storage';

vi.mock('@capacitor/preferences', () => ({ Preferences: { get: vi.fn(), set: vi.fn() } }));

afterEach(() => vi.restoreAllMocks());

describe('storage', () => {
  it('uses the browser storage in a browser and the phone settings in the app', () => {
    expect(deviceStore()).toBeInstanceOf(LocalStorageStore);
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    expect(deviceStore()).toBeInstanceOf(PreferencesStore);
  });

  it('gives back what the phone has kept', async () => {
    vi.mocked(Preferences.get).mockResolvedValue({ value: 'off' });
    expect(await new PreferencesStore().get('sound')).toBe('off');
    await new PreferencesStore().set('sound', 'on');
    expect(Preferences.set).toHaveBeenCalledWith({ key: 'sound', value: 'on' });
  });

  it('lets the game go on when the phone refuses', async () => {
    vi.mocked(Preferences.get).mockRejectedValue(new Error('no'));
    vi.mocked(Preferences.set).mockRejectedValue(new Error('no'));
    expect(await new PreferencesStore().get('progress')).toBeNull();
    await new PreferencesStore().set('progress', '{}');
  });
});

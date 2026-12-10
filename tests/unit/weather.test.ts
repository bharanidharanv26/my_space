import { afterEach, expect, it, vi } from 'vitest';
import { weather } from '../../electron/services/weather';
import { defaultSettings } from '../../shared/defaults';
import type { SpaceDatabase } from '../../electron/database';
afterEach(() => vi.unstubAllGlobals());
it('does not request a forecast before a provider is configured', async () => {
  const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
  await expect(weather({ settings: () => defaultSettings } as SpaceDatabase)).rejects.toThrow('Configure weather');
  expect(fetch).not.toHaveBeenCalled();
});
it('turns a network failure into an actionable offline message', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('No network')));
  const settings = { ...defaultSettings, weather: { ...defaultSettings.weather, enabled: true, provider: 'open-meteo' as const } };
  await expect(weather({ settings: () => settings } as SpaceDatabase)).rejects.toThrow('Everything else is ready offline');
});
it('validates and maps a successful Open-Meteo response', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ current: { temperature_2m: 18.4, wind_speed_10m: 12.1, weather_code: 2, time: '2026-12-10T17:00' } }), { status: 200 })));
  const settings = { ...defaultSettings, weather: { ...defaultSettings.weather, enabled: true, provider: 'open-meteo' as const, latitude: 48.8566, longitude: 2.3522 } };
  await expect(weather({ settings: () => settings } as SpaceDatabase)).resolves.toEqual({ temperature: 18.4, wind: 12.1, code: 2, time: '2026-12-10T17:00' });
});

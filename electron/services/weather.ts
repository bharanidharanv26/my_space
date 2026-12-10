import type { SpaceDatabase } from '../database';
import type { Weather } from '../../shared/types';
let cache: { key: string; time: number; value: Weather } | null = null;
export async function weather(db: SpaceDatabase): Promise<Weather> {
  const config = db.settings().weather;
  if (!config.enabled || config.provider !== 'open-meteo') throw new Error('Configure weather in Settings to get a forecast.');
  const key = `${config.latitude},${config.longitude}`;
  if (cache?.key === key && Date.now() - cache.time < 5 * 60000) return cache.value;
  try {
    const url = new URL('https://api.open-meteo.com/v1/forecast');
    url.search = new URLSearchParams({ latitude: String(config.latitude), longitude: String(config.longitude), current: 'temperature_2m,weather_code,wind_speed_10m', timezone: 'auto' }).toString();
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('Provider unavailable');
    const data = await response.json() as { current?: { temperature_2m: number; wind_speed_10m: number; weather_code: number; time: string } };
    if (!data.current || !Number.isFinite(data.current.temperature_2m) || !Number.isFinite(data.current.wind_speed_10m)) throw new Error('Invalid weather response');
    const value = { temperature: data.current.temperature_2m, wind: data.current.wind_speed_10m, code: data.current.weather_code, time: data.current.time };
    cache = { key, time: Date.now(), value }; return value;
  } catch { throw new Error('Weather is unavailable. Check your internet connection and try again. Everything else is ready offline.'); }
}

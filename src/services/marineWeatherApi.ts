import type { MarineWeatherDaily } from '../types/maritime';
import { JEJU_SEA_ZONES } from '../data/jejuPorts';

export interface MarineForecastNow {
  zoneId: string;
  zoneName: string;
  time: string;
  waveHeight: number;
  windSpeed: number;
  windGusts: number;
  isAdvisoryLevel: boolean;
}

/**
 * Fetches REAL Jeju sea zone daily wave height & wind speed from Open-Meteo (free, no API key required).
 */
export async function fetchOpenMeteoDailyWeather(
  zoneCode: string,
  startDate: string,
  endDate: string,
): Promise<MarineWeatherDaily[]> {
  const zone = JEJU_SEA_ZONES.find((z) => z.code === zoneCode) || JEJU_SEA_ZONES[0];

  const marineUrl =
    `https://marine-api.open-meteo.com/v1/marine?latitude=${zone.lat}&longitude=${zone.lon}` +
    `&daily=wave_height_max&timezone=Asia%2FSeoul&start_date=${startDate}&end_date=${endDate}`;

  const windUrl =
    `https://archive-api.open-meteo.com/v1/archive?latitude=${zone.lat}&longitude=${zone.lon}` +
    `&daily=wind_speed_10m_max,wind_gusts_10m_max&wind_speed_unit=ms&timezone=Asia%2FSeoul&start_date=${startDate}&end_date=${endDate}`;

  const [marineRes, windRes] = await Promise.all([
    fetch(marineUrl),
    fetch(windUrl),
  ]);

  if (!marineRes.ok) {
    throw new Error(`해양파고 API 오류 (HTTP ${marineRes.status})`);
  }

  const marineJson = (await marineRes.json()) as {
    daily?: { time?: string[]; wave_height_max?: Array<number | null> };
  };

  const windMap = new Map<string, { ws: number; wg: number }>();
  if (windRes.ok) {
    const windJson = (await windRes.json()) as {
      daily?: {
        time?: string[];
        wind_speed_10m_max?: Array<number | null>;
        wind_gusts_10m_max?: Array<number | null>;
      };
    };
    const wDates = windJson.daily?.time || [];
    const wSpeeds = windJson.daily?.wind_speed_10m_max || [];
    const wGusts = windJson.daily?.wind_gusts_10m_max || [];
    for (let i = 0; i < wDates.length; i++) {
      windMap.set(wDates[i], {
        ws: Number((wSpeeds[i] ?? 0).toFixed(2)),
        wg: Number((wGusts[i] ?? 0).toFixed(2)),
      });
    }
  }

  const dates = marineJson.daily?.time || [];
  const waves = marineJson.daily?.wave_height_max || [];

  return dates.map((date, idx) => {
    const w = windMap.get(date);
    return {
      date,
      zoneId: zone.code,
      zoneName: zone.seaZoneName,
      waveHeightMax: Number((waves[idx] ?? 0).toFixed(2)),
      windSpeedMax: w?.ws ?? 0,
      windGustsMax: w?.wg ?? 0,
    };
  });
}

/**
 * Fetches current/upcoming 24h real-time marine conditions for Jeju zones via Open-Meteo Forecast API.
 */
export async function fetchLiveJejuSeaConditions(
  waveThreshold = 2.0,
  windThreshold = 14.0,
): Promise<MarineForecastNow[]> {
  const targetZones = JEJU_SEA_ZONES.slice(0, 5);
  const results = await Promise.all(
    targetZones.map(async (zone): Promise<MarineForecastNow> => {
      const [mRes, wRes] = await Promise.all([
        fetch(
          `https://marine-api.open-meteo.com/v1/marine?latitude=${zone.lat}&longitude=${zone.lon}&current=wave_height&timezone=Asia%2FSeoul`,
        ),
        fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${zone.lat}&longitude=${zone.lon}&current=wind_speed_10m,wind_gusts_10m&wind_speed_unit=ms&timezone=Asia%2FSeoul`,
        ),
      ]);
      const mData = mRes.ok
        ? ((await mRes.json()) as { current?: { time?: string; wave_height?: number } })
        : {};
      const wData = wRes.ok
        ? ((await wRes.json()) as {
            current?: { time?: string; wind_speed_10m?: number; wind_gusts_10m?: number };
          })
        : {};

      const waveHeight = Number((mData.current?.wave_height ?? 0).toFixed(2));
      const windSpeed = Number((wData.current?.wind_speed_10m ?? 0).toFixed(1));
      const windGusts = Number((wData.current?.wind_gusts_10m ?? 0).toFixed(1));

      return {
        zoneId: zone.code,
        zoneName: zone.seaZoneName,
        time: mData.current?.time || wData.current?.time || '',
        waveHeight,
        windSpeed,
        windGusts,
        isAdvisoryLevel: waveHeight >= waveThreshold || windSpeed >= windThreshold,
      };
    }),
  );

  return results;
}

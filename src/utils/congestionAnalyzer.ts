import type { VesselVoyageRecord } from '../types/maritime';

export const DAY_LABELS_KR = ['월', '화', '수', '목', '금', '토', '일'] as const;

export interface SlotCongestionDetail {
  dayIndex: number;
  dayLabel: string;
  hour: number;
  count: number;
  volume: number;
}

export interface ExtendedCongestionMatrix {
  matrix: number[][];        // [7][24] vessel counts
  volumeMatrix: number[][];  // [7][24] cargo volume (R/T)
  cellTopVessels: string[][][];
  cellTopBerths: string[][][];
  peakSlots: SlotCongestionDetail[];
  volumePeakSlots: SlotCongestionDetail[];
  hourlyTotals: number[];
  hourlyVolumes: number[];
  dayTotals: number[];
  dayVolumes: number[];
  berthRanking: Array<{ berth: string; port: string; count: number; volume: number; sharePct: number }>;
  totalEvents: number;
  totalVolume: number;
}

export function extractKstDayAndHour(iso: string): { dayIndex: number; hour: number } | null {
  if (!iso || iso.length < 13) return null;
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2})/);
  if (!match) {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return null;
    const jsDay = dt.getDay();
    return { dayIndex: (jsDay + 6) % 7, hour: dt.getHours() };
  }
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const utcDate = new Date(Date.UTC(year, month, day));
  const jsDay = utcDate.getUTCDay();
  return { dayIndex: (jsDay + 6) % 7, hour: Math.min(23, Math.max(0, hour)) };
}

export function buildCongestionMatrix(
  voyages: VesselVoyageRecord[],
  eventMode: 'arrival' | 'departure' | 'both' = 'arrival',
): ExtendedCongestionMatrix {
  const matrix: number[][] = Array.from({ length: 7 }, () => Array(24).fill(0));
  const volumeMatrix: number[][] = Array.from({ length: 7 }, () => Array(24).fill(0));
  const cellVesselCounts: Map<string, number>[][] = Array.from({ length: 7 }, () =>
    Array.from({ length: 24 }, () => new Map<string, number>()),
  );
  const cellBerthCounts: Map<string, number>[][] = Array.from({ length: 7 }, () =>
    Array.from({ length: 24 }, () => new Map<string, number>()),
  );

  const hourlyTotals = Array(24).fill(0);
  const hourlyVolumes = Array(24).fill(0);
  const dayTotals = Array(7).fill(0);
  const dayVolumes = Array(7).fill(0);
  const berthMap = new Map<string, { berth: string; port: string; count: number; volume: number }>();

  let totalEvents = 0;
  let totalVolume = 0;

  const recordSlot = (iso: string, v: VesselVoyageRecord, addVolume: boolean) => {
    const parsed = extractKstDayAndHour(iso);
    if (!parsed) return;
    const vol = addVolume ? Math.round(v.cargoVolume || 0) : 0;

    matrix[parsed.dayIndex][parsed.hour] += 1;
    volumeMatrix[parsed.dayIndex][parsed.hour] += vol;
    hourlyTotals[parsed.hour] += 1;
    hourlyVolumes[parsed.hour] += vol;
    dayTotals[parsed.dayIndex] += 1;
    dayVolumes[parsed.dayIndex] += vol;
    totalEvents += 1;
    totalVolume += vol;

    const cMap = cellVesselCounts[parsed.dayIndex][parsed.hour];
    cMap.set(v.vsslNm, (cMap.get(v.vsslNm) || 0) + 1);
    if (v.berth) {
      const bMap = cellBerthCounts[parsed.dayIndex][parsed.hour];
      bMap.set(v.berth, (bMap.get(v.berth) || 0) + 1);
    }
  };

  for (const v of voyages) {
    if ((eventMode === 'arrival' || eventMode === 'both') && v.aprtfEtryptDt) {
      recordSlot(v.aprtfEtryptDt, v, true);
    }
    if ((eventMode === 'departure' || eventMode === 'both') && v.tkoffDt) {
      recordSlot(v.tkoffDt, v, eventMode === 'departure');
    }

    if (v.berth) {
      const key = `${v.prtAgNm}::${v.berth}`;
      const existing = berthMap.get(key);
      if (existing) {
        existing.count += 1;
        existing.volume += Math.round(v.cargoVolume || 0);
      } else {
        berthMap.set(key, {
          berth: v.berth,
          port: v.prtAgNm,
          count: 1,
          volume: Math.round(v.cargoVolume || 0),
        });
      }
    }
  }

  const cellTopVessels: string[][][] = cellVesselCounts.map((dayRow) =>
    dayRow.map((m) =>
      Array.from(m.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([name, cnt]) => (cnt > 1 ? `${name}(${cnt})` : name)),
    ),
  );

  const cellTopBerths: string[][][] = cellBerthCounts.map((dayRow) =>
    dayRow.map((m) =>
      Array.from(m.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([name, cnt]) => (cnt > 1 ? `${name}(${cnt})` : name)),
    ),
  );

  const slots: SlotCongestionDetail[] = [];
  for (let d = 0; d < 7; d++) {
    for (let h = 0; h < 24; h++) {
      if (matrix[d][h] > 0 || volumeMatrix[d][h] > 0) {
        slots.push({
          dayIndex: d,
          dayLabel: DAY_LABELS_KR[d],
          hour: h,
          count: matrix[d][h],
          volume: volumeMatrix[d][h],
        });
      }
    }
  }

  const peakSlots = [...slots].sort((a, b) => b.count - a.count || b.volume - a.volume).slice(0, 5);
  const volumePeakSlots = [...slots]
    .sort((a, b) => b.volume - a.volume || b.count - a.count)
    .slice(0, 5);

  const berthTotal = Array.from(berthMap.values()).reduce((s, b) => s + b.count, 0) || 1;
  const berthRanking = Array.from(berthMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 12)
    .map((b) => ({
      ...b,
      sharePct: Math.round((b.count / berthTotal) * 1000) / 10,
    }));

  return {
    matrix,
    volumeMatrix,
    cellTopVessels,
    cellTopBerths,
    peakSlots,
    volumePeakSlots,
    hourlyTotals,
    hourlyVolumes,
    dayTotals,
    dayVolumes,
    berthRanking,
    totalEvents,
    totalVolume,
  };
}

import type { FilterState, VesselProfile, VesselVoyageRecord } from '../types/maritime';

export function extractDateOnly(iso: string): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

export function extractYearMonth(iso: string): string {
  if (!iso) return '';
  return iso.slice(0, 7);
}

export function filterVoyages(
  voyages: VesselVoyageRecord[],
  filters: FilterState,
): VesselVoyageRecord[] {
  const query = filters.search.trim().toLowerCase();

  return voyages.filter((v) => {
    if (filters.port !== 'ALL' && v.prtAgNm !== filters.port) return false;

    if (filters.vesselScope === 'cargo' && !v.isCargoVessel) return false;
    if (filters.vesselScope === 'non-cargo' && v.isCargoVessel) return false;

    if (filters.vesselType !== 'ALL' && v.vsslKndNm !== filters.vesselType) return false;

    const dt = extractDateOnly(v.aprtfEtryptDt || v.tkoffDt);
    if (filters.startDate && dt && dt < filters.startDate) return false;
    if (filters.endDate && dt && dt > filters.endDate) return false;

    if (query) {
      const hay = [
        v.vsslNm,
        v.clsgn,
        v.vsslKndNm,
        v.harborEntrpsNm,
        v.berth,
        v.primaryCargoItem,
        v.counterPort,
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(query)) return false;
    }

    return true;
  });
}

function mapToSortedCounts(map: Map<string, number>): Array<{ name: string; count: number }> {
  return Array.from(map.entries())
    .filter(([name]) => Boolean(name))
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);
}

export function buildVesselProfiles(voyages: VesselVoyageRecord[]): VesselProfile[] {
  const groups = new Map<string, VesselVoyageRecord[]>();

  for (const v of voyages) {
    const key = (v.clsgn || v.vsslNm || v.id).trim().toUpperCase();
    const list = groups.get(key);
    if (list) list.push(v);
    else groups.set(key, [v]);
  }

  const profiles: VesselProfile[] = [];

  for (const [, list] of groups.entries()) {
    const sorted = [...list].sort((a, b) =>
      (b.aprtfEtryptDt || b.tkoffDt).localeCompare(a.aprtfEtryptDt || a.tkoffDt),
    );
    const latest = sorted[0];

    const portMap = new Map<string, number>();
    const berthMap = new Map<string, number>();
    const counterPortMap = new Map<string, number>();
    const itemVolumeMap = new Map<string, number>();
    const monthlyMap = new Map<string, { count: number; cargoVolume: number }>();

    let staySum = 0;
    let stayCount = 0;
    let totalCargoVolume = 0;
    let totalTeu = 0;

    for (const v of sorted) {
      portMap.set(v.prtAgNm, (portMap.get(v.prtAgNm) || 0) + 1);
      if (v.berth) berthMap.set(v.berth, (berthMap.get(v.berth) || 0) + 1);
      if (v.counterPort) {
        counterPortMap.set(v.counterPort, (counterPortMap.get(v.counterPort) || 0) + 1);
      }

      if (v.stayHours !== null && Number.isFinite(v.stayHours)) {
        staySum += v.stayHours;
        stayCount += 1;
      }

      totalCargoVolume += v.cargoVolume;
      totalTeu += v.teu || 0;

      if (v.cargoRecords.length > 0) {
        for (const cr of v.cargoRecords) {
          const itemName = cr.frghtPrdlstNm || cr.frghtDetailNm || '미기재';
          itemVolumeMap.set(itemName, (itemVolumeMap.get(itemName) || 0) + cr.cychgTon);
        }
      } else if (v.primaryCargoItem && v.cargoVolume > 0) {
        itemVolumeMap.set(
          v.primaryCargoItem,
          (itemVolumeMap.get(v.primaryCargoItem) || 0) + v.cargoVolume,
        );
      }

      const ym = extractYearMonth(v.aprtfEtryptDt || v.tkoffDt);
      if (ym) {
        const prev = monthlyMap.get(ym) || { count: 0, cargoVolume: 0 };
        monthlyMap.set(ym, {
          count: prev.count + 1,
          cargoVolume: Math.round((prev.cargoVolume + v.cargoVolume) * 100) / 100,
        });
      }
    }

    const ports = mapToSortedCounts(portMap);
    const berths = mapToSortedCounts(berthMap);
    const counterPorts = mapToSortedCounts(counterPortMap);
    const cargoItems = Array.from(itemVolumeMap.entries())
      .map(([name, volume]) => ({ name, volume: Math.round(volume * 100) / 100 }))
      .sort((a, b) => b.volume - a.volume);

    const monthlyCalls = Array.from(monthlyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([ym, stats]) => ({ ym, ...stats }));

    profiles.push({
      clsgn: latest.clsgn,
      vsslNm: latest.vsslNm,
      vsslKndNm: latest.vsslKndNm,
      vsslGrtg: latest.vsslGrtg,
      vsslNltyNm: latest.vsslNltyNm,
      harborEntrpsNm: latest.harborEntrpsNm,
      isCargoVessel: sorted.some((v) => v.isCargoVessel),
      callCount: sorted.length,
      ports,
      primaryPort: ports[0]?.name || '미기재',
      berths,
      primaryBerth: berths[0]?.name || '미기재',
      counterPorts,
      avgStayHours: stayCount > 0 ? Math.round((staySum / stayCount) * 10) / 10 : null,
      totalCargoVolume: Math.round(totalCargoVolume * 100) / 100,
      avgCargoVolume:
        sorted.length > 0 ? Math.round((totalCargoVolume / sorted.length) * 10) / 10 : 0,
      totalTeu: Math.round(totalTeu * 10) / 10,
      cargoItems,
      primaryCargoItem: cargoItems[0]?.name || '신고내역 없음',
      monthlyCalls,
      lastArrivalDt: latest.aprtfEtryptDt || latest.tkoffDt,
      voyages: sorted,
    });
  }

  return profiles.sort((a, b) => b.callCount - a.callCount || b.totalCargoVolume - a.totalCargoVolume);
}

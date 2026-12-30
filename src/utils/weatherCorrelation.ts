import * as XLSX from 'xlsx';
import type {
  AnomalyItem,
  CargoMonthlyStat,
  HarborMonthlyStat,
  MarineWeatherDaily,
  VesselProfile,
  VesselVoyageRecord,
  WeatherRushEvent,
} from '../types/maritime';
import { extractDateOnly } from './vesselProfiler';

export interface DailyTimelinePoint {
  date: string;
  vesselCalls: number;
  cargoVesselCalls: number;
  cargoVolume: number;
  totalGt: number;
  waveHeightMax: number;
  windSpeedMax: number;
  windGustsMax: number;
  isBadWeather: boolean;
  isPostStormRushDay: boolean;
}

export function buildWeatherCargoTimeline(
  voyages: VesselVoyageRecord[],
  weatherDaily: MarineWeatherDaily[],
  zoneId: string,
  waveThreshold: number,
  windThreshold: number,
): {
  timeline: DailyTimelinePoint[];
  rushEvents: WeatherRushEvent[];
  rushDates: Set<string>;
  badWeatherDates: Set<string>;
  normalAvgCalls: number;
  badWeatherAvgCalls: number;
} {
  // Choose weather series for selected zone (or max across zones when ALL)
  const weatherByDate = new Map<string, { wave: number; wind: number; gust: number }>();
  for (const w of weatherDaily) {
    if (zoneId !== 'ALL' && w.zoneId !== zoneId) continue;
    const prev = weatherByDate.get(w.date);
    if (!prev) {
      weatherByDate.set(w.date, {
        wave: w.waveHeightMax,
        wind: w.windSpeedMax,
        gust: w.windGustsMax,
      });
    } else {
      weatherByDate.set(w.date, {
        wave: Math.max(prev.wave, w.waveHeightMax),
        wind: Math.max(prev.wind, w.windSpeedMax),
        gust: Math.max(prev.gust, w.windGustsMax),
      });
    }
  }

  const voyagesByDate = new Map<
    string,
    { calls: number; cargoCalls: number; cargoVolume: number; gt: number }
  >();
  for (const v of voyages) {
    const dt = extractDateOnly(v.aprtfEtryptDt || v.tkoffDt);
    if (!dt) continue;
    const prev = voyagesByDate.get(dt) || { calls: 0, cargoCalls: 0, cargoVolume: 0, gt: 0 };
    prev.calls += 1;
    if (v.isCargoVessel) prev.cargoCalls += 1;
    prev.cargoVolume += v.cargoVolume;
    prev.gt += v.vsslGrtg;
    voyagesByDate.set(dt, prev);
  }

  const allDates = Array.from(
    new Set([...weatherByDate.keys(), ...voyagesByDate.keys()]),
  ).sort();

  const timeline: DailyTimelinePoint[] = allDates.map((date) => {
    const w = weatherByDate.get(date) || { wave: 0, wind: 0, gust: 0 };
    const v = voyagesByDate.get(date) || { calls: 0, cargoCalls: 0, cargoVolume: 0, gt: 0 };
    const isBadWeather = w.wave >= waveThreshold || w.wind >= windThreshold;

    return {
      date,
      vesselCalls: v.calls,
      cargoVesselCalls: v.cargoCalls,
      cargoVolume: Math.round(v.cargoVolume * 10) / 10,
      totalGt: Math.round(v.gt),
      waveHeightMax: w.wave,
      windSpeedMax: w.wind,
      windGustsMax: w.gust,
      isBadWeather,
      isPostStormRushDay: false,
    };
  });

  // Compute normal vs bad-weather daily average calls
  const badDays = timeline.filter((t) => t.isBadWeather);
  const normalDays = timeline.filter((t) => !t.isBadWeather);

  const normalAvgCalls =
    normalDays.length > 0
      ? Math.round(
          (normalDays.reduce((s, d) => s + d.vesselCalls, 0) / normalDays.length) * 10,
        ) / 10
      : 0;
  const badWeatherAvgCalls =
    badDays.length > 0
      ? Math.round(
          (badDays.reduce((s, d) => s + d.vesselCalls, 0) / badDays.length) * 10,
        ) / 10
      : 0;

  // Detect contiguous bad-weather spells and analyze 2-day post-clearing window (48h rush)
  const rushEvents: WeatherRushEvent[] = [];
  const rushDates = new Set<string>();
  const badWeatherDates = new Set<string>();

  let i = 0;
  while (i < timeline.length) {
    if (!timeline[i].isBadWeather) {
      i++;
      continue;
    }
    const startIdx = i;
    while (i < timeline.length && timeline[i].isBadWeather) {
      badWeatherDates.add(timeline[i].date);
      i++;
    }
    const endIdx = i - 1;
    const spell = timeline.slice(startIdx, endIdx + 1);
    const maxWave = Math.max(...spell.map((s) => s.waveHeightMax));
    const maxWind = Math.max(...spell.map((s) => s.windSpeedMax));
    const duringAvg =
      Math.round((spell.reduce((s, d) => s + d.vesselCalls, 0) / spell.length) * 10) / 10;

    // Next 2 non-bad-weather days immediately following clearing
    const rushWindow = timeline
      .slice(endIdx + 1, endIdx + 3)
      .filter((d) => !d.isBadWeather);

    if (rushWindow.length > 0) {
      for (const rw of rushWindow) {
        rw.isPostStormRushDay = true;
        rushDates.add(rw.date);
      }
      const rushAvg =
        Math.round(
          (rushWindow.reduce((s, d) => s + d.vesselCalls, 0) / rushWindow.length) * 10,
        ) / 10;
      const rushCargo = Math.round(
        rushWindow.reduce((s, d) => s + d.cargoVolume, 0) * 10,
      ) / 10;

      rushEvents.push({
        id: `storm-${spell[0].date}-${spell[spell.length - 1].date}`,
        startDate: spell[0].date,
        endDate: spell[spell.length - 1].date,
        durationDays: spell.length,
        maxWaveHeight: maxWave,
        maxWindSpeed: maxWind,
        duringAvgCalls: duringAvg,
        rushStartDate: rushWindow[0].date,
        rushEndDate: rushWindow[rushWindow.length - 1].date,
        rushAvgCalls: rushAvg,
        normalAvgCalls,
        rushRatioVsNormal:
          normalAvgCalls > 0 ? Math.round((rushAvg / normalAvgCalls) * 100) / 100 : 1,
        rushRatioVsDuring:
          duringAvg > 0 ? Math.round((rushAvg / duringAvg) * 100) / 100 : null,
        rushCargoVolume: rushCargo,
      });
    }
  }

  return {
    timeline,
    rushEvents: rushEvents.sort((a, b) => b.startDate.localeCompare(a.startDate)),
    rushDates,
    badWeatherDates,
    normalAvgCalls,
    badWeatherAvgCalls,
  };
}

export function detectAnomalies(voyages: VesselVoyageRecord[]): AnomalyItem[] {
  const anomalies: AnomalyItem[] = [];

  // 1. Potential duplicate records (same call sign + port within 2 hours)
  const byShip = new Map<string, VesselVoyageRecord[]>();
  for (const v of voyages) {
    const key = `${v.prtAgNm}::${v.clsgn}`;
    const arr = byShip.get(key);
    if (arr) arr.push(v);
    else byShip.set(key, [v]);
  }

  for (const [, list] of byShip.entries()) {
    const sorted = [...list]
      .filter((v) => Boolean(v.aprtfEtryptDt))
      .sort((a, b) => a.aprtfEtryptDt.localeCompare(b.aprtfEtryptDt));
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const curr = sorted[i];
      const diffHours =
        (new Date(curr.aprtfEtryptDt).getTime() - new Date(prev.aprtfEtryptDt).getTime()) /
        (1000 * 60 * 60);
      if (diffHours >= 0 && diffHours <= 2) {
        anomalies.push({
          id: `dup-${curr.id}`,
          voyageId: curr.id,
          type: 'duplicate',
          severity: 'high',
          vesselName: curr.vsslNm,
          callSign: curr.clsgn,
          portName: curr.prtAgNm,
          timestamp: curr.aprtfEtryptDt,
          message: `동일 호출부호(${curr.clsgn})가 ${diffHours.toFixed(1)}시간 간격으로 연속 입항 기록됨`,
        });
      }
    }
  }

  // 2. Stay duration outliers (> 120 hours / 5 days)
  for (const v of voyages) {
    if (v.stayHours !== null && v.stayHours >= 120) {
      anomalies.push({
        id: `stay-${v.id}`,
        voyageId: v.id,
        type: 'stay-outlier',
        severity: 'medium',
        vesselName: v.vsslNm,
        callSign: v.clsgn,
        portName: v.prtAgNm,
        timestamp: v.aprtfEtryptDt,
        message: `장기 체류(${v.stayHours}시간 / ${(v.stayHours / 24).toFixed(1)}일) — 피항·수리 또는 출항시각 확인 필요`,
      });
    }
  }

  // 3. Cargo volume IQR outliers (for voyages with reported coastal cargo volume > 0)
  const positiveVolumes = voyages
    .filter((v) => v.cargoVolume > 0)
    .map((v) => v.cargoVolume)
    .sort((a, b) => a - b);

  if (positiveVolumes.length >= 8) {
    const q1 = positiveVolumes[Math.floor(positiveVolumes.length * 0.25)];
    const q3 = positiveVolumes[Math.floor(positiveVolumes.length * 0.75)];
    const iqr = q3 - q1;
    const upperFence = q3 + iqr * 2.5;

    for (const v of voyages) {
      if (v.cargoVolume > upperFence && upperFence > 0) {
        anomalies.push({
          id: `vol-${v.id}`,
          voyageId: v.id,
          type: 'volume-outlier',
          severity: 'medium',
          vesselName: v.vsslNm,
          callSign: v.clsgn,
          portName: v.prtAgNm,
          timestamp: v.aprtfEtryptDt,
          message: `물동량 ${v.cargoVolume.toLocaleString()} R/T (상위 기준 ${Math.round(upperFence).toLocaleString()} R/T 초과) — 대형 적재 또는 단위 오기입 확인`,
        });
      }
    }
  }

  return anomalies.slice(0, 60);
}

export function generateFactualBriefing(params: {
  portLabel: string;
  startDate: string;
  endDate: string;
  voyages: VesselVoyageRecord[];
  profiles: VesselProfile[];
  peakSlots: Array<{ dayLabel: string; hour: number; count: number }>;
  rushEvents: WeatherRushEvent[];
  normalAvgCalls: number;
  badWeatherAvgCalls: number;
  waveThreshold: number;
  windThreshold: number;
  anomaliesCount: number;
}): string {
  const {
    portLabel,
    startDate,
    endDate,
    voyages,
    profiles,
    peakSlots,
    rushEvents,
    normalAvgCalls,
    badWeatherAvgCalls,
    waveThreshold,
    windThreshold,
    anomaliesCount,
  } = params;

  const totalCalls = voyages.length;
  const cargoCalls = voyages.filter((v) => v.isCargoVessel).length;
  const cargoShare = totalCalls > 0 ? ((cargoCalls / totalCalls) * 100).toFixed(1) : '0.0';
  const totalGt = Math.round(voyages.reduce((s, v) => s + v.vsslGrtg, 0));
  const reportedCargoVoyages = voyages.filter((v) => v.cargoVolume > 0);
  const totalCargo = Math.round(reportedCargoVoyages.reduce((s, v) => s + v.cargoVolume, 0));
  const totalTeu = Math.round(voyages.reduce((s, v) => s + (v.teu || 0), 0));

  const topShips = profiles.slice(0, 3);
  const topPeak = peakSlots[0];
  const topRush = rushEvents[0];

  const lines: string[] = [
    `[제주광역VTS 화물선·위험화물선 관제 현황 요약]`,
    `□ 대상 항만 / 기간: ${portLabel} (${startDate || '전체'} ~ ${endDate || '전체'})`,
    `□ 입출항 총괄: 총 ${totalCalls.toLocaleString()}항차 (화물·운반선 ${cargoCalls.toLocaleString()}항차, 비중 ${cargoShare}%) / 누적 총톤수 ${totalGt.toLocaleString()} GT`,
    `□ 내항화물 신고 물동량: 총 ${totalCargo.toLocaleString()} R/T (신고 확인 ${reportedCargoVoyages.length}항차 기준${totalTeu > 0 ? `, 보조 TEU ${totalTeu.toLocaleString()}` : ''})`,
  ];

  if (topShips.length > 0) {
    lines.push(
      `□ 최다 기항 선박(Top 3): ${topShips
        .map(
          (s) =>
            `${s.vsslNm}(${s.clsgn}, ${s.callCount}회${s.primaryBerth !== '미기재' ? `, 주 선석 ${s.primaryBerth}` : ''})`,
        )
        .join(' / ')}`,
    );
  }

  if (topPeak) {
    lines.push(
      `□ 최다 혼잡 집중관제 시간대: ${topPeak.dayLabel}요일 ${String(topPeak.hour).padStart(2, '0')}시 (${topPeak.count}척) — 주변 통항 선박 집중 관제 참고`,
    );
  }

  if (rushEvents.length > 0 && topRush) {
    lines.push(
      `□ 해양기상 연계 현황 (기준: 파고 ${waveThreshold}m↑ 또는 풍속 ${windThreshold}m/s↑):`,
    );
    lines.push(
      `  - 평상시 일평균 ${normalAvgCalls}항차 대비 기상 악화 시 일평균 ${badWeatherAvgCalls}항차 (악화 구간 ${rushEvents.length}회 감지)`,
    );
    lines.push(
      `  - 최근 기상 악화(${topRush.startDate}~${topRush.endDate}, 최대파고 ${topRush.maxWaveHeight}m) 해제 후(${topRush.rushStartDate}~${topRush.rushEndDate}) 일평균 ${topRush.rushAvgCalls}항차 집중 입항 (평시 대비 ${topRush.rushRatioVsNormal}배)`,
    );
  }

  lines.push(
    `□ 데이터 검수 알림: 중복·장기체류·물동량 이상치 확인 대상 ${anomaliesCount}건`,
  );
  lines.push(
    `※ 출처: 해양수산부 Port-MIS 공공데이터(관제정보·내항화물반출입정보) 및 Open-Meteo 제주 해역 기상 실측/재분석 자료`,
  );

  return lines.join('\n');
}

export function exportWorkbookReport(params: {
  voyages: VesselVoyageRecord[];
  profiles: VesselProfile[];
  harborMonthly: HarborMonthlyStat[];
  cargoMonthly: CargoMonthlyStat[];
  rushEvents: WeatherRushEvent[];
  anomalies: AnomalyItem[];
  reportDraftText?: string;
  reportTitle?: string;
}): void {
  const wb = XLSX.utils.book_new();

  if (params.reportDraftText) {
    const draftLines = params.reportDraftText.split('\n').map((line, idx) => ({
      순번: idx + 1,
      보고서_내용: line,
    }));
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(draftLines),
      (params.reportTitle || '월간분기_보고초안').slice(0, 28),
    );
  }

  // Sheet 1: Vessel Profiles
  const shipRows = params.profiles.map((p) => ({
    호출부호: p.clsgn,
    선명: p.vsslNm,
    선종: p.vsslKndNm,
    총톤수_GT: p.vsslGrtg,
    국적: p.vsslNltyNm,
    선사대리점: p.harborEntrpsNm,
    기항횟수: p.callCount,
    주항만: p.primaryPort,
    주선석: p.primaryBerth,
    평균체류시간_h: p.avgStayHours ?? '-',
    누적물동량_RT: p.totalCargoVolume,
    회당평균물동량_RT: p.avgCargoVolume,
    주취급화물: p.primaryCargoItem,
    최근입항일시: p.lastArrivalDt,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(shipRows), '화물선_프로파일');

  // Sheet 2: Weather Rush Events
  const rushRows = params.rushEvents.map((r) => ({
    악천후시작: r.startDate,
    악천후종료: r.endDate,
    지속일수: r.durationDays,
    최대유의파고_m: r.maxWaveHeight,
    최대풍속_ms: r.maxWindSpeed,
    악천후중_일평균항차: r.duringAvgCalls,
    해제직후기간: `${r.rushStartDate} ~ ${r.rushEndDate}`,
    해제직후_일평균항차: r.rushAvgCalls,
    평시_일평균항차: r.normalAvgCalls,
    평시대비배수: r.rushRatioVsNormal,
    해제직후물동량_RT: r.rushCargoVolume,
  }));
  if (rushRows.length > 0) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rushRows), '악천후_러시분석');
  }

  // Sheet 3: Monthly Official Port Stats
  const monthlyRows = params.harborMonthly.map((h) => ({
    연월: h.useYm,
    항만명: h.prtAgNm,
    입항척수: h.arrivalCount,
    출항척수: h.departureCount,
    입항총톤수_GT: h.arrivalGt,
    연안선척수: h.coastalCount,
    외국선척수: h.foreignCount,
  }));
  if (monthlyRows.length > 0) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(monthlyRows), '월별_공식입출항통계');
  }

  // Sheet 4: Monthly Commodity Cargo
  const cargoRows = params.cargoMonthly.map((c) => ({
    연월: c.useYm,
    항만명: c.prtAgNm,
    품목코드: c.frghtPrdlstCd,
    품목명: c.frghtPrdlstNm,
    총물동량_RT: c.total,
    입항반입_RT: c.etrypt,
    출항반출_RT: c.tkoff,
  }));
  if (cargoRows.length > 0) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(cargoRows), '월별_품목별물동량');
  }

  // Sheet 5: Anomalies
  const anomalyRows = params.anomalies.map((a) => ({
    유형: a.type,
    중요도: a.severity,
    항만: a.portName,
    선명: a.vesselName,
    호출부호: a.callSign,
    일시: a.timestamp,
    상세내용: a.message,
  }));
  if (anomalyRows.length > 0) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(anomalyRows), '검수_이상치목록');
  }

  // Sheet 6: Raw Normalized Voyages
  const rawRows = params.voyages.map((v) => ({
    항만: v.prtAgNm,
    입항연도: v.etryptYear,
    항차: v.etryptCo,
    호출부호: v.clsgn,
    선명: v.vsslNm,
    선종: v.vsslKndNm,
    총톤수_GT: v.vsslGrtg,
    국적: v.vsslNltyNm,
    선사대리점: v.harborEntrpsNm,
    선석: v.berth,
    입항일시: v.aprtfEtryptDt,
    출항일시: v.tkoffDt,
    체류시간_h: v.stayHours ?? '',
    물동량_RT: v.cargoVolume,
    주화물품목: v.primaryCargoItem,
    상대항: v.counterPort,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rawRows), '정규화_항차원본');

  const today = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `제주광역VTS_화물선물동량_분석보고서_${today}.xlsx`);
}

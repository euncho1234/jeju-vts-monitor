import type {
  MarineWeatherDaily,
  VesselProfile,
  VesselVoyageRecord,
} from '../types/maritime';
import { classifyHazmatCategory, type HazmatCategory } from '../data/jejuPorts';
import { buildWeatherCargoTimeline } from './weatherCorrelation';

export type ShiftWindow = 'all' | 'day' | 'night';

export interface SyncLogEntry {
  time: string;
  target: 'portmis' | 'kma_warning' | 'komsa_ferry' | 'khoa_tide_current' | 'weather';
  ok: boolean;
  fetchedCount: number;
  updatedCount?: number;
  message: string;
}

export interface PortMisAutoSyncMeta {
  configured: boolean;
  intervalMinutes: number;
  lastAttemptAt: string;
  lastSuccessAt: string;
  lastOk: boolean;
  lastFetchedCount: number;
  lastError: string;
}

export interface DailyObservationLog {
  date: string;
  syncSuccess: number;
  syncFail: number;
  byTarget?: Record<string, { ok: number; fail: number }>;
  alertCounts?: {
    berthOverlap: number;
    simultaneousEntry: number;
    nightHazmat: number;
    anomaly: number;
  };
  ferryDisruptedCount: number;
  feedbackUseful: number;
  feedbackFalsePositive: number;
  updatedAt: string;
}

export interface AlertThresholdConfig {
  berthOverlapMin: number;
  simWindowMin: number;
  simMinVessels: number;
  simMinWithHazmat: number;
  nightStartHour: number;
  nightEndHour: number;
  longStayHours: number;
  largeCargoRt: number;
}

export interface ThresholdHistoryEntry {
  id: string;
  approvedAt: string;
  key: keyof AlertThresholdConfig;
  oldValue: number;
  newValue: number;
  reason: string;
  approverNote: string;
}

export interface AlertFeedbackRecord {
  voteHash?: string;
  alertId: string;
  dutyDate: string;
  category: DutyExceptionCategory;
  verdict: 'useful' | 'false_positive';
  headline: string;
  updatedAt: string;
}

export interface PredictionAccuracyRecord {
  id: string;
  createdAt: string;
  targetDate: string;
  type: 'post_storm_surge' | 'congestion_peak';
  predictedSummary: string;
  predictedMin: number;
  predictedMax: number;
  predictedPeakHour: number | null;
  basis: string;
  status: 'pending' | 'verified';
  actualCalls: number | null;
  actualPeakHour: number | null;
  hit: boolean | null;
  verifiedAt: string;
}

export interface BackupMeta {
  exists: boolean;
  createdAt: string;
  voyageCount: number;
  portMisUpdatedAt: string;
  reason: string;
}

export interface MergeGuardStatus {
  status: 'ok' | 'aborted';
  checkedAt: string;
  reason: string;
  prevCount: number;
  candidateCount: number;
  criteria: string[];
}

export interface KmaWarningStatus {
  configured: boolean;
  linked: boolean;
  updatedAt: string;
  lastSuccessAt?: string;
  errorMessage?: string;
  state: '발효' | '예비특보' | '해제' | '특보 없음' | '미연동';
  activeWarnings: string[];
  preliminaryWarnings: string[];
  latestReleaseTitle: string;
  effectiveTimeText: string;
  expectedReleaseText: string;
  rawSummary: string;
}

export interface FerryScheduleItem {
  id: string;
  date: string;
  vesselName: string;
  sailTime: string;
  routeName: string;
  portName: string;
  direction: string;
  statusName: string;
  isDisrupted: boolean;
}

export interface FerryStatus {
  configured: boolean;
  linked: boolean;
  updatedAt: string;
  lastSuccessAt?: string;
  errorMessage?: string;
  items: FerryScheduleItem[];
}

export interface TideExtremeItem {
  port: string;
  obsCode: string;
  time: string;
  levelCm: number;
  extremeType: '고조' | '저조';
}

export interface CurrentForecastItem {
  port: string;
  obsCode: string;
  time: string;
  direction: string;
  speedCmPerSec: number;
  speedKnots: number;
}

export interface TideCurrentStatus {
  configured: boolean;
  linked: boolean;
  updatedAt: string;
  lastSuccessAt?: string;
  errorMessage?: string;
  tides: TideExtremeItem[];
  currents: CurrentForecastItem[];
}

export interface BerthOverlapAlert {
  id: string;
  port: string;
  berth: string;
  overlapMinutes: number;
  startTime: string;
  endTime: string;
  vesselA: { name: string; clsgn: string; arrival: string; departure: string; hazmat: HazmatCategory };
  vesselB: { name: string; clsgn: string; arrival: string; departure: string; hazmat: HazmatCategory };
  hasHazmat: boolean;
}

export interface SimultaneousEntryAlert {
  id: string;
  port: string;
  windowStart: string;
  windowEnd: string;
  vesselCount: number;
  totalCargoRt: number;
  berths: string[];
  hazmatCount: number;
  vessels: Array<{ name: string; clsgn: string; time: string; berth: string; hazmat: HazmatCategory }>;
}

export type DutyExceptionCategory =
  | '선석 겹침'
  | '동시 진입'
  | '야간 위험화물선'
  | '당일 이상치'
  | '기상 해제 밀집'
  | '여객선 겹침'
  | '조류·조석 주의';

export interface DutyExceptionAlert {
  id: string;
  severity: 'critical' | 'warning';
  category: DutyExceptionCategory;
  headline: string;
  actionGuide: string;
  evidence: string[];
  targetClsgn?: string;
}

export interface PostStormSurgeEstimate {
  active: boolean;
  statusLabel: '기상 악화 진행 중' | '기상 해제 직후 밀집 주의' | '기상특보 연계 주의' | '평상 기상';
  isEstimate: true;
  headline: string;
  estimatedRangeText: string;
  currentWaitingAnchorageCount: number;
  waitingVessels: Array<{ name: string; clsgn: string; berth: string; arrival: string }>;
  historicalBasis: string;
  latestSpellText: string;
}

export interface DutyTimelineItem {
  voyage: VesselVoyageRecord;
  hazmatCategory: HazmatCategory;
  startMinute: number;
  endMinute: number;
  arrivalLabel: string;
  departureLabel: string;
  isNight: boolean;
  inSelectedShift: boolean;
  pastCallCount: number;
}

export interface FerryTimelineItem {
  ferry: FerryScheduleItem;
  startMinute: number;
  endMinute: number;
  inSelectedShift: boolean;
}

export interface TideCurrentAdvisory {
  id: string;
  port: string;
  severity: 'critical' | 'warning' | 'info';
  headline: string;
  evidence: string[];
}

export interface WeatherForecastDailyItem {
  date: string;
  zoneId: string;
  zoneName: string;
  waveHeightMax: number;
  windSpeedMax: number;
  windGustsMax: number;
}

export interface TomorrowPrepSummary {
  weekdayLabel: string;
  preReportedCount: number;
  carryoverWaitingVessels: Array<{ name: string; clsgn: string; berth: string; arrival: string }>;
  historicalDowSampleDays: number;
  historicalDowAvgCalls: number;
  historicalPeakHours: Array<{ hour: number; count: number; avgVolumeRt: number }>;
  zoneForecasts: WeatherForecastDailyItem[];
  dayTides: TideExtremeItem[];
  maxCurrent: CurrentForecastItem | null;
}

export interface DutyBriefingData {
  dutyDate: string;
  todayKst: string;
  tomorrowKst: string;
  isTomorrowMode: boolean;
  isLatestFallback: boolean;
  availableDates: string[];
  shift: ShiftWindow;
  shiftLabel: string;
  nextShiftLabel: string;
  timelineItems: DutyTimelineItem[];
  ferryTimelineItems: FerryTimelineItem[];
  disruptedFerries: FerryScheduleItem[];
  hazmatToday: DutyTimelineItem[];
  berthOverlaps: BerthOverlapAlert[];
  simultaneousEntries: SimultaneousEntryAlert[];
  tideCurrentAdvisories: TideCurrentAdvisory[];
  exceptions: DutyExceptionAlert[];
  judgments: string[];
  surgeEstimate: PostStormSurgeEstimate;
  tomorrowPrep?: TomorrowPrepSummary;
  weatherOneLiner: string;
  weatherIsAlert: boolean;
}

export function getKstTodayDateString(now: Date = new Date(), offsetDays = 0): string {
  const kstMs = now.getTime() + 9 * 60 * 60 * 1000 + offsetDays * 86400000;
  return new Date(kstMs).toISOString().slice(0, 10);
}

export function formatFreshnessInfo(
  isoTimestamp: string,
  now: Date = new Date(),
  staleMinutes = 60,
): {
  timeLabel: string;
  elapsedLabel: string;
  elapsedMinutes: number;
  isStale: boolean;
  isCriticalStale: boolean;
} {
  if (!isoTimestamp) {
    return {
      timeLabel: '미확인',
      elapsedLabel: '시각 미확인',
      elapsedMinutes: 99999,
      isStale: true,
      isCriticalStale: true,
    };
  }
  const ts = new Date(isoTimestamp).getTime();
  if (Number.isNaN(ts)) {
    return {
      timeLabel: '미확인',
      elapsedLabel: '시각 미확인',
      elapsedMinutes: 99999,
      isStale: true,
      isCriticalStale: true,
    };
  }
  const kst = new Date(ts + 9 * 60 * 60 * 1000);
  const yyyyMmDd = kst.toISOString().slice(5, 10);
  const hhMm = kst.toISOString().slice(11, 16);
  const diffMin = Math.max(0, Math.round((now.getTime() - ts) / 60000));

  let elapsedLabel = `${diffMin}분 전`;
  if (diffMin >= 1440) {
    const days = Math.floor(diffMin / 1440);
    const hrs = Math.floor((diffMin % 1440) / 60);
    elapsedLabel = hrs > 0 ? `${days}일 ${hrs}시간 전` : `${days}일 전`;
  } else if (diffMin >= 60) {
    const hrs = Math.floor(diffMin / 60);
    const mins = diffMin % 60;
    elapsedLabel = mins > 0 ? `${hrs}시간 ${mins}분 전` : `${hrs}시간 전`;
  }

  return {
    timeLabel: `${yyyyMmDd} ${hhMm}`,
    elapsedLabel,
    elapsedMinutes: diffMin,
    isStale: diffMin >= staleMinutes,
    isCriticalStale: diffMin >= staleMinutes * 3,
  };
}

function parseIsoMs(iso: string): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function extractHhMm(iso: string): string {
  if (!iso || iso.length < 16) return '미확인';
  return iso.slice(11, 16);
}

function extractHourNum(iso: string): number | null {
  if (!iso || iso.length < 13) return null;
  const h = Number(iso.slice(11, 13));
  return Number.isFinite(h) ? h : null;
}

function parseHhMmToMinutes(hhmm: string): number | null {
  const m = String(hhmm || '').match(/^(\d{2}):(\d{2})/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function isNightHour(h: number | null): boolean {
  if (h === null) return false;
  return h >= 18 || h < 6;
}

function isHourInShift(h: number | null, shift: ShiftWindow): boolean {
  if (shift === 'all' || h === null) return true;
  if (shift === 'day') return h >= 8 && h < 18;
  return h >= 18 || h < 8;
}

function computeMinuteOnDate(iso: string, dutyDate: string, fallbackEnd: boolean): number {
  if (!iso || iso.length < 16) return fallbackEnd ? 1440 : 0;
  const dt = iso.slice(0, 10);
  if (dt < dutyDate) return 0;
  if (dt > dutyDate) return 1440;
  const hh = Number(iso.slice(11, 13)) || 0;
  const mm = Number(iso.slice(14, 16)) || 0;
  return Math.max(0, Math.min(1440, hh * 60 + mm));
}

// Thresholds strictly preserved per Phase 2 Section 4:
// - Berth overlap: >= 15 min
// - Simultaneous entry: 90 min window, >= 3 vessels or >= 2 with hazmat
// - Night: 18:00~06:00
// - Long stay: >= 120h
// - Large cargo volume: >= 15,000 R/T
export function detectBerthOverlaps(
  voyages: VesselVoyageRecord[],
  dutyDate: string,
  thresholds?: AlertThresholdConfig,
): BerthOverlapAlert[] {
  const minOverlap = thresholds?.berthOverlapMin ?? 15;
  const dayStartMs = new Date(`${dutyDate}T00:00:00+09:00`).getTime();
  const dayEndMs = new Date(`${dutyDate}T23:59:59+09:00`).getTime();

  const active = voyages
    .map((v) => {
      const aMs = parseIsoMs(v.aprtfEtryptDt);
      const dMs = parseIsoMs(v.tkoffDt);
      if (aMs === null || dMs === null || dMs <= aMs || !v.berth) return null;
      if (dMs < dayStartMs || aMs > dayEndMs) return null;
      if (v.berth.includes('정박지')) return null;
      return { v, aMs, dMs, hz: classifyHazmatCategory(v.vsslKndNm) };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const alerts: BerthOverlapAlert[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i];
      const b = active[j];
      if (a.v.prtAgNm !== b.v.prtAgNm || a.v.berth !== b.v.berth) continue;
      if (a.v.clsgn && a.v.clsgn === b.v.clsgn) continue;

      const overlapStart = Math.max(a.aMs, b.aMs);
      const overlapEnd = Math.min(a.dMs, b.dMs);
      const overlapMin = Math.round((overlapEnd - overlapStart) / 60000);
      if (overlapMin < minOverlap) continue;

      const key = [a.v.id, b.v.id].sort().join('::');
      if (seen.has(key)) continue;
      seen.add(key);

      const startKst = new Date(overlapStart + 9 * 3600000).toISOString().slice(11, 16);
      const endKst = new Date(overlapEnd + 9 * 3600000).toISOString().slice(11, 16);

      alerts.push({
        id: `overlap-${key}`,
        port: a.v.prtAgNm,
        berth: a.v.berth,
        overlapMinutes: overlapMin,
        startTime: startKst,
        endTime: endKst,
        vesselA: {
          name: a.v.vsslNm,
          clsgn: a.v.clsgn,
          arrival: a.v.aprtfEtryptDt.slice(5, 16).replace('T', ' '),
          departure: a.v.tkoffDt.slice(5, 16).replace('T', ' '),
          hazmat: a.hz,
        },
        vesselB: {
          name: b.v.vsslNm,
          clsgn: b.v.clsgn,
          arrival: b.v.aprtfEtryptDt.slice(5, 16).replace('T', ' '),
          departure: b.v.tkoffDt.slice(5, 16).replace('T', ' '),
          hazmat: b.hz,
        },
        hasHazmat: Boolean(a.hz || b.hz),
      });
    }
  }

  return alerts.sort(
    (a, b) => Number(b.hasHazmat) - Number(a.hasHazmat) || b.overlapMinutes - a.overlapMinutes,
  );
}

export function detectSimultaneousEntries(
  voyages: VesselVoyageRecord[],
  dutyDate: string,
  windowMinutes = 90,
  thresholds?: AlertThresholdConfig,
): SimultaneousEntryAlert[] {
  const effectiveWindow = thresholds?.simWindowMin ?? windowMinutes;
  const minVessels = thresholds?.simMinVessels ?? 3;
  const minWithHazmat = thresholds?.simMinWithHazmat ?? 2;
  const dayArrivals = voyages
    .filter((v) => (v.aprtfEtryptDt || '').slice(0, 10) === dutyDate)
    .map((v) => ({ v, ms: parseIsoMs(v.aprtfEtryptDt), hz: classifyHazmatCategory(v.vsslKndNm) }))
    .filter((x): x is { v: VesselVoyageRecord; ms: number; hz: HazmatCategory } => x.ms !== null)
    .sort((a, b) => a.ms - b.ms);

  const byPort = new Map<string, typeof dayArrivals>();
  for (const item of dayArrivals) {
    const arr = byPort.get(item.v.prtAgNm);
    if (arr) arr.push(item);
    else byPort.set(item.v.prtAgNm, [item]);
  }

  const results: SimultaneousEntryAlert[] = [];

  for (const [port, list] of byPort.entries()) {
    let i = 0;
    while (i < list.length) {
      let j = i;
      while (j + 1 < list.length && (list[j + 1].ms - list[i].ms) / 60000 <= effectiveWindow) {
        j++;
      }
      const cluster = list.slice(i, j + 1);
      const hazCount = cluster.filter((c) => Boolean(c.hz)).length;
      if (cluster.length >= minVessels || (cluster.length >= minWithHazmat && hazCount >= 1)) {
        const berths = Array.from(new Set(cluster.map((c) => c.v.berth).filter(Boolean)));
        const totalCargoRt = Math.round(cluster.reduce((s, c) => s + (c.v.cargoVolume || 0), 0));
        results.push({
          id: `sim-${port}-${i}`,
          port,
          windowStart: extractHhMm(cluster[0].v.aprtfEtryptDt),
          windowEnd: extractHhMm(cluster[cluster.length - 1].v.aprtfEtryptDt),
          vesselCount: cluster.length,
          totalCargoRt,
          berths,
          hazmatCount: hazCount,
          vessels: cluster.map((c) => ({
            name: c.v.vsslNm,
            clsgn: c.v.clsgn,
            time: extractHhMm(c.v.aprtfEtryptDt),
            berth: c.v.berth || '미확인',
            hazmat: c.hz,
          })),
        });
        i = j + 1;
      } else {
        i++;
      }
    }
  }

  return results.sort((a, b) => b.hazmatCount - a.hazmatCount || b.vesselCount - a.vesselCount);
}

export function buildTideCurrentAdvisories(params: {
  tideCurrentStatus?: TideCurrentStatus;
  timelineItems: DutyTimelineItem[];
  dutyDate: string;
  portFilter: string;
}): TideCurrentAdvisory[] {
  const { tideCurrentStatus, timelineItems, dutyDate, portFilter } = params;
  if (!tideCurrentStatus?.linked) return [];

  const advisories: TideCurrentAdvisory[] = [];
  const dayTides = tideCurrentStatus.tides.filter(
    (t) => t.time.startsWith(dutyDate) && (portFilter === 'ALL' || t.port === portFilter),
  );
  const dayCurrents = tideCurrentStatus.currents.filter(
    (c) => c.time.startsWith(dutyDate) && (portFilter === 'ALL' || c.port === portFilter),
  );

  // Strong tidal current (>= 1.5 knots / ~77 cm/s) overlapping with vessel arrivals
  const strongCurrents = dayCurrents.filter((c) => c.speedKnots >= 1.5);
  for (const sc of strongCurrents) {
    const scMin = parseHhMmToMinutes(sc.time.slice(11, 16));
    if (scMin === null) continue;
    const matched = timelineItems.filter((item) => {
      if (item.voyage.prtAgNm !== sc.port) return false;
      return Math.abs(item.startMinute - scMin) <= 60;
    });
    if (matched.length > 0) {
      const hasHz = matched.some((m) => Boolean(m.hazmatCategory));
      advisories.push({
        id: `crnt-${sc.port}-${sc.time}`,
        port: sc.port,
        severity: hasHz ? 'critical' : 'warning',
        headline: `${sc.port}항 ${sc.time.slice(11, 16)} 전후 조류 강함(${sc.speedKnots}kn · ${sc.direction}) — ${matched.map((m) => m.voyage.vsslNm).slice(0, 3).join('·')} 입항 시 압류 주의`,
        evidence: [
          `국립해양조사원 조류예보(${sc.obsCode}): ${sc.time.slice(11, 16)} 유속 ${sc.speedKnots}kn(${sc.speedCmPerSec}cm/s), 유향 ${sc.direction}`,
          ...matched.slice(0, 3).map((m) => `입항 ${m.arrivalLabel} ${m.voyage.vsslNm} → ${m.voyage.berth || '선석 미확인'}`),
        ],
      });
    }
  }

  // Low tide (저조) overlapping with large/hazmat vessel entry (>= 3,000 GT or hazmat)
  const lowTides = dayTides.filter((t) => t.extremeType === '저조');
  for (const lt of lowTides) {
    const ltMin = parseHhMmToMinutes(lt.time.slice(11, 16));
    if (ltMin === null) continue;
    const matched = timelineItems.filter((item) => {
      if (item.voyage.prtAgNm !== lt.port) return false;
      if (item.voyage.vsslGrtg < 3000 && !item.hazmatCategory) return false;
      return Math.abs(item.startMinute - ltMin) <= 60;
    });
    if (matched.length > 0) {
      advisories.push({
        id: `tide-${lt.port}-${lt.time}`,
        port: lt.port,
        severity: 'warning',
        headline: `${lt.port}항 저조(${lt.time.slice(11, 16)}, 조위 ${lt.levelCm}cm) 전후 1시간 내 대형·위험화물선 ${matched.length}척 입항 — 수심·흘수 여유 확인`,
        evidence: [
          `국립해양조사원 조석예보(${lt.obsCode}): 저조 ${lt.time.slice(11, 16)} (${lt.levelCm}cm)`,
          ...matched.slice(0, 3).map((m) => `${m.arrivalLabel} ${m.voyage.vsslNm} (${m.voyage.vsslGrtg.toLocaleString()} GT)`),
        ],
      });
    }
  }

  return advisories.slice(0, 4);
}

export function buildDutyBriefing(params: {
  allVoyages: VesselVoyageRecord[];
  scopedVoyages: VesselVoyageRecord[];
  profiles: VesselProfile[];
  weatherDaily: MarineWeatherDaily[];
  weatherForecastDaily?: WeatherForecastDailyItem[];
  liveSeaConditions: Array<{ zoneId: string; zoneName: string; waveHeight: number; windSpeed: number; time: string }>;
  kmaWarningStatus?: KmaWarningStatus;
  ferryStatus?: FerryStatus;
  tideCurrentStatus?: TideCurrentStatus;
  portFilter: string;
  requestedDate: string;
  shift: ShiftWindow;
  waveThreshold: number;
  windThreshold: number;
  thresholds?: AlertThresholdConfig;
  now?: Date;
}): DutyBriefingData {
  const {
    allVoyages,
    scopedVoyages,
    profiles,
    weatherDaily,
    weatherForecastDaily = [],
    liveSeaConditions,
    kmaWarningStatus,
    ferryStatus,
    tideCurrentStatus,
    portFilter,
    requestedDate,
    shift,
    waveThreshold,
    windThreshold,
    thresholds,
    now = new Date(),
  } = params;

  const longStayLimit = thresholds?.longStayHours ?? 120;
  const largeCargoLimit = thresholds?.largeCargoRt ?? 15000;

  const todayKst = getKstTodayDateString(now, 0);
  const tomorrowKst = getKstTodayDateString(now, 1);

  const voyageDates = scopedVoyages
    .map((v) => (v.aprtfEtryptDt || '').slice(0, 10))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));

  const availableDates = Array.from(new Set([tomorrowKst, todayKst, ...voyageDates])).sort((a, b) =>
    b.localeCompare(a),
  );

  const hasTodayVoyages = voyageDates.includes(todayKst);
  const dutyDate =
    requestedDate && availableDates.includes(requestedDate)
      ? requestedDate
      : hasTodayVoyages
        ? todayKst
        : voyageDates.sort((a, b) => b.localeCompare(a))[0] || todayKst;

  const isTomorrowMode = dutyDate > todayKst;
  const isLatestFallback = !isTomorrowMode && dutyDate !== todayKst;
  const shiftLabel =
    shift === 'day' ? '주간 당직(08~18시)' : shift === 'night' ? '야간 당직(18~08시)' : '전일(24시간)';
  const nextShiftLabel =
    shift === 'day' ? '야간 교대(18~08시)' : shift === 'night' ? '주간 교대(08~18시)' : '익일 새벽(05~08시)';

  const callCountMap = new Map<string, number>();
  for (const p of profiles) {
    callCountMap.set(p.clsgn, p.callCount);
  }

  const dayStartMs = new Date(`${dutyDate}T00:00:00+09:00`).getTime();
  const dayEndMs = new Date(`${dutyDate}T23:59:59+09:00`).getTime();

  const dayVoyages = scopedVoyages.filter((v) => {
    const aDt = (v.aprtfEtryptDt || '').slice(0, 10);
    if (aDt === dutyDate) return true;
    const aMs = parseIsoMs(v.aprtfEtryptDt);
    const dMs = parseIsoMs(v.tkoffDt);
    if (aMs !== null && dMs !== null && aMs <= dayEndMs && dMs >= dayStartMs) return true;
    return false;
  });

  const timelineItems: DutyTimelineItem[] = dayVoyages
    .map((v) => {
      const hz = classifyHazmatCategory(v.vsslKndNm);
      const startMin = computeMinuteOnDate(v.aprtfEtryptDt, dutyDate, false);
      const hasDep = Boolean(v.tkoffDt);
      const endMin = hasDep
        ? Math.max(startMin + 45, computeMinuteOnDate(v.tkoffDt, dutyDate, true))
        : Math.min(1440, startMin + 180);

      const arrHour = extractHourNum(v.aprtfEtryptDt);
      const depHour = extractHourNum(v.tkoffDt);
      const isNight =
        ((v.aprtfEtryptDt || '').slice(0, 10) === dutyDate && isNightHour(arrHour)) ||
        ((v.tkoffDt || '').slice(0, 10) === dutyDate && isNightHour(depHour));

      const inSelectedShift =
        shift === 'all' ||
        isHourInShift(arrHour, shift) ||
        (hasDep && isHourInShift(depHour, shift));

      return {
        voyage: v,
        hazmatCategory: hz,
        startMinute: startMin,
        endMinute: Math.min(1440, endMin),
        arrivalLabel:
          (v.aprtfEtryptDt || '').slice(0, 10) === dutyDate
            ? extractHhMm(v.aprtfEtryptDt)
            : `전일 ${(v.aprtfEtryptDt || '').slice(5, 16).replace('T', ' ')}`,
        departureLabel: hasDep
          ? (v.tkoffDt || '').slice(0, 10) === dutyDate
            ? extractHhMm(v.tkoffDt)
            : `익일 ${extractHhMm(v.tkoffDt)}`
          : '출항 미확인',
        isNight,
        inSelectedShift,
        pastCallCount: callCountMap.get(v.clsgn) || 1,
      };
    })
    .sort((a, b) => a.startMinute - b.startMinute);

  // Ferry timeline items for dutyDate (only when KOMSA API is linked)
  const dayFerries =
    ferryStatus?.linked && Array.isArray(ferryStatus.items)
      ? ferryStatus.items.filter(
          (f) => f.date === dutyDate && (portFilter === 'ALL' || f.portName === portFilter),
        )
      : [];

  const ferryTimelineItems: FerryTimelineItem[] = dayFerries
    .map((f) => {
      const startMin = parseHhMmToMinutes(f.sailTime) ?? 0;
      const hour = Math.floor(startMin / 60);
      return {
        ferry: f,
        startMinute: startMin,
        endMinute: Math.min(1440, startMin + 45),
        inSelectedShift: isHourInShift(hour, shift),
      };
    })
    .sort((a, b) => a.startMinute - b.startMinute);

  const disruptedFerries = dayFerries.filter((f) => f.isDisrupted);

  const hazmatToday = timelineItems.filter((item) => Boolean(item.hazmatCategory));
  const berthOverlaps = detectBerthOverlaps(scopedVoyages, dutyDate, thresholds);
  const simultaneousEntries = detectSimultaneousEntries(
    scopedVoyages,
    dutyDate,
    thresholds?.simWindowMin ?? 90,
    thresholds,
  );
  const tideCurrentAdvisories = buildTideCurrentAdvisories({
    tideCurrentStatus,
    timelineItems,
    dutyDate,
    portFilter,
  });

  // Weather & post-storm surge estimate (linked with KMA warnings when available!)
  const weatherZoneId = portFilter === '제주' ? '900' : portFilter === '서귀포' ? '901' : 'ALL';
  const wxSummary = buildWeatherCargoTimeline(
    allVoyages.filter((v) => (portFilter === 'ALL' ? true : v.prtAgNm === portFilter)),
    weatherDaily,
    weatherZoneId,
    waveThreshold,
    windThreshold,
  );

  const dutyWxPoint = wxSummary.timeline.find((t) => t.date === dutyDate);
  const prevWxPoints = wxSummary.timeline.filter((t) => t.date < dutyDate).slice(-3);
  const recentBadPrev = prevWxPoints.some((p) => p.isBadWeather);
  const isPostStormDay = Boolean(dutyWxPoint && !dutyWxPoint.isBadWeather && recentBadPrev);
  const isDuringStorm = Boolean(dutyWxPoint?.isBadWeather);

  const kmaLinked = Boolean(kmaWarningStatus?.linked);
  const kmaActive = kmaLinked && kmaWarningStatus?.state === '발효';
  const kmaPrelim = kmaLinked && kmaWarningStatus?.state === '예비특보';
  const kmaReleased = kmaLinked && kmaWarningStatus?.state === '해제';

  const waitingVessels = timelineItems
    .filter((item) => item.voyage.berth.includes('정박지') || !item.voyage.tkoffDt)
    .map((item) => ({
      name: item.voyage.vsslNm,
      clsgn: item.voyage.clsgn,
      berth: item.voyage.berth || '선석 미확인',
      arrival: item.arrivalLabel,
    }));

  const pastRushEvents = wxSummary.rushEvents;
  const avgSurgeRatio =
    pastRushEvents.length > 0
      ? Math.round(
          (pastRushEvents.reduce((s, e) => s + e.rushRatioVsNormal, 0) / pastRushEvents.length) *
            100,
        ) / 100
      : 1.0;
  const avgRushCalls =
    pastRushEvents.length > 0
      ? Math.round(
          (pastRushEvents.reduce((s, e) => s + e.rushAvgCalls, 0) / pastRushEvents.length) * 10,
        ) / 10
      : wxSummary.normalAvgCalls;

  const estLow = Math.max(1, Math.floor(avgRushCalls));
  const estHigh = Math.max(estLow + 1, Math.ceil(avgRushCalls * 1.25));

  const latestSpell = pastRushEvents[0];
  const latestSpellText = latestSpell
    ? `직전 사례(${latestSpell.startDate}~${latestSpell.endDate}, 최대파고 ${latestSpell.maxWaveHeight}m) 해제 후 48시간 일평균 ${latestSpell.rushAvgCalls}척 집중(평시 대비 ${latestSpell.rushRatioVsNormal}배)`
    : '과거 90일 내 동일 기준 악기상 해제 사례 없음';

  const expectedReleaseNote =
    kmaWarningStatus?.expectedReleaseText && kmaWarningStatus.expectedReleaseText !== '미확인'
      ? `해제 예정(${kmaWarningStatus.expectedReleaseText}) 직후`
      : '특보 해제 직후';

  const surgeActive = isDuringStorm || isPostStormDay || kmaActive || kmaPrelim;
  const surgeStatusLabel: PostStormSurgeEstimate['statusLabel'] =
    kmaActive || isDuringStorm
      ? '기상 악화 진행 중'
      : isPostStormDay || kmaReleased
        ? '기상 해제 직후 밀집 주의'
        : kmaPrelim
          ? '기상특보 연계 주의'
          : '평상 기상';

  const surgeHeadline = kmaActive
    ? `[추정치] 제주 해역 기상특보 발효 중 — ${expectedReleaseNote} 24~48시간 내 일 ${estLow}~${estHigh}척 집중 입항 예상 (평시 ${wxSummary.normalAvgCalls}척 대비 ${avgSurgeRatio}배)`
    : isPostStormDay
      ? `[추정치] 직전 악기상 해제 직후 24~48시간 동안 일 ${estLow}~${estHigh}척 집중 입항 예상 (평시 일평균 ${wxSummary.normalAvgCalls}척 대비 약 ${avgSurgeRatio}배)`
      : kmaPrelim
        ? `[추정치] 기상청 예비특보 발표 상태 — 발효 전 조기 입항 및 해제 후 24~48시간 내 ${estLow}~${estHigh}척 집중 가능`
        : isDuringStorm
          ? `[추정치] 현재 파고·풍속 기준 초과(${dutyWxPoint?.waveHeightMax ?? 0}m) — 기상 해제 시 24~48시간 내 ${estLow}~${estHigh}척 집중 유입 가능`
          : `현재 기상 해제 직후 밀집 구간은 아닙니다 (평시 일평균 ${wxSummary.normalAvgCalls}척 · 과거 악기상 해제 시 평균 ${avgRushCalls}척).`;

  const surgeEstimate: PostStormSurgeEstimate = {
    active: surgeActive,
    statusLabel: surgeStatusLabel,
    isEstimate: true,
    headline: surgeHeadline,
    estimatedRangeText: `${estLow}~${estHigh}척 / 24~48h [추정치]`,
    currentWaitingAnchorageCount: waitingVessels.length,
    waitingVessels,
    historicalBasis: `최근 90일 실제 Port-MIS·해양기상 ${pastRushEvents.length}건 유사 사례 평균(평시 대비 ${avgSurgeRatio}배) + 기준일 정박지·미출항 ${waitingVessels.length}척`,
    latestSpellText,
  };

  // Weather one-liner including KMA warning status
  const kmaTag = kmaLinked
    ? `기상특보 ${kmaWarningStatus?.state}${
        kmaWarningStatus?.effectiveTimeText && kmaWarningStatus.effectiveTimeText !== '미확인'
          ? `(${kmaWarningStatus.effectiveTimeText})`
          : ''
      }`
    : '기상청 특보 미연동';

  let weatherOneLiner = `해양기상 정보 미확인 · ${kmaTag}`;
  let weatherIsAlert = kmaActive || kmaPrelim;
  if (liveSeaConditions.length > 0) {
    const worst = liveSeaConditions.reduce(
      (a, b) => (b.waveHeight > a.waveHeight ? b : a),
      liveSeaConditions[0],
    );
    weatherIsAlert =
      weatherIsAlert || worst.waveHeight >= waveThreshold || worst.windSpeed >= windThreshold;
    weatherOneLiner = `${worst.zoneName} 최대 파고 ${worst.waveHeight}m · 풍속 ${worst.windSpeed}m/s (${
      worst.waveHeight >= waveThreshold || worst.windSpeed >= windThreshold
        ? '주의 기준 초과'
        : '전 해역 양호'
    }) · ${kmaTag}`;
  } else if (dutyWxPoint) {
    weatherIsAlert = weatherIsAlert || dutyWxPoint.isBadWeather;
    weatherOneLiner = `${dutyDate} 기준 최대 파고 ${dutyWxPoint.waveHeightMax}m · 풍속 ${dutyWxPoint.windSpeedMax}m/s (${
      dutyWxPoint.isBadWeather ? '기상 악화 기준 초과' : '운항 양호'
    }) · ${kmaTag}`;
  }

  // Build prioritized, strictly evidence-backed exception cards
  const exceptions: DutyExceptionAlert[] = [];

  for (const ov of berthOverlaps) {
    exceptions.push({
      id: ov.id,
      severity: ov.hasHazmat ? 'critical' : 'warning',
      category: '선석 겹침',
      headline: `${ov.port}항 ${ov.berth} 시간 겹침 (${ov.startTime}~${ov.endTime}, ${ov.overlapMinutes}분)${ov.hasHazmat ? ' — 위험화물선 포함' : ''}`,
      actionGuide: '선석 이안·접안 순서 사전 조정 및 대기 정박지 안내 필요',
      evidence: [
        `${ov.vesselA.name}(${ov.vesselA.clsgn}): ${ov.vesselA.arrival} ~ ${ov.vesselA.departure}`,
        `${ov.vesselB.name}(${ov.vesselB.clsgn}): ${ov.vesselB.arrival} ~ ${ov.vesselB.departure}`,
      ],
      targetClsgn: ov.vesselA.hazmat ? ov.vesselA.clsgn : ov.vesselB.clsgn,
    });
  }

  for (const sim of simultaneousEntries) {
    exceptions.push({
      id: sim.id,
      severity: sim.hazmatCount > 0 || sim.vesselCount >= 4 ? 'critical' : 'warning',
      category: '동시 진입',
      headline: `${sim.port}항 ${sim.windowStart}~${sim.windowEnd} ${sim.vesselCount}척 동시 진입 (${sim.totalCargoRt.toLocaleString()} R/T${sim.hazmatCount > 0 ? `, 위험화물선 ${sim.hazmatCount}척 포함` : ''})`,
      actionGuide: `${sim.berths.slice(0, 4).join('·') || '부두 미확인'} 방면 진입 항로 주변 통항 선박 집중 관제 필요`,
      evidence: sim.vessels.map(
        (v) => `${v.time} ${v.name}(${v.clsgn}) → ${v.berth}${v.hazmat ? ` [${v.hazmat}]` : ''}`,
      ),
    });
  }

  // Ferry overlap with cargo simultaneous entries or hazmat arrival (±45 min)
  for (const fItem of ferryTimelineItems) {
    if (fItem.ferry.isDisrupted) continue;
    const conflictingHazmat = hazmatToday.filter(
      (h) =>
        h.voyage.prtAgNm === fItem.ferry.portName &&
        Math.abs(h.startMinute - fItem.startMinute) <= 45,
    );
    const conflictingSim = simultaneousEntries.filter((s) => {
      if (s.port !== fItem.ferry.portName) return false;
      const sStart = parseHhMmToMinutes(s.windowStart);
      const sEnd = parseHhMmToMinutes(s.windowEnd);
      if (sStart === null || sEnd === null) return false;
      return fItem.startMinute >= sStart - 45 && fItem.startMinute <= sEnd + 45;
    });
    if (conflictingHazmat.length > 0 || conflictingSim.length > 0) {
      exceptions.push({
        id: `ferry-ov-${fItem.ferry.id}`,
        severity: conflictingHazmat.length > 0 ? 'critical' : 'warning',
        category: '여객선 겹침',
        headline: `여객선 ${fItem.ferry.vesselName}(${fItem.ferry.sailTime}) 통항이 ${
          conflictingHazmat.length > 0
            ? `위험화물선 ${conflictingHazmat[0].voyage.vsslNm}`
            : `화물선 동시 진입(${conflictingSim[0].vesselCount}척)`
        } 시간대와 겹칩니다`,
        actionGuide: '여객선 입출항 항로 교차 위험 구간 안전거리 확보 및 진입 순서 사전 안내 필요',
        evidence: [
          `여객선: ${fItem.ferry.vesselName} (${fItem.ferry.routeName} · ${fItem.ferry.sailTime} · ${fItem.ferry.statusName})`,
          ...conflictingHazmat.map(
            (h) => `위험화물선: ${h.voyage.vsslNm}(${h.hazmatCategory}) ${h.arrivalLabel} → ${h.voyage.berth || '미확인'}`,
          ),
          ...conflictingSim.map(
            (s) => `동시 진입: ${s.port}항 ${s.windowStart}~${s.windowEnd} ${s.vesselCount}척`,
          ),
        ],
        targetClsgn: conflictingHazmat[0]?.voyage.clsgn,
      });
    }
  }

  // Tide & current operational advisories (only when KHOA linked & overlapping arrivals)
  for (const adv of tideCurrentAdvisories) {
    exceptions.push({
      id: adv.id,
      severity: adv.severity === 'critical' ? 'critical' : 'warning',
      category: '조류·조석 주의',
      headline: adv.headline,
      actionGuide: '조류 압류·저조 수심 구간 접이안 선박 예선 지원 및 속도 조절 권고 확인',
      evidence: adv.evidence,
    });
  }

  const nightHazmat = hazmatToday.filter((item) => item.isNight);
  for (const nh of nightHazmat) {
    exceptions.push({
      id: `night-hz-${nh.voyage.id}`,
      severity: 'warning',
      category: '야간 위험화물선',
      headline: `야간·새벽 위험화물선 통항: ${nh.voyage.vsslNm} (${nh.hazmatCategory}) · ${nh.voyage.prtAgNm}항 ${nh.voyage.berth || '선석 미확인'}`,
      actionGuide: '야간 시계 취약 시간대 접안·이안 안전거리 확보 및 사고 초기 대응 정보 사전 확인',
      evidence: [
        `입항 ${nh.arrivalLabel} / 출항 ${nh.departureLabel} / 총톤수 ${nh.voyage.vsslGrtg.toLocaleString()} GT / 물동량 ${Math.round(nh.voyage.cargoVolume).toLocaleString()} R/T`,
      ],
      targetClsgn: nh.voyage.clsgn,
    });
  }

  for (const item of timelineItems) {
    if (item.voyage.stayHours !== null && item.voyage.stayHours >= longStayLimit) {
      exceptions.push({
        id: `anom-stay-${item.voyage.id}`,
        severity: 'warning',
        category: '당일 이상치',
        headline: `장기 체류 선박 확인: ${item.voyage.vsslNm} (${item.voyage.stayHours}시간 / ${(item.voyage.stayHours / 24).toFixed(1)}일)`,
        actionGuide: '피항·수리 또는 출항 신고 누락 여부 확인 필요',
        evidence: [`${item.voyage.prtAgNm}항 ${item.voyage.berth || '선석 미확인'} · 입항 ${item.arrivalLabel}`],
        targetClsgn: item.voyage.clsgn,
      });
    } else if (item.voyage.cargoVolume >= largeCargoLimit) {
      exceptions.push({
        id: `anom-vol-${item.voyage.id}`,
        severity: item.hazmatCategory ? 'critical' : 'warning',
        category: '당일 이상치',
        headline: `대형 적재 물동량 확인: ${item.voyage.vsslNm} (${Math.round(item.voyage.cargoVolume).toLocaleString()} R/T${item.hazmatCategory ? ` · ${item.hazmatCategory}` : ''})`,
        actionGuide: item.hazmatCategory
          ? '대량 위험물 적재 상태 — 정박지 주묘 및 하역 부두 이동 시 집중 감시 필요'
          : '대형 적재 화물선 — 흘수 및 접안 안전 확인',
        evidence: [`${item.voyage.prtAgNm}항 ${item.voyage.berth || '선석 미확인'} · 입항 ${item.arrivalLabel}`],
        targetClsgn: item.voyage.clsgn,
      });
    }
  }

  if (surgeEstimate.active) {
    exceptions.push({
      id: 'wx-surge-active',
      severity: kmaActive ? 'critical' : 'warning',
      category: '기상 해제 밀집',
      headline: surgeEstimate.headline,
      actionGuide: '정박지 대기 선박 일괄 입항 시 항로 교차 혼잡 및 선석 대기 관리 필요',
      evidence: [
        ...(kmaLinked && kmaWarningStatus?.rawSummary ? [`기상청 특보: ${kmaWarningStatus.rawSummary}`] : []),
        surgeEstimate.latestSpellText,
        surgeEstimate.historicalBasis,
      ],
    });
  }

  // Compute Tomorrow Duty Preparation Summary when viewing tomorrow (+1d)
  const DOW_KO = ['일', '월', '화', '수', '목', '금', '토'];
  let tomorrowPrep: TomorrowPrepSummary | undefined = undefined;
  let effectiveWeatherOneLiner = weatherOneLiner;
  let effectiveWeatherIsAlert = weatherIsAlert;

  if (isTomorrowMode) {
    const targetDow = new Date(`${dutyDate}T12:00:00+09:00`).getDay();
    const weekdayLabel = DOW_KO[targetDow] || '';

    // 1) Historical same-weekday pattern from real Port-MIS voyages (< todayKst)
    const dowDateSet = new Set<string>();
    const hourBuckets = Array.from({ length: 24 }, (_, hour) => ({
      hour,
      count: 0,
      volume: 0,
    }));
    let dowTotalCalls = 0;
    for (const v of scopedVoyages) {
      const dt = (v.aprtfEtryptDt || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dt) || dt >= dutyDate) continue;
      const d = new Date(`${dt}T12:00:00+09:00`).getDay();
      if (d !== targetDow) continue;
      dowDateSet.add(dt);
      dowTotalCalls += 1;
      const h = extractHourNum(v.aprtfEtryptDt);
      if (h !== null && h >= 0 && h < 24) {
        hourBuckets[h].count += 1;
        hourBuckets[h].volume += Number(v.cargoVolume || 0);
      }
    }
    const historicalDowSampleDays = dowDateSet.size;
    const historicalDowAvgCalls =
      historicalDowSampleDays > 0
        ? Math.round((dowTotalCalls / historicalDowSampleDays) * 10) / 10
        : 0;
    const historicalPeakHours = hourBuckets
      .filter((b) => b.count > 0)
      .sort((a, b) => b.count - a.count || b.volume - a.volume)
      .slice(0, 3)
      .map((b) => ({
        hour: b.hour,
        count: b.count,
        avgVolumeRt:
          historicalDowSampleDays > 0 ? Math.round(b.volume / historicalDowSampleDays) : 0,
      }));

    // 2) Carryover waiting / anchorage vessels from todayKst
    const carryoverWaitingVessels = scopedVoyages
      .filter(
        (v) =>
          (v.aprtfEtryptDt || '').slice(0, 10) === todayKst &&
          (v.berth.includes('정박지') || !v.tkoffDt),
      )
      .map((v) => ({
        name: v.vsslNm,
        clsgn: v.clsgn,
        berth: v.berth || '선석 미확인',
        arrival: extractHhMm(v.aprtfEtryptDt),
      }));

    // 3) Official Open-Meteo tomorrow 5-zone marine & wind forecasts
    const zoneForecasts = weatherForecastDaily.filter((f) => f.date === dutyDate);
    if (zoneForecasts.length > 0) {
      const worstWave = zoneForecasts.reduce((a, b) =>
        b.waveHeightMax > a.waveHeightMax ? b : a,
      );
      const worstWind = zoneForecasts.reduce((a, b) =>
        b.windSpeedMax > a.windSpeedMax ? b : a,
      );
      const isTomorrowWxAlert =
        worstWave.waveHeightMax >= waveThreshold || worstWind.windSpeedMax >= windThreshold;
      effectiveWeatherIsAlert = effectiveWeatherIsAlert || isTomorrowWxAlert;
      effectiveWeatherOneLiner = `[내일 해상예보] 최대 파고 ${worstWave.zoneName} ${worstWave.waveHeightMax}m · 최대 풍속 ${worstWind.zoneName} ${worstWind.windSpeedMax}m/s(돌풍 ${worstWind.windGustsMax}m/s) (${
        isTomorrowWxAlert ? '악기상 기준 초과 예상' : '운항 양호 예상'
      }) · ${kmaTag}`;
    }

    // 4) Official KHOA tomorrow tide & tidal current forecasts
    const dayTides = (tideCurrentStatus?.tides || []).filter(
      (t) => t.time.startsWith(dutyDate) && (portFilter === 'ALL' || t.port === portFilter),
    );
    const dayCurrents = (tideCurrentStatus?.currents || []).filter(
      (c) => c.time.startsWith(dutyDate) && (portFilter === 'ALL' || c.port === portFilter),
    );
    const maxCurrent =
      dayCurrents.length > 0
        ? dayCurrents.reduce((a, b) => (b.speedKnots > a.speedKnots ? b : a))
        : null;

    tomorrowPrep = {
      weekdayLabel,
      preReportedCount: timelineItems.length,
      carryoverWaitingVessels,
      historicalDowSampleDays,
      historicalDowAvgCalls,
      historicalPeakHours,
      zoneForecasts,
      dayTides,
      maxCurrent,
    };
  }

  // Generate 3~5 actionable Korean judgment sentences
  const judgments: string[] = [];

  if (isTomorrowMode && tomorrowPrep) {
    // Tomorrow preparation judgments (official forecasts + pre-reports + historical same-weekday evidence)
    if (tomorrowPrep.preReportedCount > 0) {
      judgments.push(
        `[내일 사전 신고] ${dutyDate}(${tomorrowPrep.weekdayLabel}) Port-MIS 사전 입항 신고 ${tomorrowPrep.preReportedCount}척(위험화물선 ${hazmatToday.length}척) 확인${
          simultaneousEntries.length > 0
            ? ` — ${simultaneousEntries[0].windowStart}~${simultaneousEntries[0].windowEnd} 동시 진입 대비 필요`
            : ' — 추가 입항 신고 시 30분 주기로 자동 반영됩니다.'
        }`,
      );
    } else if (tomorrowPrep.historicalPeakHours.length > 0) {
      const peakStr = tomorrowPrep.historicalPeakHours
        .map((p) => `${String(p.hour).padStart(2, '0')}시(${p.count}척)`)
        .join(' · ');
      judgments.push(
        `[내일 혼잡 대비 · 과거 패턴] ${dutyDate}(${tomorrowPrep.weekdayLabel}) Port-MIS 사전 신고 0척(미신고) — 과거 ${tomorrowPrep.weekdayLabel}요일 ${tomorrowPrep.historicalDowSampleDays}일 실데이터 기준 일평균 ${tomorrowPrep.historicalDowAvgCalls}척, 집중 시간대 ${peakStr} 대비 권장 [추정치]`,
      );
    } else {
      judgments.push(
        `[내일 사전 신고] ${dutyDate}(${tomorrowPrep.weekdayLabel}) 현재 Port-MIS 사전 입항 신고가 아직 없습니다 (입항 신고 접수 시 30분마다 자동 반영).`,
      );
    }

    if (tomorrowPrep.zoneForecasts.length > 0 || kmaActive || kmaPrelim) {
      const worstWind = tomorrowPrep.zoneForecasts.length
        ? tomorrowPrep.zoneForecasts.reduce((a, b) => (b.windSpeedMax > a.windSpeedMax ? b : a))
        : null;
      const worstWave = tomorrowPrep.zoneForecasts.length
        ? tomorrowPrep.zoneForecasts.reduce((a, b) => (b.waveHeightMax > a.waveHeightMax ? b : a))
        : null;
      const isAlertWx =
        kmaActive ||
        kmaPrelim ||
        (worstWave && worstWave.waveHeightMax >= waveThreshold) ||
        (worstWind && worstWind.windSpeedMax >= windThreshold);
      judgments.push(
        `${isAlertWx ? '[기상·특보]' : '[해양 기상]'} ${dutyDate} 예보: ${
          worstWave && worstWind
            ? `최대 파고 ${worstWave.waveHeightMax}m(${worstWave.zoneName}) · 최대 풍속 ${worstWind.windSpeedMax}m/s(돌풍 ${worstWind.windGustsMax}m/s)`
            : '해상예보 확인 중'
        }${
          kmaLinked && (kmaActive || kmaPrelim)
            ? ` · 기상청 ${kmaWarningStatus?.state}: ${kmaWarningStatus?.rawSummary}`
            : ''
        }`,
      );
    }

    if (tomorrowPrep.carryoverWaitingVessels.length > 0) {
      judgments.push(
        `[정박·이월 대비] 오늘(${todayKst}) 정박지 투묘·출항 미확인 선박 ${tomorrowPrep.carryoverWaitingVessels.length}척(${tomorrowPrep.carryoverWaitingVessels
          .slice(0, 3)
          .map((w) => `${w.name}·${w.berth}`)
          .join(', ')})이 내일 입항·이안할 수 있으므로 선석 배정을 미리 확인하세요.`,
      );
    }

    if (tomorrowPrep.dayTides.length > 0 || tomorrowPrep.maxCurrent) {
      const lowTide = tomorrowPrep.dayTides
        .filter((t) => t.extremeType === '저조')
        .sort((a, b) => a.levelCm - b.levelCm)[0];
      const crnt = tomorrowPrep.maxCurrent;
      judgments.push(
        `[조류·조석] ${dutyDate} 공식 예보: ${
          lowTide
            ? `최저조 ${lowTide.port}항 ${lowTide.time.slice(11, 16)}(${lowTide.levelCm}cm)`
            : '저조 미확인'
        }${
          crnt
            ? ` · 최대 조류 ${crnt.port}항 ${crnt.time.slice(11, 16)} ${crnt.speedKnots}kn(${crnt.direction})${
                crnt.speedKnots >= 1.5 ? ' — 강조류 압류 주의' : ''
              }`
            : ''
        }`,
      );
    }

    if (ferryTimelineItems.length > 0) {
      judgments.push(
        `[내일 여객선] 제주권 연안여객선 ${ferryTimelineItems.length}편 운항 예정${
          disruptedFerries.length > 0 ? ` (통제·결항 ${disruptedFerries.length}편)` : ''
        }이 확인되었습니다.`,
      );
    }
  } else {
    if (berthOverlaps.length > 0) {
      const ov = berthOverlaps[0];
      judgments.push(
        `[즉시 확인] ${ov.port}항 ${ov.berth}에서 ${ov.vesselA.name}과 ${ov.vesselB.name}의 점유 시간이 ${ov.startTime}~${ov.endTime}(${ov.overlapMinutes}분) 겹칩니다 — 접·이안 순서 확인이 필요합니다.`,
      );
    }

    if (disruptedFerries.length > 0) {
      judgments.push(
        `[여객선 통제] 제주권 연안여객선 ${disruptedFerries.length}편(${disruptedFerries
          .map((f) => `${f.vesselName}·${f.statusName}`)
          .slice(0, 3)
          .join(', ')})이 운항 통제·결항·지연 상태입니다 — 통제 해제 시 여객·화물 동시 출입 혼잡을 대비하세요.`,
      );
    }

    if (simultaneousEntries.length > 0) {
      const s = simultaneousEntries[0];
      judgments.push(
        `[집중 관제] ${dutyDate} ${s.windowStart}~${s.windowEnd} ${s.port}항에 ${s.vesselCount}척(${s.totalCargoRt.toLocaleString()} R/T)이 동시 진입합니다(${s.berths.slice(0, 3).join('·') || '부두 미확인'}) — 진입 항로 주변 통항선 집중 관제가 필요합니다.`,
      );
    } else {
      judgments.push(
        `[통항 흐름] ${dutyDate} 기준 90분 이내 3척 이상 동시 진입 구간은 감지되지 않았습니다 (총 ${timelineItems.length}척 활동).`,
      );
    }

    if (hazmatToday.length > 0) {
      const berthSet = Array.from(
        new Set(hazmatToday.map((h) => `${h.voyage.prtAgNm} ${h.voyage.berth || '미확인'}`)),
      ).slice(0, 3);
      judgments.push(
        `[위험화물 감시] 위험화물운반선 ${hazmatToday.length}척(${hazmatToday.map((h) => h.voyage.vsslNm).slice(0, 3).join('·')}${hazmatToday.length > 3 ? ' 외' : ''})이 ${berthSet.join(', ')} 구역에 출입합니다${nightHazmat.length > 0 ? ` — 야간·새벽 ${nightHazmat.length}척 특별 감시 필요` : ''}.`,
      );
    } else {
      judgments.push(`[위험화물 감시] ${dutyDate} 기준 확인된 위험화물운반선 입출항은 없습니다.`);
    }

    if (tideCurrentAdvisories.length > 0) {
      judgments.push(`[조류·조석] ${tideCurrentAdvisories[0].headline}`);
    } else if (surgeEstimate.active) {
      judgments.push(`[기상·특보] ${surgeEstimate.headline}`);
    } else {
      judgments.push(`[해양 기상] ${effectiveWeatherOneLiner}`);
    }

    if (waitingVessels.length > 0 && judgments.length < 5) {
      judgments.push(
        `[정박·미출항] 현재 정박지 투묘 또는 출항 시각 미확인 선박 ${waitingVessels.length}척(${waitingVessels.map((w) => `${w.name}·${w.berth}`).slice(0, 2).join(', ')})이 있어 다음 교대(${nextShiftLabel}) 이동 여부를 확인해야 합니다.`,
      );
    }
  }

  return {
    dutyDate,
    todayKst,
    tomorrowKst,
    isTomorrowMode,
    isLatestFallback,
    availableDates,
    shift,
    shiftLabel,
    nextShiftLabel,
    timelineItems,
    ferryTimelineItems,
    disruptedFerries,
    hazmatToday,
    berthOverlaps,
    simultaneousEntries,
    tideCurrentAdvisories,
    exceptions,
    judgments: judgments.slice(0, 5),
    surgeEstimate,
    tomorrowPrep,
    weatherOneLiner: effectiveWeatherOneLiner,
    weatherIsAlert: effectiveWeatherIsAlert,
  };
}

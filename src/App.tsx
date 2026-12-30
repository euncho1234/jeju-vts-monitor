import { useEffect, useMemo, useState } from 'react';
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
} from 'chart.js';
import {
  BarChart3,
  Compass,
  Database,
  Moon,
  Radio,
  ShieldAlert,
  Sun,
} from 'lucide-react';
import { loadRealJejuSnapshot } from './data/loadSnapshot';
import { classifyCargoVessel, classifyHazmatCategory, normalizePortName } from './data/jejuPorts';
import type {
  CargoMonthlyStat,
  FilterState,
  HarborMonthlyStat,
  MarineWeatherDaily,
  SnapshotMetadata,
  VesselVoyageRecord,
} from './types/maritime';
import { buildVesselProfiles, filterVoyages } from './utils/vesselProfiler';
import { buildCongestionMatrix } from './utils/congestionAnalyzer';
import {
  buildWeatherCargoTimeline,
  detectAnomalies,
} from './utils/weatherCorrelation';
import {
  buildDutyBriefing,
  type AlertFeedbackRecord,
  type AlertThresholdConfig,
  type BackupMeta,
  type DailyObservationLog,
  type DutyExceptionAlert,
  type FerryStatus,
  type KmaWarningStatus,
  type MergeGuardStatus,
  type PortMisAutoSyncMeta,
  type PredictionAccuracyRecord,
  type ShiftWindow,
  type SyncLogEntry,
  type ThresholdHistoryEntry,
  type TideCurrentStatus,
  type WeatherForecastDailyItem,
} from './utils/dutyBriefingEngine';
import { DEFAULT_THRESHOLDS } from './utils/thresholdAndAccuracy';
import type {
  ReportPeriodType,
  SavedPeriodReportDraft,
} from './utils/periodReportGenerator';
import { calcStayHours } from './services/portMisApi';
import { TodayDutyTab } from './components/TodayDutyTab';
import { HazmatWatchTab } from './components/HazmatWatchTab';
import { StatsAndReportTab, type StatsSubTab } from './components/StatsAndReportTab';
import type { LiveSeaPoint } from './components/WeatherCargoTimelineTab';
import { DataHubModal } from './components/DataHubModal';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  BarController,
  LineElement,
  LineController,
  PointElement,
  Tooltip,
  Legend,
);

type PrimaryTab = 'duty' | 'hazmat-watch' | 'stats';

const LS_CLIENT_ID = 'jeju_vts_anon_client_id_v1';
const LS_VOTE_MAP = 'jeju_vts_alert_votes_v1';
const LS_FEEDBACK_LIST = 'jeju_vts_feedback_local_v1';
const LS_SAVED_REPORTS = 'jeju_vts_saved_reports_v1';
const LS_THRESHOLDS = 'jeju_vts_approved_thresholds_v1';

function getOrCreateClientId(): string {
  try {
    const existing = window.localStorage.getItem(LS_CLIENT_ID);
    if (existing) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `vts-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(LS_CLIENT_ID, generated);
    return generated;
  } catch {
    return `vts-session-${Date.now()}`;
  }
}

function readLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocalJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota error
  }
}

interface ServerSnapshotResponse {
  metadata?: SnapshotMetadata;
  voyages?: Array<Record<string, unknown>>;
  harborMonthly?: HarborMonthlyStat[];
  cargoMonthly?: CargoMonthlyStat[];
  weatherDaily?: MarineWeatherDaily[];
  weatherForecastDaily?: WeatherForecastDailyItem[];
  liveSeaConditions?: LiveSeaPoint[];
  weatherUpdatedAt?: string;
  portMisUpdatedAt?: string;
  portMisAutoSync?: PortMisAutoSyncMeta;
  kmaWarningStatus?: KmaWarningStatus;
  ferryStatus?: FerryStatus;
  tideCurrentStatus?: TideCurrentStatus;
  syncLogs?: SyncLogEntry[];
  dailyObservationLogs?: DailyObservationLog[];
  backupMeta?: BackupMeta;
  mergeGuardStatus?: MergeGuardStatus;
  approvedThresholds?: AlertThresholdConfig;
  thresholdHistory?: ThresholdHistoryEntry[];
  alertFeedbackRecords?: AlertFeedbackRecord[];
  predictionRecords?: PredictionAccuracyRecord[];
  savedReports?: Record<string, SavedPeriodReportDraft>;
  _adminSecretConfigured?: boolean;
}

function normalizeServerVoyages(rawList: Array<Record<string, unknown>>): VesselVoyageRecord[] {
  return rawList.map((v, idx) => {
    const vsslKndNm = String(v.vsslKndNm || '미기재');
    const cargoVolume = Number(v.cargoVolume || 0);
    const arrivalIso = String(v.aprtfEtryptDt || '');
    const depIso = String(v.tkoffDt || '');
    return {
      id: `${String(v.prtAgCd || '900')}-${String(v.etryptYear || '')}-${String(v.etryptCo || '')}-${String(v.clsgn || '')}-${idx}`,
      prtAgCd: String(v.prtAgCd || '900'),
      prtAgNm: normalizePortName(String(v.prtAgNm || '제주')),
      etryptYear: String(v.etryptYear || ''),
      etryptCo: String(v.etryptCo || ''),
      clsgn: String(v.clsgn || ''),
      vsslKndCd: String(v.vsslKndCd || ''),
      vsslKndNm,
      vsslNm: String(v.vsslNm || v.clsgn || '미상선박'),
      vsslGrtg: Number(v.vsslGrtg || 0),
      vsslNltyNm: String(v.vsslNltyNm || '미기재'),
      aprtfEtryptDt: arrivalIso,
      tkoffDt: depIso,
      harborEntrpsNm: String(v.harborEntrpsNm || '미기재'),
      berth: String(v.berth || ''),
      cargoVolume,
      primaryCargoItem: String(v.primaryCargoItem || ''),
      counterPort: String(v.counterPort || ''),
      stayHours: calcStayHours(arrivalIso, depIso),
      isCargoVessel: classifyCargoVessel(vsslKndNm) || cargoVolume > 0,
      controlEvents: [],
      cargoRecords: Array.isArray(v.cargoRecords)
        ? (v.cargoRecords as VesselVoyageRecord['cargoRecords'])
        : [],
      source: 'portmis-api',
    };
  });
}

export function App() {
  const initialSnapshot = useMemo(() => loadRealJejuSnapshot(), []);

  const [metadata, setMetadata] = useState<SnapshotMetadata>(initialSnapshot.metadata);
  const [voyages, setVoyages] = useState<VesselVoyageRecord[]>(initialSnapshot.voyages);
  const [harborMonthly, setHarborMonthly] = useState<HarborMonthlyStat[]>(
    initialSnapshot.harborMonthly,
  );
  const [cargoMonthly, setCargoMonthly] = useState<CargoMonthlyStat[]>(
    initialSnapshot.cargoMonthly,
  );
  const [weatherDaily, setWeatherDaily] = useState<MarineWeatherDaily[]>(
    initialSnapshot.weatherDaily,
  );
  const [weatherForecastDaily, setWeatherForecastDaily] = useState<WeatherForecastDailyItem[]>([]);
  const [liveSeaConditions, setLiveSeaConditions] = useState<LiveSeaPoint[]>([]);
  const [weatherUpdatedAt, setWeatherUpdatedAt] = useState<string>(
    initialSnapshot.metadata.fetchedAt,
  );
  const [portMisUpdatedAt, setPortMisUpdatedAt] = useState<string>(
    initialSnapshot.metadata.fetchedAt,
  );
  const [portMisAutoSync, setPortMisAutoSync] = useState<PortMisAutoSyncMeta | undefined>(undefined);
  const [kmaWarningStatus, setKmaWarningStatus] = useState<KmaWarningStatus | undefined>(undefined);
  const [ferryStatus, setFerryStatus] = useState<FerryStatus | undefined>(undefined);
  const [tideCurrentStatus, setTideCurrentStatus] = useState<TideCurrentStatus | undefined>(
    undefined,
  );
  const [syncLogs, setSyncLogs] = useState<SyncLogEntry[]>([]);
  const [dailyObservationLogs, setDailyObservationLogs] = useState<DailyObservationLog[]>([]);
  const [backupMeta, setBackupMeta] = useState<BackupMeta | undefined>(undefined);
  const [mergeGuardStatus, setMergeGuardStatus] = useState<MergeGuardStatus | undefined>(undefined);
  const [thresholds, setThresholds] = useState<AlertThresholdConfig>(() =>
    readLocalJson<AlertThresholdConfig>(LS_THRESHOLDS, DEFAULT_THRESHOLDS),
  );
  const [thresholdHistory, setThresholdHistory] = useState<ThresholdHistoryEntry[]>([]);
  const [feedbackRecords, setFeedbackRecords] = useState<AlertFeedbackRecord[]>(() =>
    readLocalJson<AlertFeedbackRecord[]>(LS_FEEDBACK_LIST, []),
  );
  const [localVoteMap, setLocalVoteMap] = useState<Record<string, 'useful' | 'false_positive'>>(() =>
    readLocalJson<Record<string, 'useful' | 'false_positive'>>(LS_VOTE_MAP, {}),
  );
  const [predictionRecords, setPredictionRecords] = useState<PredictionAccuracyRecord[]>([]);
  const [savedReports, setSavedReports] = useState<Record<string, SavedPeriodReportDraft>>(() =>
    readLocalJson<Record<string, SavedPeriodReportDraft>>(LS_SAVED_REPORTS, {}),
  );
  const [adminSecretRequired, setAdminSecretRequired] = useState<boolean>(false);
  const [snapshotLoading, setSnapshotLoading] = useState<boolean>(true);
  const [statusBanner, setStatusBanner] = useState<string>('');

  const [activeTab, setActiveTab] = useState<PrimaryTab>('duty');
  const [statsSubTab, setStatsSubTab] = useState<StatsSubTab>('congestion');
  const [selectedClsgn, setSelectedClsgn] = useState<string>('');
  const [selectedHazmatClsgn, setSelectedHazmatClsgn] = useState<string>('');
  const [dutyDate, setDutyDate] = useState<string>('');
  const [shift, setShift] = useState<ShiftWindow>('all');
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [dataHubOpen, setDataHubOpen] = useState<boolean>(false);

  const [filters, setFilters] = useState<FilterState>({
    port: 'ALL',
    vesselScope: 'cargo',
    vesselType: 'ALL',
    startDate: initialSnapshot.metadata.voyagePeriod.start,
    endDate: initialSnapshot.metadata.voyagePeriod.end,
    search: '',
    waveThreshold: 2.0,
    windThreshold: 14.0,
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  const applyServerSnapshot = (data: ServerSnapshotResponse) => {
    if (data.metadata) setMetadata(data.metadata);
    if (Array.isArray(data.voyages) && data.voyages.length > 0) {
      const normalized = normalizeServerVoyages(data.voyages);
      setVoyages(normalized);
      const dates = normalized
        .map((v) => (v.aprtfEtryptDt || v.tkoffDt).slice(0, 10))
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
        .sort();
      if (dates.length > 0) {
        setFilters((prev) => ({
          ...prev,
          startDate: dates[0],
          endDate: dates[dates.length - 1],
        }));
      }
    }
    if (Array.isArray(data.harborMonthly) && data.harborMonthly.length > 0) {
      setHarborMonthly(data.harborMonthly);
    }
    if (Array.isArray(data.cargoMonthly)) setCargoMonthly(data.cargoMonthly);
    if (Array.isArray(data.weatherDaily) && data.weatherDaily.length > 0) {
      setWeatherDaily(data.weatherDaily);
    }
    if (Array.isArray(data.weatherForecastDaily)) {
      setWeatherForecastDaily(data.weatherForecastDaily);
    }
    if (Array.isArray(data.liveSeaConditions)) setLiveSeaConditions(data.liveSeaConditions);
    if (data.weatherUpdatedAt) setWeatherUpdatedAt(data.weatherUpdatedAt);
    if (data.portMisUpdatedAt) setPortMisUpdatedAt(data.portMisUpdatedAt);
    if (data.portMisAutoSync) setPortMisAutoSync(data.portMisAutoSync);
    if (data.kmaWarningStatus) setKmaWarningStatus(data.kmaWarningStatus);
    if (data.ferryStatus) setFerryStatus(data.ferryStatus);
    if (data.tideCurrentStatus) setTideCurrentStatus(data.tideCurrentStatus);
    if (Array.isArray(data.syncLogs)) setSyncLogs(data.syncLogs);
    if (Array.isArray(data.dailyObservationLogs)) {
      setDailyObservationLogs(data.dailyObservationLogs);
    }
    if (data.backupMeta) setBackupMeta(data.backupMeta);
    if (data.mergeGuardStatus) setMergeGuardStatus(data.mergeGuardStatus);
    if (data.approvedThresholds) {
      setThresholds({ ...DEFAULT_THRESHOLDS, ...data.approvedThresholds });
    }
    if (Array.isArray(data.thresholdHistory)) setThresholdHistory(data.thresholdHistory);
    if (Array.isArray(data.alertFeedbackRecords) && data.alertFeedbackRecords.length > 0) {
      setFeedbackRecords(data.alertFeedbackRecords);
    }
    if (Array.isArray(data.predictionRecords)) setPredictionRecords(data.predictionRecords);
    if (data.savedReports && typeof data.savedReports === 'object') {
      setSavedReports((prev) => ({ ...prev, ...data.savedReports }));
    }
    if (typeof data._adminSecretConfigured === 'boolean') {
      setAdminSecretRequired(data._adminSecretConfigured);
    }
  };

  // Load live snapshot from Vercel API / data-live immediately with 1 automatic retry
  useEffect(() => {
    let active = true;
    const loadSnapshot = async () => {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await fetch('/api/snapshot');
          if (res.ok) {
            const data = (await res.json()) as ServerSnapshotResponse;
            if (active && data) {
              applyServerSnapshot(data);
              break;
            }
          }
        } catch {
          // Retry once after short delay
        }
        if (attempt === 0) await new Promise((r) => setTimeout(r, 800));
      }
      if (active) setSnapshotLoading(false);
    };
    loadSnapshot();
    return () => {
      active = false;
    };
  }, []);

  const handleRefreshLiveWeather = async () => {
    const res = await fetch('/api/sync/weather', { method: 'POST' });
    if (!res.ok) throw new Error(`기상 갱신 실패 (HTTP ${res.status})`);
    const data = (await res.json()) as {
      liveSeaConditions?: LiveSeaPoint[];
      weatherUpdatedAt?: string;
      syncLogs?: SyncLogEntry[];
      dailyObservationLogs?: DailyObservationLog[];
    };
    if (Array.isArray(data.liveSeaConditions)) setLiveSeaConditions(data.liveSeaConditions);
    if (data.weatherUpdatedAt) setWeatherUpdatedAt(data.weatherUpdatedAt);
    if (Array.isArray(data.syncLogs)) setSyncLogs(data.syncLogs);
    if (Array.isArray(data.dailyObservationLogs)) {
      setDailyObservationLogs(data.dailyObservationLogs);
    }
  };

  const handleRefreshAutoSync = async () => {
    const res = await fetch('/api/sync/auto', { method: 'POST' });
    if (!res.ok) throw new Error(`자동 동기화 실행 실패 (HTTP ${res.status})`);
    const data = (await res.json()) as { ok?: boolean; snapshot?: ServerSnapshotResponse };
    if (data.snapshot) applyServerSnapshot(data.snapshot);
  };

  const handleSubmitAnonymousFeedback = async (
    alert: DutyExceptionAlert,
    targetDate: string,
    verdict: 'useful' | 'false_positive',
  ) => {
    const voteKey = `${targetDate}::${alert.id}`;
    const prevVote = localVoteMap[voteKey];
    if (prevVote === verdict) return;

    const nextVoteMap = { ...localVoteMap, [voteKey]: verdict };
    setLocalVoteMap(nextVoteMap);
    writeLocalJson(LS_VOTE_MAP, nextVoteMap);

    // Optimistically update local feedback list (deduped by voteKey)
    const nowIso = new Date().toISOString();
    setFeedbackRecords((prev) => {
      const idx = prev.findIndex((r) => r.alertId === alert.id && r.dutyDate === targetDate);
      let next: AlertFeedbackRecord[];
      if (idx >= 0) {
        next = prev.map((r, i) =>
          i === idx ? { ...r, verdict, updatedAt: nowIso } : r,
        );
      } else {
        next = [
          {
            alertId: alert.id,
            dutyDate: targetDate,
            category: alert.category,
            verdict,
            headline: alert.headline,
            updatedAt: nowIso,
          },
          ...prev,
        ].slice(0, 500);
      }
      writeLocalJson(LS_FEEDBACK_LIST, next);
      return next;
    });

    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: getOrCreateClientId(),
          alertId: alert.id,
          dutyDate: targetDate,
          category: alert.category,
          verdict,
          headline: alert.headline,
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          alertFeedbackRecords?: AlertFeedbackRecord[];
          dailyObservationLogs?: DailyObservationLog[];
        };
        if (Array.isArray(json.alertFeedbackRecords)) {
          setFeedbackRecords(json.alertFeedbackRecords);
          writeLocalJson(LS_FEEDBACK_LIST, json.alertFeedbackRecords);
        }
        if (Array.isArray(json.dailyObservationLogs)) {
          setDailyObservationLogs(json.dailyObservationLogs);
        }
      }
    } catch {
      // Keep local deduplicated record cleanly when offline
    }
  };

  const handleSaveEditedReport = async (draft: {
    periodKey: string;
    periodType: ReportPeriodType;
    autoText: string;
    editedText: string;
  }): Promise<{ persisted: 'server' | 'local' }> => {
    const nowIso = new Date().toISOString();
    const record: SavedPeriodReportDraft = { ...draft, updatedAt: nowIso };
    const nextLocal = { ...savedReports, [draft.periodKey]: record };
    setSavedReports(nextLocal);
    writeLocalJson(LS_SAVED_REPORTS, nextLocal);

    try {
      const res = await fetch('/api/admin/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save-report', ...draft }),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          persisted?: 'server' | 'local';
          savedReports?: Record<string, SavedPeriodReportDraft>;
        };
        if (json.savedReports) {
          const merged = { ...nextLocal, ...json.savedReports };
          setSavedReports(merged);
          writeLocalJson(LS_SAVED_REPORTS, merged);
        }
        return { persisted: json.persisted === 'server' ? 'server' : 'local' };
      }
    } catch {
      // Local persistence already succeeded
    }
    return { persisted: 'local' };
  };

  const handleApproveThreshold = async (params: {
    key: keyof AlertThresholdConfig;
    newValue: number;
    reason: string;
    adminSecret: string;
  }): Promise<string> => {
    const res = await fetch('/api/admin/actions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(params.adminSecret ? { 'x-admin-secret': params.adminSecret } : {}),
      },
      body: JSON.stringify({
        action: 'approve-threshold',
        key: params.key,
        newValue: params.newValue,
        reason: params.reason,
      }),
    });
    const json = (await res.json()) as {
      ok?: boolean;
      error?: string;
      persisted?: string;
      approvedThresholds?: AlertThresholdConfig;
      thresholdHistory?: ThresholdHistoryEntry[];
    };
    if (!res.ok || !json.ok) {
      throw new Error(json.error || `임계값 승인 실패 (HTTP ${res.status})`);
    }
    if (json.approvedThresholds) {
      setThresholds(json.approvedThresholds);
      writeLocalJson(LS_THRESHOLDS, json.approvedThresholds);
    }
    if (Array.isArray(json.thresholdHistory)) setThresholdHistory(json.thresholdHistory);
    return `관리자 승인 완료: ${params.key} = ${params.newValue} (${json.persisted === 'server' ? '서버 반영' : '현재 브라우저 반영'})`;
  };

  const handleRestoreBackup = async (adminSecret: string): Promise<string> => {
    const res = await fetch('/api/admin/actions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(adminSecret ? { 'x-admin-secret': adminSecret } : {}),
      },
      body: JSON.stringify({ action: 'restore-backup' }),
    });
    const json = (await res.json()) as {
      ok?: boolean;
      error?: string;
      persisted?: string;
      snapshot?: ServerSnapshotResponse;
    };
    if (!res.ok || !json.ok) {
      throw new Error(json.error || `백업 복구 실패 (HTTP ${res.status})`);
    }
    if (json.snapshot) applyServerSnapshot(json.snapshot);
    return `1세대 백업(backup_prev)으로 복구 완료 (${json.persisted === 'server' ? '서버 반영' : '현재 세션 반영'})`;
  };

  const availablePorts = useMemo(
    () => Array.from(new Set(voyages.map((v) => v.prtAgNm))).filter(Boolean).sort(),
    [voyages],
  );

  const availableVesselTypes = useMemo(
    () => Array.from(new Set(voyages.map((v) => v.vsslKndNm))).filter(Boolean).sort(),
    [voyages],
  );

  const allProfiles = useMemo(() => buildVesselProfiles(voyages), [voyages]);

  const dutyScopedVoyages = useMemo(
    () => (filters.port === 'ALL' ? voyages : voyages.filter((v) => v.prtAgNm === filters.port)),
    [voyages, filters.port],
  );

  const dutyBriefing = useMemo(
    () =>
      buildDutyBriefing({
        allVoyages: voyages,
        scopedVoyages: dutyScopedVoyages,
        profiles: allProfiles,
        weatherDaily,
        weatherForecastDaily,
        liveSeaConditions,
        kmaWarningStatus,
        ferryStatus,
        tideCurrentStatus,
        portFilter: filters.port,
        requestedDate: dutyDate,
        shift,
        waveThreshold: filters.waveThreshold,
        windThreshold: filters.windThreshold,
        thresholds,
      }),
    [
      voyages,
      dutyScopedVoyages,
      allProfiles,
      weatherDaily,
      weatherForecastDaily,
      liveSeaConditions,
      kmaWarningStatus,
      ferryStatus,
      tideCurrentStatus,
      filters.port,
      dutyDate,
      shift,
      filters.waveThreshold,
      filters.windThreshold,
      thresholds,
    ],
  );

  const filteredVoyages = useMemo(() => filterVoyages(voyages, filters), [voyages, filters]);
  const profiles = useMemo(() => buildVesselProfiles(filteredVoyages), [filteredVoyages]);
  const hazmatCount = useMemo(
    () => filteredVoyages.filter((v) => Boolean(classifyHazmatCategory(v.vsslKndNm))).length,
    [filteredVoyages],
  );
  const hazmatVesselCount = useMemo(
    () => profiles.filter((p) => Boolean(classifyHazmatCategory(p.vsslKndNm))).length,
    [profiles],
  );

  const weatherZoneId =
    filters.port === '제주' ? '900' : filters.port === '서귀포' ? '901' : 'ALL';

  const weatherAnalysis = useMemo(
    () =>
      buildWeatherCargoTimeline(
        filteredVoyages,
        weatherDaily,
        weatherZoneId,
        filters.waveThreshold,
        filters.windThreshold,
      ),
    [filteredVoyages, weatherDaily, weatherZoneId, filters.waveThreshold, filters.windThreshold],
  );

  const congestionSummary = useMemo(
    () => buildCongestionMatrix(filteredVoyages, 'arrival'),
    [filteredVoyages],
  );

  const anomalies = useMemo(() => detectAnomalies(filteredVoyages), [filteredVoyages]);

  const kpi = useMemo(() => {
    const totalCalls = filteredVoyages.length;
    const uniqueVessels = profiles.length;
    const totalGt = Math.round(filteredVoyages.reduce((s, v) => s + v.vsslGrtg, 0));
    const reportedCargoCount = filteredVoyages.filter((v) => v.cargoVolume > 0).length;
    const totalCargo = Math.round(filteredVoyages.reduce((s, v) => s + v.cargoVolume, 0));
    const totalTeu = Math.round(filteredVoyages.reduce((s, v) => s + (v.teu || 0), 0));
    const stayList = filteredVoyages
      .map((v) => v.stayHours)
      .filter((h): h is number => h !== null);
    const avgStay =
      stayList.length > 0
        ? Math.round((stayList.reduce((s, h) => s + h, 0) / stayList.length) * 10) / 10
        : null;
    return {
      totalCalls,
      uniqueVessels,
      totalGt,
      reportedCargoCount,
      totalCargo,
      totalTeu,
      avgStay,
    };
  }, [filteredVoyages, profiles]);

  const handleImportVoyages = (
    records: VesselVoyageRecord[],
    mode: 'replace' | 'append',
    label: string,
  ) => {
    const next = mode === 'replace' ? records : [...records, ...voyages];
    setVoyages(next);
    setStatusBanner(label);
  };

  const handleOpenHazmatResponse = (clsgn: string) => {
    setSelectedHazmatClsgn(clsgn);
    setActiveTab('hazmat-watch');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenVesselHistory = (clsgn: string) => {
    setSelectedClsgn(clsgn);
    setStatsSubTab('vessels');
    setActiveTab('stats');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenCumulativeHazmatStats = () => {
    setStatsSubTab('hazmat-stats');
    setActiveTab('stats');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="app-shell">
      {/* Top Command Header (Public Access — Zero Login Controls) */}
      <header className="top-header">
        <div className="header-inner">
          <div className="brand-block">
            <div className="brand-mark" aria-hidden="true">
              <Compass size={20} />
            </div>
            <div>
              <h1 className="brand-title">제주광역VTS 해상교통·위험화물 관제지원</h1>
              <p className="brand-subtitle">
                <span className="abbr-hint" title="Vessel Traffic Service, 해상교통관제">
                  VTS
                </span>{' '}
                당직 판단 · 위험화물선 초기 대응 · Port-MIS 실데이터 기반
              </p>
            </div>
          </div>

          <div className="header-actions">
            <button
              id="btn-open-data-hub"
              type="button"
              className="btn"
              onClick={() => setDataHubOpen(true)}
            >
              <Database size={14} /> 비상 동기화 · 업로드
            </button>

            <button
              id="btn-theme-toggle"
              type="button"
              className="btn"
              onClick={() => setDarkMode((d) => !d)}
              title="야간 관제실용 저휘도 화면 전환"
            >
              {darkMode ? <Sun size={14} /> : <Moon size={14} />}
              {darkMode ? '주간 화면' : '야간 저휘도'}
            </button>
          </div>
        </div>

        {/* 3-Tab Duty-First Desktop Navigation */}
        <nav className="nav-strip desktop-nav-strip" aria-label="주요 관제 메뉴">
          <button
            id="tab-duty"
            type="button"
            className={`nav-tab ${activeTab === 'duty' ? 'active' : ''}`}
            onClick={() => setActiveTab('duty')}
          >
            <Radio size={15} /> 오늘 당직
            {dutyBriefing.exceptions.length > 0 && (
              <span className="nav-count nav-count-alert tabular">
                예외 {dutyBriefing.exceptions.length}
              </span>
            )}
          </button>

          <button
            id="tab-hazmat-watch"
            type="button"
            className={`nav-tab ${activeTab === 'hazmat-watch' ? 'active' : ''}`}
            onClick={() => setActiveTab('hazmat-watch')}
          >
            <ShieldAlert size={15} /> 위험화물 감시
            <span
              className={`nav-count tabular ${
                dutyBriefing.hazmatToday.length > 0 ? 'nav-count-alert' : ''
              }`}
            >
              {dutyBriefing.hazmatToday.length}척
            </span>
          </button>

          <button
            id="tab-stats"
            type="button"
            className={`nav-tab ${activeTab === 'stats' ? 'active' : ''}`}
            onClick={() => setActiveTab('stats')}
          >
            <BarChart3 size={15} /> 통계 · 보고
            <span className="nav-count tabular">월간·분기·백업</span>
          </button>
        </nav>
      </header>

      {/* Main Content */}
      <main className="main-content">
        {statusBanner && (
          <div
            role="alert"
            style={{
              marginBottom: '14px',
              padding: '10px 14px',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--accent-teal-soft)',
              border: '1px solid var(--border-subtle)',
              fontSize: '13px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '10px',
              flexWrap: 'wrap',
            }}
          >
            <span>{statusBanner}</span>
            <button type="button" className="btn btn-sm" onClick={() => setStatusBanner('')}>
              닫기
            </button>
          </div>
        )}

        {activeTab === 'duty' && (
          <TodayDutyTab
            briefing={dutyBriefing}
            portFilter={filters.port}
            availablePorts={availablePorts}
            onChangePort={(p) => setFilters((f) => ({ ...f, port: p }))}
            onChangeDate={setDutyDate}
            onChangeShift={setShift}
            portMisUpdatedAt={portMisUpdatedAt}
            weatherUpdatedAt={weatherUpdatedAt}
            portMisAutoSync={portMisAutoSync}
            kmaWarningStatus={kmaWarningStatus}
            ferryStatus={ferryStatus}
            tideCurrentStatus={tideCurrentStatus}
            mergeGuardStatus={mergeGuardStatus}
            syncLogs={syncLogs}
            dailyObservationLogs={dailyObservationLogs}
            feedbackRecords={feedbackRecords}
            localVoteMap={localVoteMap}
            onSubmitAnonymousFeedback={handleSubmitAnonymousFeedback}
            onOpenDataHub={() => setDataHubOpen(true)}
            onRefreshAutoSync={handleRefreshAutoSync}
            onOpenHazmatResponse={handleOpenHazmatResponse}
            onOpenVesselHistory={handleOpenVesselHistory}
            snapshotLoading={snapshotLoading}
          />
        )}

        {activeTab === 'hazmat-watch' && (
          <HazmatWatchTab
            briefing={dutyBriefing}
            allProfiles={allProfiles}
            selectedClsgn={selectedHazmatClsgn}
            onSelectClsgn={setSelectedHazmatClsgn}
            portMisUpdatedAt={portMisUpdatedAt}
            weatherUpdatedAt={weatherUpdatedAt}
            liveSeaConditions={liveSeaConditions}
            kmaWarningStatus={kmaWarningStatus}
            tideCurrentStatus={tideCurrentStatus}
            onOpenCumulativeHazmatStats={handleOpenCumulativeHazmatStats}
          />
        )}

        {activeTab === 'stats' && (
          <StatsAndReportTab
            subTab={statsSubTab}
            onChangeSubTab={setStatsSubTab}
            filters={filters}
            onChangeFilters={setFilters}
            availablePorts={availablePorts}
            availableVesselTypes={availableVesselTypes}
            allVoyages={voyages}
            filteredVoyages={filteredVoyages}
            profiles={profiles}
            hazmatCount={hazmatCount}
            hazmatVesselCount={hazmatVesselCount}
            kpi={kpi}
            topVolSlot={congestionSummary.volumePeakSlots[0]}
            weatherAnalysis={weatherAnalysis}
            harborMonthly={harborMonthly}
            cargoMonthly={cargoMonthly}
            weatherDaily={weatherDaily}
            dailyObservationLogs={dailyObservationLogs}
            liveSeaConditions={liveSeaConditions}
            weatherUpdatedAt={weatherUpdatedAt}
            onRefreshLiveWeather={handleRefreshLiveWeather}
            anomalies={anomalies}
            metadata={metadata}
            selectedClsgn={selectedClsgn}
            onSelectClsgn={setSelectedClsgn}
            darkMode={darkMode}
            thresholds={thresholds}
            thresholdHistory={thresholdHistory}
            feedbackRecords={feedbackRecords}
            predictionRecords={predictionRecords}
            backupMeta={backupMeta}
            mergeGuardStatus={mergeGuardStatus}
            adminSecretRequired={adminSecretRequired}
            savedReports={savedReports}
            onSaveEditedReport={handleSaveEditedReport}
            onApproveThreshold={handleApproveThreshold}
            onRestoreBackup={handleRestoreBackup}
          />
        )}
      </main>

      {/* Mobile One-Hand Bottom Navigation Bar (min 48px touch targets) */}
      <nav className="mobile-bottom-bar" aria-label="모바일 하단 빠른 메뉴">
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'duty' ? 'active' : ''}`}
          onClick={() => setActiveTab('duty')}
        >
          <Radio size={18} />
          <span>오늘 당직</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'hazmat-watch' ? 'active' : ''}`}
          onClick={() => setActiveTab('hazmat-watch')}
        >
          <ShieldAlert size={18} />
          <span>위험화물({dutyBriefing.hazmatToday.length})</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'stats' ? 'active' : ''}`}
          onClick={() => setActiveTab('stats')}
        >
          <BarChart3 size={18} />
          <span>통계·보고</span>
        </button>
      </nav>

      {/* Emergency Manual Sync & Excel Upload Modal */}
      <DataHubModal
        open={dataHubOpen}
        onClose={() => setDataHubOpen(false)}
        onPortMisSynced={(rawSnap, summaryText) => {
          if (rawSnap && typeof rawSnap === 'object') {
            applyServerSnapshot(rawSnap as ServerSnapshotResponse);
          }
          setStatusBanner(summaryText);
        }}
        onRefreshWeather={handleRefreshLiveWeather}
        onImportVoyages={handleImportVoyages}
        weatherUpdatedAt={weatherUpdatedAt}
        portMisUpdatedAt={portMisUpdatedAt}
      />
    </div>
  );
}
export default App;

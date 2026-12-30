import {
  Activity,
  FileText,
  Flame,
  Search,
  ShieldAlert,
  Ship,
  SlidersHorizontal,
  Waves,
} from 'lucide-react';
import type {
  AnomalyItem,
  CargoMonthlyStat,
  FilterState,
  HarborMonthlyStat,
  MarineWeatherDaily,
  SnapshotMetadata,
  VesselProfile,
  VesselVoyageRecord,
  WeatherRushEvent,
} from '../types/maritime';
import type {
  AlertFeedbackRecord,
  AlertThresholdConfig,
  BackupMeta,
  DailyObservationLog,
  MergeGuardStatus,
  PredictionAccuracyRecord,
  ThresholdHistoryEntry,
} from '../utils/dutyBriefingEngine';
import type {
  ReportPeriodType,
  SavedPeriodReportDraft,
} from '../utils/periodReportGenerator';
import type { DailyTimelinePoint } from '../utils/weatherCorrelation';
import { CongestionHeatmapTab } from './CongestionHeatmapTab';
import { HazmatSafetyTab } from './HazmatSafetyTab';
import { VesselProfilerTab } from './VesselProfilerTab';
import { WeatherCargoTimelineTab, type LiveSeaPoint } from './WeatherCargoTimelineTab';
import { BriefingAndAuditTab } from './BriefingAndAuditTab';
import { ThresholdAccuracyBackupTab } from './ThresholdAccuracyBackupTab';

export type StatsSubTab =
  | 'congestion'
  | 'vessels'
  | 'weather'
  | 'hazmat-stats'
  | 'report'
  | 'governance';

interface StatsAndReportTabProps {
  subTab: StatsSubTab;
  onChangeSubTab: (tab: StatsSubTab) => void;
  filters: FilterState;
  onChangeFilters: (updater: (prev: FilterState) => FilterState) => void;
  availablePorts: string[];
  availableVesselTypes: string[];
  allVoyages: VesselVoyageRecord[];
  filteredVoyages: VesselVoyageRecord[];
  profiles: VesselProfile[];
  hazmatCount: number;
  hazmatVesselCount: number;
  kpi: {
    totalCalls: number;
    uniqueVessels: number;
    totalGt: number;
    reportedCargoCount: number;
    totalCargo: number;
    totalTeu: number;
    avgStay: number | null;
  };
  topVolSlot: { dayLabel: string; hour: number; count: number; volume: number } | undefined;
  weatherAnalysis: {
    timeline: DailyTimelinePoint[];
    rushEvents: WeatherRushEvent[];
    rushDates: Set<string>;
    badWeatherDates: Set<string>;
    normalAvgCalls: number;
    badWeatherAvgCalls: number;
  };
  harborMonthly: HarborMonthlyStat[];
  cargoMonthly: CargoMonthlyStat[];
  weatherDaily: MarineWeatherDaily[];
  dailyObservationLogs: DailyObservationLog[];
  liveSeaConditions: LiveSeaPoint[];
  weatherUpdatedAt: string;
  onRefreshLiveWeather: () => Promise<void>;
  anomalies: AnomalyItem[];
  metadata: SnapshotMetadata;
  selectedClsgn: string;
  onSelectClsgn: (clsgn: string) => void;
  darkMode: boolean;
  thresholds: AlertThresholdConfig;
  thresholdHistory: ThresholdHistoryEntry[];
  feedbackRecords: AlertFeedbackRecord[];
  predictionRecords: PredictionAccuracyRecord[];
  backupMeta?: BackupMeta;
  mergeGuardStatus?: MergeGuardStatus;
  adminSecretRequired: boolean;
  savedReports: Record<string, SavedPeriodReportDraft>;
  onSaveEditedReport: (draft: {
    periodKey: string;
    periodType: ReportPeriodType;
    autoText: string;
    editedText: string;
  }) => Promise<{ persisted: 'server' | 'local' }>;
  onApproveThreshold: (params: {
    key: keyof AlertThresholdConfig;
    newValue: number;
    reason: string;
    adminSecret: string;
  }) => Promise<string>;
  onRestoreBackup: (adminSecret: string) => Promise<string>;
}

export function StatsAndReportTab({
  subTab,
  onChangeSubTab,
  filters,
  onChangeFilters,
  availablePorts,
  availableVesselTypes,
  allVoyages,
  filteredVoyages,
  profiles,
  hazmatCount,
  hazmatVesselCount,
  kpi,
  topVolSlot,
  weatherAnalysis,
  harborMonthly,
  cargoMonthly,
  weatherDaily,
  dailyObservationLogs,
  liveSeaConditions,
  weatherUpdatedAt,
  onRefreshLiveWeather,
  anomalies,
  metadata,
  selectedClsgn,
  onSelectClsgn,
  darkMode,
  thresholds,
  thresholdHistory,
  feedbackRecords,
  predictionRecords,
  backupMeta,
  mergeGuardStatus,
  adminSecretRequired,
  savedReports,
  onSaveEditedReport,
  onApproveThreshold,
  onRestoreBackup,
}: StatsAndReportTabProps) {
  return (
    <div className="stack-lg">
      {/* Sub-Navigation for Isolated Historical Statistics, Period Reports, & Governance */}
      <section className="panel" aria-label="통계·보고 세부 메뉴">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">통계 · 이력 · 월간·분기 보고 · 임계값 관리</h2>
            <p className="panel-subtitle">
              90일 혼잡 패턴, 12개월 공식 실적, 선박별 과거 이력, 월간·분기 자동 보고, 임계값·예측 정확도 및 1세대 백업 복구를 관리합니다
            </p>
          </div>
          <div className="segmented" style={{ flexWrap: 'wrap' }}>
            <button
              type="button"
              className={subTab === 'congestion' ? 'active' : ''}
              onClick={() => onChangeSubTab('congestion')}
            >
              <Flame size={13} style={{ verticalAlign: '-2px', marginRight: '4px' }} />
              혼잡 패턴
            </button>
            <button
              type="button"
              className={subTab === 'vessels' ? 'active' : ''}
              onClick={() => onChangeSubTab('vessels')}
            >
              <Ship size={13} style={{ verticalAlign: '-2px', marginRight: '4px' }} />
              선박 이력 ({profiles.length})
            </button>
            <button
              type="button"
              className={subTab === 'weather' ? 'active' : ''}
              onClick={() => onChangeSubTab('weather')}
            >
              <Waves size={13} style={{ verticalAlign: '-2px', marginRight: '4px' }} />
              90일 기상·12개월 실적
            </button>
            <button
              type="button"
              className={subTab === 'hazmat-stats' ? 'active' : ''}
              onClick={() => onChangeSubTab('hazmat-stats')}
            >
              <ShieldAlert size={13} style={{ verticalAlign: '-2px', marginRight: '4px' }} />
              위험화물 누적 ({hazmatVesselCount}척)
            </button>
            <button
              id="subtab-period-report"
              type="button"
              className={subTab === 'report' ? 'active' : ''}
              onClick={() => onChangeSubTab('report')}
            >
              <FileText size={13} style={{ verticalAlign: '-2px', marginRight: '4px' }} />
              월간·분기 보고·검수 ({anomalies.length})
            </button>
            <button
              id="subtab-governance"
              type="button"
              className={subTab === 'governance' ? 'active' : ''}
              onClick={() => onChangeSubTab('governance')}
            >
              <SlidersHorizontal size={13} style={{ verticalAlign: '-2px', marginRight: '4px' }} />
              임계값·예측·백업
            </button>
          </div>
        </div>

        {/* Isolated Multi-Filter Ribbon */}
        <div className="filter-ribbon" style={{ borderBottom: 'none' }}>
          <div className="filter-inner" style={{ padding: '10px 16px' }}>
            <div className="filter-group">
              <label className="filter-label" htmlFor="stats-filter-port">
                항만
              </label>
              <select
                id="stats-filter-port"
                className="select-control"
                value={filters.port}
                onChange={(e) => onChangeFilters((f) => ({ ...f, port: e.target.value }))}
              >
                <option value="ALL">전체 ({availablePorts.join('·')})</option>
                {availablePorts.map((p) => (
                  <option key={p} value={p}>
                    {p}항
                  </option>
                ))}
              </select>
            </div>

            <div className="segmented" role="group" aria-label="선박 범위">
              <button
                type="button"
                className={filters.vesselScope === 'cargo' ? 'active' : ''}
                onClick={() =>
                  onChangeFilters((f) => ({ ...f, vesselScope: 'cargo', vesselType: 'ALL' }))
                }
              >
                화물·위험물선
              </button>
              <button
                type="button"
                className={filters.vesselScope === 'all' ? 'active' : ''}
                onClick={() =>
                  onChangeFilters((f) => ({ ...f, vesselScope: 'all', vesselType: 'ALL' }))
                }
              >
                전체 선박
              </button>
              <button
                type="button"
                className={filters.vesselScope === 'non-cargo' ? 'active' : ''}
                onClick={() =>
                  onChangeFilters((f) => ({ ...f, vesselScope: 'non-cargo', vesselType: 'ALL' }))
                }
              >
                크루즈·기타
              </button>
            </div>

            <div className="filter-group">
              <label className="filter-label" htmlFor="stats-filter-vtype">
                세부 선종
              </label>
              <select
                id="stats-filter-vtype"
                className="select-control"
                value={filters.vesselType}
                onChange={(e) => onChangeFilters((f) => ({ ...f, vesselType: e.target.value }))}
              >
                <option value="ALL">전체 선종</option>
                {availableVesselTypes.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div className="filter-group">
              <label className="filter-label" htmlFor="stats-filter-start">
                기간
              </label>
              <input
                id="stats-filter-start"
                type="date"
                className="input-control tabular"
                value={filters.startDate}
                onChange={(e) => onChangeFilters((f) => ({ ...f, startDate: e.target.value }))}
              />
              <span style={{ color: 'var(--text-muted)' }}>~</span>
              <input
                id="stats-filter-end"
                type="date"
                className="input-control tabular"
                value={filters.endDate}
                onChange={(e) => onChangeFilters((f) => ({ ...f, endDate: e.target.value }))}
              />
            </div>

            <div className="search-box">
              <Search size={14} />
              <input
                id="stats-filter-search"
                type="search"
                className="input-control"
                placeholder="선명 · 호출부호 · 선석 · 품목 검색"
                value={filters.search}
                onChange={(e) => onChangeFilters((f) => ({ ...f, search: e.target.value }))}
              />
            </div>
          </div>
        </div>
      </section>

      {/* Historical Summary KPI Strip */}
      <section className="kpi-grid" style={{ marginBottom: 0 }} aria-label="기간 누적 통계 요약">
        <div className="kpi-card">
          <div className="kpi-label">
            <span>최다 물동량 혼잡 시간대</span>
            <Flame size={14} style={{ color: 'var(--alert-red)' }} />
          </div>
          <div className="kpi-value tabular">
            {topVolSlot
              ? `${topVolSlot.dayLabel} ${String(topVolSlot.hour).padStart(2, '0')}시`
              : '-'}
            <span className="kpi-unit">{topVolSlot ? `(${topVolSlot.count}척)` : ''}</span>
          </div>
          <div className="kpi-sub tabular">
            {topVolSlot
              ? `물동량 ${Math.round(topVolSlot.volume).toLocaleString()} R/T 집중`
              : '혼잡 데이터 없음'}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>위험화물운반선 누적</span>
            <ShieldAlert size={14} style={{ color: 'var(--alert-amber)' }} />
          </div>
          <div className="kpi-value tabular">
            {hazmatCount.toLocaleString()}
            <span className="kpi-unit">항차</span>
          </div>
          <div className="kpi-sub tabular">
            유조선·LPG·케미컬 {hazmatVesselCount}척 중점 안전관리
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>내항화물 신고 물동량</span>
            <Ship size={14} style={{ color: 'var(--accent-teal)' }} />
          </div>
          <div className="kpi-value tabular">
            {kpi.totalCargo.toLocaleString()}
            <span className="kpi-unit">R/T</span>
          </div>
          <div className="kpi-sub tabular">
            화물신고 연계 {kpi.reportedCargoCount.toLocaleString()}항차
            {kpi.totalTeu > 0 ? ` · ${kpi.totalTeu.toLocaleString()} TEU` : ''}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>관제 입출항 총괄</span>
            <Activity size={14} style={{ color: 'var(--brand-primary)' }} />
          </div>
          <div className="kpi-value tabular">
            {kpi.totalCalls.toLocaleString()}
            <span className="kpi-unit">항차</span>
          </div>
          <div className="kpi-sub tabular">
            고유 {kpi.uniqueVessels}척 · 누적 {kpi.totalGt.toLocaleString()} GT · 체류{' '}
            {kpi.avgStay !== null ? `${kpi.avgStay}h` : '-'}
          </div>
        </div>
      </section>

      {/* Active Historical Sub-Tab */}
      {subTab === 'congestion' && (
        <CongestionHeatmapTab
          voyages={filteredVoyages}
          rushDates={weatherAnalysis.rushDates}
          badWeatherDates={weatherAnalysis.badWeatherDates}
          darkMode={darkMode}
        />
      )}
      {subTab === 'vessels' && (
        <VesselProfilerTab
          profiles={profiles}
          darkMode={darkMode}
          selectedClsgn={selectedClsgn}
          onSelectClsgn={onSelectClsgn}
        />
      )}
      {subTab === 'weather' && (
        <WeatherCargoTimelineTab
          timeline={weatherAnalysis.timeline}
          rushEvents={weatherAnalysis.rushEvents}
          normalAvgCalls={weatherAnalysis.normalAvgCalls}
          badWeatherAvgCalls={weatherAnalysis.badWeatherAvgCalls}
          waveThreshold={filters.waveThreshold}
          windThreshold={filters.windThreshold}
          onChangeThresholds={(wave, wind) =>
            onChangeFilters((f) => ({ ...f, waveThreshold: wave, windThreshold: wind }))
          }
          harborMonthly={harborMonthly}
          voyages={filteredVoyages}
          weatherDaily={weatherDaily}
          liveSeaConditions={liveSeaConditions}
          weatherUpdatedAt={weatherUpdatedAt}
          onRefreshLiveWeather={onRefreshLiveWeather}
          darkMode={darkMode}
        />
      )}
      {subTab === 'hazmat-stats' && (
        <HazmatSafetyTab
          voyages={filteredVoyages}
          profiles={profiles}
          darkMode={darkMode}
        />
      )}
      {subTab === 'report' && (
        <BriefingAndAuditTab
          portFilter={filters.port}
          waveThreshold={filters.waveThreshold}
          windThreshold={filters.windThreshold}
          thresholds={thresholds}
          anomalies={anomalies}
          allVoyages={allVoyages}
          voyages={filteredVoyages}
          profiles={profiles}
          harborMonthly={harborMonthly}
          cargoMonthly={cargoMonthly}
          weatherDaily={weatherDaily}
          dailyObservationLogs={dailyObservationLogs}
          rushEvents={weatherAnalysis.rushEvents}
          metadata={metadata}
          savedReports={savedReports}
          onSaveEditedReport={onSaveEditedReport}
        />
      )}
      {subTab === 'governance' && (
        <ThresholdAccuracyBackupTab
          thresholds={thresholds}
          thresholdHistory={thresholdHistory}
          feedbackRecords={feedbackRecords}
          predictionRecords={predictionRecords}
          backupMeta={backupMeta}
          mergeGuardStatus={mergeGuardStatus}
          adminSecretRequired={adminSecretRequired}
          onApproveThreshold={onApproveThreshold}
          onRestoreBackup={onRestoreBackup}
        />
      )}
    </div>
  );
}

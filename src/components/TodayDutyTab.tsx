import { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Anchor,
  CheckCircle2,
  CloudLightning,
  Database,
  History,
  Info,
  Moon,
  RefreshCw,
  ShieldAlert,
  Ship,
  ThumbsDown,
  ThumbsUp,
  Waves,
} from 'lucide-react';
import type {
  AlertFeedbackRecord,
  DailyObservationLog,
  DutyBriefingData,
  DutyExceptionAlert,
  DutyTimelineItem,
  FerryStatus,
  KmaWarningStatus,
  MergeGuardStatus,
  PortMisAutoSyncMeta,
  ShiftWindow,
  SyncLogEntry,
  TideCurrentStatus,
} from '../utils/dutyBriefingEngine';
import { formatFreshnessInfo } from '../utils/dutyBriefingEngine';

interface TodayDutyTabProps {
  briefing: DutyBriefingData;
  portFilter: string;
  availablePorts: string[];
  onChangePort: (port: string) => void;
  onChangeDate: (date: string) => void;
  onChangeShift: (shift: ShiftWindow) => void;
  portMisUpdatedAt: string;
  weatherUpdatedAt: string;
  portMisAutoSync?: PortMisAutoSyncMeta;
  kmaWarningStatus?: KmaWarningStatus;
  ferryStatus?: FerryStatus;
  tideCurrentStatus?: TideCurrentStatus;
  mergeGuardStatus?: MergeGuardStatus;
  syncLogs: SyncLogEntry[];
  dailyObservationLogs: DailyObservationLog[];
  feedbackRecords: AlertFeedbackRecord[];
  localVoteMap: Record<string, 'useful' | 'false_positive'>;
  onSubmitAnonymousFeedback: (
    alert: DutyExceptionAlert,
    dutyDate: string,
    verdict: 'useful' | 'false_positive',
  ) => Promise<void>;
  onOpenDataHub: () => void;
  onRefreshAutoSync: () => Promise<void>;
  onOpenHazmatResponse: (clsgn: string) => void;
  onOpenVesselHistory: (clsgn: string) => void;
  snapshotLoading?: boolean;
}

const TARGET_LABEL: Record<SyncLogEntry['target'], string> = {
  portmis: 'Port-MIS',
  kma_warning: '기상특보',
  komsa_ferry: '여객선',
  khoa_tide_current: '조석·조류',
  weather: '해양기상',
};

export function TodayDutyTab({
  briefing,
  portFilter,
  availablePorts,
  onChangePort,
  onChangeDate,
  onChangeShift,
  portMisUpdatedAt,
  weatherUpdatedAt,
  portMisAutoSync,
  kmaWarningStatus,
  ferryStatus,
  tideCurrentStatus,
  mergeGuardStatus,
  syncLogs,
  dailyObservationLogs,
  feedbackRecords,
  localVoteMap,
  onSubmitAnonymousFeedback,
  onOpenDataHub,
  onRefreshAutoSync,
  onOpenHazmatResponse,
  onOpenVesselHistory,
  snapshotLoading = false,
}: TodayDutyTabProps) {
  const [selectedTimelineId, setSelectedTimelineId] = useState<string>('');
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [showSyncLogs, setShowSyncLogs] = useState(false);
  const [expandedFeedbackIds, setExpandedFeedbackIds] = useState<Record<string, boolean>>({});
  const [savingFeedbackId, setSavingFeedbackId] = useState<string>('');

  const portMisFresh = useMemo(() => formatFreshnessInfo(portMisUpdatedAt, new Date(), 60), [portMisUpdatedAt]);
  const weatherFresh = useMemo(() => formatFreshnessInfo(weatherUpdatedAt, new Date(), 240), [weatherUpdatedAt]);
  const kmaFresh = useMemo(
    () => formatFreshnessInfo(kmaWarningStatus?.lastSuccessAt || kmaWarningStatus?.updatedAt || '', new Date(), 60),
    [kmaWarningStatus?.lastSuccessAt, kmaWarningStatus?.updatedAt],
  );
  const ferryFresh = useMemo(
    () => formatFreshnessInfo(ferryStatus?.lastSuccessAt || ferryStatus?.updatedAt || '', new Date(), 60),
    [ferryStatus?.lastSuccessAt, ferryStatus?.updatedAt],
  );
  const tideFresh = useMemo(
    () => formatFreshnessInfo(tideCurrentStatus?.lastSuccessAt || tideCurrentStatus?.updatedAt || '', new Date(), 420),
    [tideCurrentStatus?.lastSuccessAt, tideCurrentStatus?.updatedAt],
  );

  const portLabel = portFilter === 'ALL' ? '제주·서귀포 전체' : `${portFilter}항`;

  const feedbackSummary = useMemo(() => {
    const useful = feedbackRecords.filter((v) => v.verdict === 'useful').length;
    const falsePositive = feedbackRecords.filter((v) => v.verdict === 'false_positive').length;
    return { total: useful + falsePositive, useful, falsePositive };
  }, [feedbackRecords]);

  const handleVote = async (alert: DutyExceptionAlert, verdict: 'useful' | 'false_positive') => {
    const voteKey = `${briefing.dutyDate}::${alert.id}`;
    if (localVoteMap[voteKey] === verdict) return; // Prevent repeated-click inflation
    setSavingFeedbackId(alert.id);
    try {
      await onSubmitAnonymousFeedback(alert, briefing.dutyDate, verdict);
    } finally {
      setSavingFeedbackId('');
    }
  };

  const visibleTimeline = useMemo(() => {
    if (briefing.shift === 'all') return briefing.timelineItems;
    return briefing.timelineItems.filter((item) => item.inSelectedShift);
  }, [briefing.timelineItems, briefing.shift]);

  const visibleFerries = useMemo(() => {
    if (briefing.shift === 'all') return briefing.ferryTimelineItems;
    return briefing.ferryTimelineItems.filter((f) => f.inSelectedShift);
  }, [briefing.ferryTimelineItems, briefing.shift]);

  const selectedItem: DutyTimelineItem | null = useMemo(() => {
    if (!selectedTimelineId) return null;
    return visibleTimeline.find((t) => t.voyage.id === selectedTimelineId) || null;
  }, [visibleTimeline, selectedTimelineId]);

  const handleAutoSyncNow = async () => {
    setRefreshingAll(true);
    try {
      await onRefreshAutoSync();
    } catch {
      // Keep last successful data visible
    } finally {
      setRefreshingAll(false);
    }
  };

  const getJudgmentTone = (line: string): 'critical' | 'warning' | 'normal' => {
    if (line.startsWith('[즉시 확인]') || line.startsWith('[집중 관제]') || line.startsWith('[여객선 통제]')) {
      return 'critical';
    }
    if (
      line.startsWith('[위험화물 감시]') ||
      line.startsWith('[기상·특보]') ||
      line.startsWith('[조류·조석]') ||
      line.startsWith('[내일 혼잡 대비') ||
      line.startsWith('[내일 사전 신고]')
    ) {
      return 'warning';
    }
    return 'normal';
  };

  const autoSyncFailed = Boolean(
    !snapshotLoading && portMisAutoSync?.configured && portMisAutoSync.lastAttemptAt && !portMisAutoSync.lastOk,
  );
  const isPortMisCritical = !snapshotLoading && (briefing.isLatestFallback || portMisFresh.isStale || autoSyncFailed);

  const kmaBadgeClass =
    kmaWarningStatus?.state === '발효'
      ? 'badge-red'
      : kmaWarningStatus?.state === '예비특보'
        ? 'badge-amber'
        : 'badge-neutral';

  return (
    <div className="stack-lg">
      {/* Data Freshness, Auto-Sync Health, KMA Warning & Compact Duty Controls */}
      <section
        className={`freshness-bar ${isPortMisCritical ? 'stale' : ''}`}
        aria-label="데이터 기준시각 및 당직 조건"
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span className={`badge ${snapshotLoading ? 'badge-neutral' : isPortMisCritical ? 'badge-red' : 'badge-green'}`}>
            {snapshotLoading ? <RefreshCw size={12} /> : isPortMisCritical ? <AlertOctagon size={12} /> : <CheckCircle2 size={12} />}
            <span
              className="abbr-hint"
              title="해양수산부 항만운영정보시스템(30분 주기 자동 동기화 대상)"
            >
              Port-MIS
            </span>{' '}
            {snapshotLoading
              ? '최신 데이터 불러오는 중...'
              : `${portMisFresh.timeLabel} · ${portMisFresh.elapsedLabel}${
                  portMisAutoSync?.configured ? ` (${portMisAutoSync.intervalMinutes}분 주기)` : ' (자동 대기)'
                }`}
          </span>

          <span className={`badge ${!snapshotLoading && weatherFresh.isStale ? 'badge-amber' : 'badge-neutral'}`}>
            <Waves size={12} /> 해양기상{' '}
            {snapshotLoading ? '확인 중...' : `${weatherFresh.timeLabel} · ${weatherFresh.elapsedLabel}`}
          </span>

          <span className={`badge ${kmaBadgeClass}`}>
            <CloudLightning size={12} /> 기상특보:{' '}
            {snapshotLoading
              ? '확인 중...'
              : kmaWarningStatus?.linked
                ? `${kmaWarningStatus.state} · ${kmaFresh.timeLabel} (${kmaFresh.elapsedLabel})${
                    kmaWarningStatus.errorMessage ? ' · 최근 갱신 실패' : ''
                  }`
                : '미연동'}
          </span>

          <span className={`badge ${ferryStatus?.linked ? 'badge-teal' : 'badge-neutral'}`}>
            <Ship size={12} /> 여객선:{' '}
            {snapshotLoading
              ? '확인 중...'
              : ferryStatus?.linked
                ? `${briefing.ferryTimelineItems.length}편${
                    briefing.disruptedFerries.length > 0
                      ? ` (통제·결항 ${briefing.disruptedFerries.length})`
                      : ''
                  } · ${ferryFresh.timeLabel} (${ferryFresh.elapsedLabel})${
                    ferryStatus.errorMessage ? ' · 최근 갱신 실패' : ''
                  }`
                : '미연동'}
          </span>

          <span className={`badge ${tideCurrentStatus?.linked ? 'badge-blue' : 'badge-neutral'}`}>
            <Anchor size={12} /> 조석·조류:{' '}
            {snapshotLoading
              ? '확인 중...'
              : tideCurrentStatus?.linked
                ? `${tideFresh.timeLabel} (${tideFresh.elapsedLabel})${
                    tideCurrentStatus.errorMessage ? ' · 최근 갱신 실패' : ''
                  }`
                : '미연동'}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {/* 1-Tap Today / Tomorrow Quick Switcher */}
          <div className="segmented" role="group" aria-label="오늘·내일 당직 전환">
            <button
              id="btn-duty-today"
              type="button"
              className={briefing.dutyDate === briefing.todayKst ? 'active' : ''}
              onClick={() => onChangeDate(briefing.todayKst)}
            >
              오늘 ({briefing.todayKst.slice(5)})
            </button>
            <button
              id="btn-duty-tomorrow"
              type="button"
              className={briefing.dutyDate === briefing.tomorrowKst ? 'active' : ''}
              onClick={() => onChangeDate(briefing.tomorrowKst)}
            >
              내일 대비 ({briefing.tomorrowKst.slice(5)})
            </button>
          </div>

          <div className="segmented" role="group" aria-label="항만 선택">
            <button
              type="button"
              className={portFilter === 'ALL' ? 'active' : ''}
              onClick={() => onChangePort('ALL')}
            >
              전체
            </button>
            {availablePorts.map((p) => (
              <button
                key={p}
                type="button"
                className={portFilter === p ? 'active' : ''}
                onClick={() => onChangePort(p)}
              >
                {p}항
              </button>
            ))}
          </div>

          <div className="segmented" role="group" aria-label="근무 교대">
            <button
              type="button"
              className={briefing.shift === 'all' ? 'active' : ''}
              onClick={() => onChangeShift('all')}
            >
              전일
            </button>
            <button
              type="button"
              className={briefing.shift === 'day' ? 'active' : ''}
              onClick={() => onChangeShift('day')}
            >
              주간(08~18)
            </button>
            <button
              type="button"
              className={briefing.shift === 'night' ? 'active' : ''}
              onClick={() => onChangeShift('night')}
            >
              야간(18~08)
            </button>
          </div>

          <select
            id="duty-date-select"
            aria-label="당직 기준일 선택"
            className="select-control tabular"
            value={briefing.dutyDate}
            onChange={(e) => onChangeDate(e.target.value)}
          >
            {briefing.availableDates.slice(0, 32).map((d) => (
              <option key={d} value={d}>
                {d === briefing.tomorrowKst
                  ? `${d} (내일 대비)`
                  : d === briefing.todayKst
                    ? `${d} (오늘)`
                    : d}
              </option>
            ))}
          </select>

          <button
            id="btn-sync-logs-toggle"
            type="button"
            className="btn btn-sm"
            onClick={() => setShowSyncLogs((v) => !v)}
          >
            <History size={13} /> 동기화 로그 ({syncLogs.length})
          </button>

          <button
            type="button"
            className="btn btn-sm"
            onClick={handleAutoSyncNow}
            disabled={refreshingAll}
            title="서버 자동 동기화 즉시 실행"
          >
            <RefreshCw size={13} /> {refreshingAll ? '갱신 중...' : '즉시 갱신'}
          </button>

          <button
            type="button"
            className="btn btn-sm"
            onClick={onOpenDataHub}
            title="자동 동기화 실패 시 비상 수동 동기화 및 엑셀 업로드"
          >
            <Database size={13} /> 비상 수동 동기화
          </button>
        </div>

        {/* Red Alert Banner when Port-MIS auto-sync failed, unconfigured, or stale */}
        {isPortMisCritical && (
          <div
            style={{
              width: '100%',
              marginTop: '4px',
              padding: '8px 10px',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--alert-red-soft)',
              color: 'var(--alert-red)',
              fontSize: '12.5px',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              flexWrap: 'wrap',
            }}
          >
            <span>
              {autoSyncFailed
                ? `Port-MIS 자동 동기화 실패(${portMisAutoSync?.lastError || '오류'}) — 마지막 성공 데이터(${briefing.dutyDate}, ${portMisFresh.elapsedLabel})를 유지 중입니다.`
                : !portMisAutoSync?.configured
                  ? `오늘(${briefing.todayKst}) 자동 동기화 대기 중(GitHub Secrets / Vercel 환경변수 DATA_GO_KR_API_KEY 미설정) — 최근 실데이터(${briefing.dutyDate}) 표시 중`
                  : `오늘(${briefing.todayKst}) 입출항 데이터가 아직 갱신되지 않았습니다(${portMisFresh.elapsedLabel}) — 최근 실데이터(${briefing.dutyDate}) 표시 중`}
            </span>
          </div>
        )}

        {/* Red Alert Banner when Merge Guard Aborted Abnormal Merge */}
        {mergeGuardStatus?.status === 'aborted' && (
          <div
            role="alert"
            style={{
              width: '100%',
              marginTop: '4px',
              padding: '8px 10px',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--alert-red-soft)',
              color: 'var(--alert-red)',
              fontSize: '12.5px',
              fontWeight: 600,
            }}
          >
            [병합 보호 중단] {mergeGuardStatus.reason} — 기존 정상 데이터를 그대로 유지 중입니다. (통계·보고 → 임계값·예측·백업에서 확인)
          </div>
        )}
      </section>

      {/* Collapsible Auto-Sync Execution Log + Daily Observation Summary [3-0 Item 5] */}
      {showSyncLogs && (
        <section className="panel" aria-label="자동 동기화 실행 기록 및 일별 관찰 로그">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">자동 동기화 실행 기록 · 하루 단위 관찰 로그</h2>
              <p className="panel-subtitle">
                Port-MIS·기상특보·여객선 30분 주기 · 해양기상 3시간 주기 · 조석/조류 6시간 주기 (실패 시 기존 데이터 유지)
              </p>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => setShowSyncLogs(false)}>
              닫기
            </button>
          </div>
          <div className="panel-body stack-lg" style={{ gap: '14px' }}>
            {/* Daily Observation Log Table */}
            <div>
              <div style={{ fontSize: '13px', fontWeight: 700, marginBottom: '6px' }}>
                하루 단위 관찰 로그 (최근 {dailyObservationLogs.length}일)
              </div>
              {dailyObservationLogs.length === 0 ? (
                <div style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>
                  누적된 일별 관찰 기록이 아직 없습니다. 자동 동기화가 1회 이상 실행되면 날짜별로 자동 누적됩니다.
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>일자 (KST)</th>
                        <th className="num-col">동기화 성공/실패</th>
                        <th>당일 경고 발생 (종류별)</th>
                        <th className="num-col">피드백 (유용/오경고)</th>
                        <th className="num-col">여객선 결항·통제</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dailyObservationLogs.slice(0, 7).map((obs) => {
                        const ac = obs.alertCounts || {
                          berthOverlap: 0,
                          simultaneousEntry: 0,
                          nightHazmat: 0,
                          anomaly: 0,
                        };
                        return (
                          <tr key={obs.date}>
                            <td className="tabular">
                              <strong>{obs.date}</strong>
                            </td>
                            <td className="num-col">
                              <span style={{ color: 'var(--success-green)', fontWeight: 700 }}>
                                {obs.syncSuccess}
                              </span>{' '}
                              /{' '}
                              <span style={{ color: obs.syncFail > 0 ? 'var(--alert-red)' : 'var(--text-muted)', fontWeight: 700 }}>
                                {obs.syncFail}
                              </span>
                            </td>
                            <td style={{ fontSize: '12px' }}>
                              선석겹침 {ac.berthOverlap} · 동시진입 {ac.simultaneousEntry} · 야간위험물{' '}
                              {ac.nightHazmat} · 이상치 {ac.anomaly}
                            </td>
                            <td className="num-col">
                              {obs.feedbackUseful} / {obs.feedbackFalsePositive}
                            </td>
                            <td className="num-col">{obs.ferryDisruptedCount}편</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Individual Sync Run Logs */}
            <div>
              <div style={{ fontSize: '13px', fontWeight: 700, marginBottom: '6px' }}>
                최근 동기화 실행 이력 ({syncLogs.length}건)
              </div>
              {syncLogs.length === 0 ? (
                <div style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>
                  아직 서버 자동 동기화 실행 기록이 없습니다. 서버 환경변수(`DATA_GO_KR_API_KEY`) 설정 또는 `즉시 갱신` 실행 시 기록이 누적됩니다.
                </div>
              ) : (
                <div className="sync-log-list">
                  {syncLogs.slice(0, 15).map((log, idx) => {
                    const fresh = formatFreshnessInfo(log.time);
                    return (
                      <div key={`${log.time}-${idx}`} className="sync-log-row">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span className={`badge ${log.ok ? 'badge-green' : 'badge-red'}`}>
                            {log.ok ? '성공' : '실패'}
                          </span>
                          <span className="badge badge-neutral">
                            {TARGET_LABEL[log.target] || log.target}
                          </span>
                          <span>{log.message}</span>
                        </div>
                        <span className="tabular" style={{ color: 'var(--text-muted)', fontSize: '11.5px' }}>
                          {fresh.timeLabel} ({fresh.elapsedLabel}) · {log.fetchedCount}건
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* 1. Core 10-Second Duty Judgments (Today or Tomorrow Preparation) */}
      <section className="panel" aria-label="핵심 당직 판단">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              {briefing.isTomorrowMode
                ? `내일 당직 대비 · ${briefing.dutyDate} (${briefing.tomorrowPrep?.weekdayLabel || ''}요일 · ${briefing.shiftLabel})`
                : `당직 핵심 판단 · ${briefing.dutyDate} (${briefing.shiftLabel})`}
            </h2>
            <p className="panel-subtitle">
              {briefing.isTomorrowMode
                ? `${portLabel} 기준 · 내일 사전 신고·해상예보·예비특보·조석/조류 및 과거 동일 요일 실데이터 패턴을 결합해 미리 대비합니다`
                : `${portLabel} 기준 · 다음 교대(${briefing.nextShiftLabel})까지 즉시 확인할 사항을 문장으로 요약합니다`}
            </p>
          </div>
          <span className="badge badge-neutral tabular">
            {briefing.isTomorrowMode
              ? `사전 신고 ${briefing.timelineItems.length}척 · 위험화물 ${briefing.hazmatToday.length}척 · 이월 정박 ${briefing.tomorrowPrep?.carryoverWaitingVessels.length || 0}척`
              : `화물·통항 ${briefing.timelineItems.length}척 · 위험화물 ${briefing.hazmatToday.length}척 · 예외 ${briefing.exceptions.length}건`}
          </span>
        </div>
        <div className="panel-body">
          <ul className="judgment-list">
            {briefing.judgments.map((line, idx) => {
              const tone = getJudgmentTone(line);
              return (
                <li
                  key={idx}
                  className={`judgment-item ${tone === 'normal' ? '' : tone}`}
                  style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}
                >
                  {tone === 'critical' ? (
                    <AlertOctagon
                      size={17}
                      style={{ color: 'var(--alert-red)', flexShrink: 0, marginTop: '2px' }}
                    />
                  ) : tone === 'warning' ? (
                    <AlertTriangle
                      size={17}
                      style={{ color: 'var(--alert-amber)', flexShrink: 0, marginTop: '2px' }}
                    />
                  ) : (
                    <Info
                      size={17}
                      style={{ color: 'var(--brand-primary)', flexShrink: 0, marginTop: '2px' }}
                    />
                  )}
                  <span>{line}</span>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* Tomorrow Preparation Detail Panel (Only visible when viewing tomorrow +1d) */}
      {briefing.isTomorrowMode && briefing.tomorrowPrep && (
        <section className="panel" aria-label="내일 당직 대비 예보 및 혼잡 패턴">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">
                내일({briefing.dutyDate} · {briefing.tomorrowPrep.weekdayLabel}요일) 해상예보 · 조석/조류 · 과거 혼잡 패턴
              </h2>
              <p className="panel-subtitle">
                Port-MIS 사전 신고는 입항 전 접수 시 30분마다 자동 반영되며, 신고 전에는 공식 예보와 과거 동일 요일 실데이터로 대비합니다
              </p>
            </div>
            <span className="badge badge-blue">내일 당직 대비 모드</span>
          </div>
          <div className="panel-body stack-lg" style={{ gap: '14px' }}>
            <div className="spec-grid">
              {/* 1) Tomorrow 5-zone sea forecast */}
              <div className="spec-cell">
                <div className="spec-cell-label">내일 5개 해역 해상예보 (Open-Meteo)</div>
                {briefing.tomorrowPrep.zoneForecasts.length === 0 ? (
                  <div className="spec-cell-value" style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>
                    3일 해상예보 수집 대기 중 (즉시 갱신 시 반영)
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '12px' }}>
                    {briefing.tomorrowPrep.zoneForecasts.map((z) => {
                      const isBad = z.waveHeightMax >= 2.0 || z.windSpeedMax >= 14.0;
                      return (
                        <div key={z.zoneId} className="tabular" style={{ color: isBad ? 'var(--alert-red)' : undefined, fontWeight: isBad ? 700 : 500 }}>
                          • {z.zoneName}: 파고 {z.waveHeightMax}m · 풍속 {z.windSpeedMax}m/s (돌풍 {z.windGustsMax}m/s)
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 2) Tomorrow official KHOA tides & max current */}
              <div className="spec-cell">
                <div className="spec-cell-label">내일 공식 조석·조류 예보 (국립해양조사원)</div>
                {briefing.tomorrowPrep.dayTides.length === 0 && !briefing.tomorrowPrep.maxCurrent ? (
                  <div className="spec-cell-value" style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>
                    내일 조석·조류 예보 미수신 (6시간 주기 자동 갱신)
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '12px' }}>
                    {briefing.tomorrowPrep.dayTides.slice(0, 6).map((t, i) => (
                      <div key={`${t.port}-${t.time}-${i}`} className="tabular">
                        • {t.port}항 <strong>{t.extremeType}</strong> {t.time.slice(11, 16)} ({t.levelCm}cm)
                      </div>
                    ))}
                    {briefing.tomorrowPrep.maxCurrent && (
                      <div className="tabular" style={{ marginTop: '2px', fontWeight: 700 }}>
                        • 최대 조류: {briefing.tomorrowPrep.maxCurrent.port}항{' '}
                        {briefing.tomorrowPrep.maxCurrent.time.slice(11, 16)}{' '}
                        {briefing.tomorrowPrep.maxCurrent.speedKnots}kn (
                        {briefing.tomorrowPrep.maxCurrent.direction})
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 3) Historical same-weekday congestion hours */}
              <div className="spec-cell">
                <div className="spec-cell-label">
                  과거 {briefing.tomorrowPrep.weekdayLabel}요일 집중 혼잡 시간대 [추정치]
                </div>
                {briefing.tomorrowPrep.historicalPeakHours.length === 0 ? (
                  <div className="spec-cell-value" style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>
                    동일 요일 과거 표본 부족
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12.5px' }}>
                    <div className="tabular">
                      표본 {briefing.tomorrowPrep.historicalDowSampleDays}일 · 일평균{' '}
                      <strong>{briefing.tomorrowPrep.historicalDowAvgCalls}척</strong>
                    </div>
                    {briefing.tomorrowPrep.historicalPeakHours.map((p, idx) => (
                      <div key={p.hour} className="tabular">
                        {idx + 1}순위: <strong>{String(p.hour).padStart(2, '0')}시</strong> (누적 {p.count}척 · 일평균 {p.avgVolumeRt.toLocaleString()} R/T)
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 4) Today carryover anchorage/waiting vessels */}
              <div className="spec-cell">
                <div className="spec-cell-label">
                  오늘({briefing.todayKst}) 정박·미출항 이월 선박 ({briefing.tomorrowPrep.carryoverWaitingVessels.length}척)
                </div>
                {briefing.tomorrowPrep.carryoverWaitingVessels.length === 0 ? (
                  <div className="spec-cell-value" style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>
                    이월 대기 선박 없음
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '4px' }}>
                    {briefing.tomorrowPrep.carryoverWaitingVessels.slice(0, 6).map((w, i) => (
                      <span key={`${w.clsgn}-${i}`} className="badge badge-neutral">
                        {w.name} ({w.berth})
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 2. Exception-Only Warning Cards with 1-Tap Useful / False Positive Feedback [Section 4] */}
      <section aria-label="예외 경고 목록">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '10px',
            flexWrap: 'wrap',
            gap: '8px',
          }}
        >
          <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <ShieldAlert
              size={16}
              style={{ color: briefing.exceptions.length > 0 ? 'var(--alert-red)' : 'var(--text-muted)' }}
            />
            예외·주의 경고 ({briefing.exceptions.length}건)
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {feedbackSummary.total > 0 && (
              <span className="badge badge-neutral tabular">
                누적 판정 {feedbackSummary.total}건 (유용함 {feedbackSummary.useful} · 오경고{' '}
                {feedbackSummary.falsePositive})
              </span>
            )}
            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
              임계값 보정용으로 각 경고에 유용함/오경고를 기록할 수 있습니다
            </span>
          </div>
        </div>

        {briefing.exceptions.length === 0 ? (
          <div
            className="panel"
            style={{
              padding: '16px',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              color: 'var(--text-secondary)',
            }}
          >
            <CheckCircle2 size={18} style={{ color: 'var(--text-muted)' }} />
            <span>
              {briefing.dutyDate} ({portLabel}) 기준 감지된 선석 겹침·동시 진입·당일 이상치 예외가 없습니다.
            </span>
          </div>
        ) : (
          <div className="exception-grid">
            {briefing.exceptions.map((ex) => {
              const isCrit = ex.severity === 'critical';
              const targetIsHazmat =
                ex.targetClsgn &&
                briefing.hazmatToday.some((h) => h.voyage.clsgn === ex.targetClsgn);
              const voteKey = `${briefing.dutyDate}::${ex.id}`;
              const savedVerdict = localVoteMap[voteKey];
              const isSavingThis = savingFeedbackId === ex.id;
              const isFeedbackOpen = Boolean(expandedFeedbackIds[ex.id] || savedVerdict);

              return (
                <article key={ex.id} className={`exception-card ${ex.severity}`}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                    }}
                  >
                    <span className={`badge ${isCrit ? 'badge-red' : 'badge-amber'}`}>
                      {isCrit ? <AlertOctagon size={12} /> : <AlertTriangle size={12} />}
                      {isCrit ? '즉시 확인' : '주의'} · {ex.category}
                    </span>
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                      Port-MIS {portMisFresh.timeLabel}
                    </span>
                  </div>

                  <div style={{ fontSize: '14px', fontWeight: 700, lineHeight: 1.4 }}>
                    {ex.headline}
                  </div>
                  <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                    <strong>권고 조치:</strong> {ex.actionGuide}
                  </div>

                  <ul
                    style={{
                      margin: 0,
                      paddingLeft: '16px',
                      fontSize: '12px',
                      color: 'var(--text-muted)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '2px',
                    }}
                  >
                    {ex.evidence.slice(0, 4).map((ev, i) => (
                      <li key={i} className="tabular">
                        {ev}
                      </li>
                    ))}
                  </ul>

                  <div
                    style={{
                      marginTop: '4px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '8px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      {ex.targetClsgn &&
                        (targetIsHazmat ? (
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{
                              borderColor: 'var(--alert-red)',
                              color: 'var(--alert-red)',
                              fontWeight: 700,
                            }}
                            onClick={() => onOpenHazmatResponse(ex.targetClsgn!)}
                          >
                            <ShieldAlert size={13} /> 10초 사고 대응 열기
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => onOpenVesselHistory(ex.targetClsgn!)}
                          >
                            <Ship size={13} /> 선박 이력 확인
                          </button>
                        ))}
                    </div>

                    {/* Compact Folded Anonymous Anti-Inflation Feedback Toggle */}
                    {!isFeedbackOpen ? (
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ fontSize: '11.5px', padding: '4px 8px', color: 'var(--text-muted)' }}
                        onClick={() =>
                          setExpandedFeedbackIds((prev) => ({ ...prev, [ex.id]: true }))
                        }
                      >
                        피드백 ▾
                      </button>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className={`feedback-btn ${savedVerdict === 'useful' ? 'active-useful' : ''}`}
                          disabled={isSavingThis || savedVerdict === 'useful'}
                          onClick={() => handleVote(ex, 'useful')}
                          title="익명 중복방지 집계 (같은 경고 반복 클릭 무시)"
                        >
                          <ThumbsUp size={12} /> 유용함
                        </button>
                        <button
                          type="button"
                          className={`feedback-btn ${savedVerdict === 'false_positive' ? 'active-fp' : ''}`}
                          disabled={isSavingThis || savedVerdict === 'false_positive'}
                          onClick={() => handleVote(ex, 'false_positive')}
                          title="익명 중복방지 집계 (같은 경고 반복 클릭 무시)"
                        >
                          <ThumbsDown size={12} /> 오경고
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. Today 24h Vessel + Ferry Timeline */}
      <section className="panel" aria-label="오늘 입출항 타임라인">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              입출항 24시간 타임라인 (화물·일반 {visibleTimeline.length}척
              {visibleFerries.length > 0 ? ` · 여객선 ${visibleFerries.length}편` : ''})
            </h2>
            <p className="panel-subtitle">
              막대를 누르면 총톤수(<span className="abbr-hint" title="Gross Tonnage, 선박 총톤수">GT</span>)·물동량(
              <span className="abbr-hint" title="Revenue Ton, 화물 운임톤">R/T</span>)·화물 품목 등 상세 수치를 확인할 수 있습니다
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <span className="badge badge-red">
              <ShieldAlert size={11} /> 위험화물선
            </span>
            <span className="badge badge-amber">
              <Moon size={11} /> 야간·새벽(18~06시)
            </span>
            <span className="badge badge-blue">
              <Ship size={11} /> 일반 화물선
            </span>
            <span className="badge badge-teal">
              <Ship size={11} /> 여객선{ferryStatus?.linked ? '' : '(미연동)'}
            </span>
          </div>
        </div>

        <div className="panel-body">
          {visibleTimeline.length === 0 && visibleFerries.length === 0 ? (
            <div style={{ padding: '24px 0', textAlign: 'center', color: 'var(--text-muted)' }}>
              선택한 근무 시간대({briefing.shiftLabel})에 해당하는 입출항 선박이 없습니다.
            </div>
          ) : (
            <div className="timeline-scroll">
              <div className="timeline-board">
                <div className="timeline-axis">
                  <span>선명 · 항만 · 선석/항로</span>
                  <div className="timeline-hours tabular">
                    <span>00시</span>
                    <span>03시</span>
                    <span>06시</span>
                    <span>09시</span>
                    <span>12시</span>
                    <span>15시</span>
                    <span>18시</span>
                    <span>21시</span>
                  </div>
                </div>

                {/* Ferry rows (only when KOMSA 15142304 linked & matching dutyDate) */}
                {visibleFerries.map((fItem) => {
                  const leftPct = (fItem.startMinute / 1440) * 100;
                  const widthPct = Math.max(4, ((fItem.endMinute - fItem.startMinute) / 1440) * 100);
                  return (
                    <div key={fItem.ferry.id} className="timeline-row" style={{ cursor: 'default' }}>
                      <div style={{ paddingRight: '10px', minWidth: 0 }}>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '5px',
                            fontWeight: 700,
                            fontSize: '13px',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          <span className={`badge ${fItem.ferry.isDisrupted ? 'badge-red' : 'badge-teal'}`}>
                            여객
                          </span>
                          <span>{fItem.ferry.vesselName}</span>
                        </div>
                        <div
                          style={{
                            fontSize: '11.5px',
                            color: 'var(--text-muted)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {fItem.ferry.routeName} · {fItem.ferry.statusName}
                        </div>
                      </div>
                      <div className="timeline-track">
                        <div
                          className={`timeline-bar ${fItem.ferry.isDisrupted ? 'ferry-disrupted' : 'ferry'}`}
                          style={{
                            left: `${Math.min(96, leftPct)}%`,
                            width: `${Math.min(100 - leftPct, widthPct)}%`,
                          }}
                        >
                          <span className="tabular">
                            {fItem.ferry.sailTime} {fItem.ferry.statusName}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {/* Port-MIS Vessel Rows */}
                {visibleTimeline.map((item) => {
                  const leftPct = (item.startMinute / 1440) * 100;
                  const widthPct = Math.max(3.5, ((item.endMinute - item.startMinute) / 1440) * 100);
                  const barType = item.hazmatCategory
                    ? 'hazmat'
                    : item.isNight
                      ? 'night'
                      : 'normal';
                  const isSelected = selectedTimelineId === item.voyage.id;

                  return (
                    <div
                      key={item.voyage.id}
                      role="button"
                      tabIndex={0}
                      className="timeline-row"
                      style={{
                        background: isSelected ? 'var(--brand-soft)' : undefined,
                      }}
                      onClick={() =>
                        setSelectedTimelineId((prev) =>
                          prev === item.voyage.id ? '' : item.voyage.id,
                        )
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedTimelineId((prev) =>
                            prev === item.voyage.id ? '' : item.voyage.id,
                          );
                        }
                      }}
                    >
                      <div style={{ paddingRight: '10px', minWidth: 0 }}>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '5px',
                            fontWeight: 700,
                            fontSize: '13px',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {item.hazmatCategory && (
                            <ShieldAlert
                              size={13}
                              style={{ color: 'var(--alert-red)', flexShrink: 0 }}
                            />
                          )}
                          {!item.hazmatCategory && item.isNight && (
                            <Moon
                              size={12}
                              style={{ color: 'var(--alert-amber)', flexShrink: 0 }}
                            />
                          )}
                          <span>{item.voyage.vsslNm}</span>
                        </div>
                        <div
                          style={{
                            fontSize: '11.5px',
                            color: 'var(--text-muted)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {item.voyage.prtAgNm} · {item.voyage.berth || '선석 미확인'}
                        </div>
                      </div>

                      <div className="timeline-track">
                        <div
                          className={`timeline-bar ${barType}`}
                          style={{
                            left: `${Math.min(96.5, leftPct)}%`,
                            width: `${Math.min(100 - leftPct, widthPct)}%`,
                          }}
                          title={`${item.voyage.vsslNm} (${item.arrivalLabel} ~ ${item.departureLabel})`}
                        >
                          <span className="tabular">
                            {item.arrivalLabel}~{item.departureLabel}
                            {item.hazmatCategory ? ` · ${item.hazmatCategory}` : ''}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {selectedItem && (
            <div
              style={{
                marginTop: '14px',
                padding: '14px',
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-strong)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '10px',
                  flexWrap: 'wrap',
                  marginBottom: '10px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: '15px' }}>{selectedItem.voyage.vsslNm}</strong>
                  <span className="badge badge-neutral" style={{ fontFamily: 'var(--font-mono)' }}>
                    {selectedItem.voyage.clsgn || '미확인'}
                  </span>
                  {selectedItem.hazmatCategory && (
                    <span className="badge badge-red">
                      <ShieldAlert size={11} /> {selectedItem.hazmatCategory}
                    </span>
                  )}
                  <span className="badge badge-neutral">{selectedItem.voyage.vsslKndNm}</span>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {selectedItem.hazmatCategory && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => onOpenHazmatResponse(selectedItem.voyage.clsgn)}
                    >
                      <ShieldAlert size={13} /> 10초 사고 대응 열기
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onOpenVesselHistory(selectedItem.voyage.clsgn)}
                  >
                    <Ship size={13} /> 과거 이력(통계·보고)
                  </button>
                </div>
              </div>

              <div className="spec-grid">
                <div className="spec-cell">
                  <div className="spec-cell-label">입항 ~ 출항 (KST)</div>
                  <div className="spec-cell-value tabular" style={{ fontSize: '13px' }}>
                    {selectedItem.arrivalLabel} ~ {selectedItem.departureLabel}
                  </div>
                </div>
                <div className="spec-cell">
                  <div className="spec-cell-label">선석 · 정박지</div>
                  <div className="spec-cell-value" style={{ fontSize: '13px' }}>
                    {selectedItem.voyage.prtAgNm}항 {selectedItem.voyage.berth || '미확인'}
                  </div>
                </div>
                <div className="spec-cell">
                  <div className="spec-cell-label">총톤수(GT) / 물동량(R/T)</div>
                  <div className="spec-cell-value tabular" style={{ fontSize: '13px' }}>
                    {selectedItem.voyage.vsslGrtg.toLocaleString()} GT /{' '}
                    {selectedItem.voyage.cargoVolume > 0
                      ? `${Math.round(selectedItem.voyage.cargoVolume).toLocaleString()} R/T`
                      : '미확인'}
                  </div>
                </div>
                <div className="spec-cell">
                  <div className="spec-cell-label">주요 화물 · 상대항 · 과거 기항</div>
                  <div className="spec-cell-value" style={{ fontSize: '12.5px' }}>
                    {selectedItem.voyage.primaryCargoItem || '미확인'} ·{' '}
                    {selectedItem.voyage.counterPort || '미확인'} · {selectedItem.pastCallCount}회
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 4. Weather + KMA Warning + Post-Storm Surge + Tide/Current Operational Panel (NO handover box!) */}
      <div className="two-col-equal">
        {/* Left: KMA Warning + Live Sea Weather + Post-Storm Surge Estimate */}
        <section className="panel" aria-label="기상특보 및 악기상 해제 후 밀집 추정">
          <div className="panel-header">
            <div>
              <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Waves
                  size={16}
                  style={{ color: briefing.weatherIsAlert ? 'var(--alert-amber)' : 'var(--brand-primary)' }}
                />
                기상·특보 요약 · 해제 후 밀집 추정
              </h2>
              <p className="panel-subtitle">
                해양기상 {weatherFresh.timeLabel} ({weatherFresh.elapsedLabel}) · 기상청 기상특보(15000415) 연계
              </p>
            </div>
            <span
              className={`badge ${
                briefing.surgeEstimate.active ? 'badge-amber' : 'badge-neutral'
              }`}
            >
              {briefing.surgeEstimate.statusLabel}
            </span>
          </div>

          <div className="panel-body stack-lg" style={{ gap: '12px' }}>
            <div
              style={{
                padding: '11px 13px',
                borderRadius: 'var(--radius-sm)',
                background: briefing.weatherIsAlert ? 'var(--alert-amber-soft)' : 'var(--bg-elevated)',
                border: '1px solid var(--border-subtle)',
                fontSize: '13px',
                fontWeight: 600,
              }}
            >
              {briefing.weatherOneLiner}
            </div>

            {/* KMA Warning Details */}
            <div
              style={{
                padding: '11px 13px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-subtle)',
                fontSize: '12.5px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  marginBottom: '6px',
                  flexWrap: 'wrap',
                }}
              >
                <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <CloudLightning size={14} /> 기상청 제주 해역 기상특보
                </strong>
                <span className={`badge ${kmaBadgeClass}`}>
                  {kmaWarningStatus?.linked ? kmaWarningStatus.state : '미연동'}
                </span>
              </div>

              {kmaWarningStatus?.linked ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', color: 'var(--text-secondary)' }}>
                  <div>• 발표/발효 시각: {kmaWarningStatus.effectiveTimeText} · 해제 예정: {kmaWarningStatus.expectedReleaseText}</div>
                  {kmaWarningStatus.activeWarnings.length > 0 && (
                    <div style={{ color: 'var(--alert-red)', fontWeight: 600 }}>
                      • 발효 특보: {kmaWarningStatus.activeWarnings.slice(0, 2).join(' / ')}
                    </div>
                  )}
                  {kmaWarningStatus.preliminaryWarnings.length > 0 && (
                    <div style={{ color: 'var(--alert-amber)', fontWeight: 600 }}>
                      • 예비특보: {kmaWarningStatus.preliminaryWarnings.slice(0, 3).join(' / ')}
                    </div>
                  )}
                  {kmaWarningStatus.latestReleaseTitle && (
                    <div style={{ color: 'var(--text-muted)' }}>
                      • 최근 해제 이력: {kmaWarningStatus.latestReleaseTitle}
                    </div>
                  )}
                </div>
              ) : (
                <div style={{ color: 'var(--text-muted)' }}>
                  미연동 — {kmaWarningStatus?.errorMessage || '서버 환경변수 DATA_GO_KR_API_KEY(또는 KMA_API_KEY) 설정 시 자동 연동됩니다.'}
                </div>
              )}
            </div>

            <div
              style={{
                padding: '12px 14px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-elevated)',
                borderLeft: `3px solid ${
                  briefing.surgeEstimate.active ? 'var(--alert-amber)' : 'var(--border-strong)'
                }`,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  marginBottom: '6px',
                  flexWrap: 'wrap',
                }}
              >
                <span className="badge badge-amber">추정치 (과거 패턴·대기선 기반)</span>
                <span className="tabular" style={{ fontSize: '12px', fontWeight: 700 }}>
                  {briefing.surgeEstimate.estimatedRangeText}
                </span>
              </div>
              <p style={{ margin: '0 0 8px', fontSize: '13px', lineHeight: 1.5 }}>
                {briefing.surgeEstimate.headline}
              </p>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                <div>• 근거 1: {briefing.surgeEstimate.historicalBasis}</div>
                <div>• 근거 2: {briefing.surgeEstimate.latestSpellText}</div>
              </div>
            </div>
          </div>
        </section>

        {/* Right: Anchorage Waiting Vessels + External Linkage Status (Ferry & Tide/Current) */}
        <section className="panel" aria-label="대기 선박 및 여객선·조석조류 판단 연계">
          <div className="panel-header">
            <div>
              <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Anchor size={16} style={{ color: 'var(--brand-primary)' }} />
                정박·대기 선박 · 여객선 · 조석/조류 연계
              </h2>
              <p className="panel-subtitle">
                확인되지 않은 외부 API 항목은 임의 생성 없이 미연동 상태를 그대로 표시합니다
              </p>
            </div>
          </div>

          <div className="panel-body stack-lg" style={{ gap: '12px' }}>
            {/* Current Waiting / Anchorage Vessels */}
            <div>
              <div style={{ fontSize: '13px', fontWeight: 700, marginBottom: '6px' }}>
                정박지 투묘 · 출항 미확인 선박 ({briefing.surgeEstimate.currentWaitingAnchorageCount}척)
              </div>
              {briefing.surgeEstimate.waitingVessels.length === 0 ? (
                <div style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>
                  기준일 정박지 대기 또는 미출항 선박이 없습니다.
                </div>
              ) : (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {briefing.surgeEstimate.waitingVessels.map((w, idx) => (
                    <span key={`${w.clsgn}-${idx}`} className="badge badge-neutral">
                      {w.name} ({w.berth} · {w.arrival})
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* 1순위: KOMSA Ferry Operations Status */}
            <div
              style={{
                padding: '11px 13px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-subtle)',
                fontSize: '12.5px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '5px' }}>
                <strong>1순위 · 연안여객선 운항·통제 (KOMSA)</strong>
                <span className={`badge ${ferryStatus?.linked ? 'badge-teal' : 'badge-neutral'}`}>
                  {ferryStatus?.linked ? `${briefing.ferryTimelineItems.length}편 연동` : '미연동'}
                </span>
              </div>
              {ferryStatus?.linked ? (
                briefing.disruptedFerries.length > 0 ? (
                  <div style={{ color: 'var(--alert-red)', fontWeight: 600 }}>
                    운항 통제·결항·지연 {briefing.disruptedFerries.length}편:{' '}
                    {briefing.disruptedFerries.map((f) => `${f.vesselName}(${f.sailTime}·${f.statusName})`).join(', ')}
                  </div>
                ) : (
                  <div style={{ color: 'var(--text-secondary)' }}>
                    기준일 제주권 여객선 {briefing.ferryTimelineItems.length}편 정상 조회 (통제·결항 없음)
                  </div>
                )
              ) : (
                <div style={{ color: 'var(--text-muted)' }}>
                  {ferryStatus?.errorMessage || '공공데이터포털 15142304 활용신청 및 환경변수 설정 후 자동 반영됩니다.'}
                </div>
              )}
            </div>

            {/* 3순위: KHOA Tide & Current Operational Advisories */}
            <div
              style={{
                padding: '11px 13px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-subtle)',
                fontSize: '12.5px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '5px' }}>
                <strong>3순위 · 조석·조류 입출항 주의 (국립해양조사원)</strong>
                <span className={`badge ${tideCurrentStatus?.linked ? 'badge-blue' : 'badge-neutral'}`}>
                  {tideCurrentStatus?.linked ? '연동 중' : '미연동'}
                </span>
              </div>
              {tideCurrentStatus?.linked ? (
                briefing.tideCurrentAdvisories.length > 0 ? (
                  <ul style={{ margin: 0, paddingLeft: '16px', color: 'var(--text-primary)' }}>
                    {briefing.tideCurrentAdvisories.map((adv) => (
                      <li key={adv.id}>{adv.headline}</li>
                    ))}
                  </ul>
                ) : (
                  <div style={{ color: 'var(--text-secondary)' }}>
                    기준일 입출항 예정 시각과 겹치는 강조류(1.5kn 이상)·저조 위험 구간이 감지되지 않았습니다.
                  </div>
                )
              ) : (
                <div style={{ color: 'var(--text-muted)' }}>
                  {tideCurrentStatus?.errorMessage || '공공데이터포털 15156018(조석)·15156024(조류) 활용신청 및 환경변수 설정 후 자동 반영됩니다.'}
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

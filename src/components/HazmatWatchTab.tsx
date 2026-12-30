import { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  Anchor,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  CloudLightning,
  Copy,
  FileText,
  Flame,
  Moon,
  RotateCcw,
  ShieldAlert,
  Waves,
} from 'lucide-react';
import type { VesselProfile } from '../types/maritime';
import type {
  DutyBriefingData,
  KmaWarningStatus,
  TideCurrentStatus,
} from '../utils/dutyBriefingEngine';
import { formatFreshnessInfo } from '../utils/dutyBriefingEngine';
import type { LiveSeaPoint } from './WeatherCargoTimelineTab';
import {
  HAZMAT_RESPONSE_CHECKLISTS,
  INCIDENT_SCENARIOS,
  type IncidentScenario,
} from '../data/jejuPorts';

interface HazmatWatchTabProps {
  briefing: DutyBriefingData;
  allProfiles: VesselProfile[];
  selectedClsgn: string;
  onSelectClsgn: (clsgn: string) => void;
  portMisUpdatedAt: string;
  weatherUpdatedAt: string;
  liveSeaConditions: LiveSeaPoint[];
  kmaWarningStatus?: KmaWarningStatus;
  tideCurrentStatus?: TideCurrentStatus;
  onOpenCumulativeHazmatStats: () => void;
}

export function HazmatWatchTab({
  briefing,
  allProfiles,
  selectedClsgn,
  onSelectClsgn,
  portMisUpdatedAt,
  weatherUpdatedAt,
  liveSeaConditions,
  kmaWarningStatus,
  tideCurrentStatus,
  onOpenCumulativeHazmatStats,
}: HazmatWatchTabProps) {
  const [scenario, setScenario] = useState<IncidentScenario>('화재·폭발');
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>({});
  const [editedDraft, setEditedDraft] = useState<string>('');
  const [isDraftManuallyEdited, setIsDraftManuallyEdited] = useState(false);
  const [copied, setCopied] = useState(false);

  const portMisFresh = useMemo(() => formatFreshnessInfo(portMisUpdatedAt, new Date(), 60), [portMisUpdatedAt]);
  const weatherFresh = useMemo(() => formatFreshnessInfo(weatherUpdatedAt, new Date(), 240), [weatherUpdatedAt]);

  const activeItem = useMemo(() => {
    if (briefing.hazmatToday.length === 0) return null;
    return (
      briefing.hazmatToday.find((h) => h.voyage.clsgn === selectedClsgn) ||
      briefing.hazmatToday[0]
    );
  }, [briefing.hazmatToday, selectedClsgn]);

  const activeProfile = useMemo(() => {
    if (!activeItem) return null;
    return allProfiles.find((p) => p.clsgn === activeItem.voyage.clsgn) || null;
  }, [activeItem, allProfiles]);

  useEffect(() => {
    if (activeItem && activeItem.voyage.clsgn !== selectedClsgn) {
      onSelectClsgn(activeItem.voyage.clsgn);
    }
  }, [activeItem, selectedClsgn, onSelectClsgn]);

  const checklistItems = HAZMAT_RESPONSE_CHECKLISTS[scenario];
  const checkedList = checklistItems.map((text, idx) => ({
    text,
    checked: Boolean(checkedMap[`${activeItem?.voyage.clsgn || 'none'}-${scenario}-${idx}`]),
  }));
  const checkedCount = checkedList.filter((c) => c.checked).length;

  // Live weather & tide/current summary for the active hazmat vessel's port
  const portEnvSummary = useMemo(() => {
    const port = activeItem?.voyage.prtAgNm || '제주';
    const targetZoneId = port === '서귀포' ? '901' : '900';
    const zoneWx =
      liveSeaConditions.find((z) => z.zoneId === targetZoneId) || liveSeaConditions[0] || null;
    const weatherText = zoneWx
      ? `${zoneWx.zoneName} 파고 ${zoneWx.waveHeight}m · 풍속 ${zoneWx.windSpeed}m/s (돌풍 ${zoneWx.windGusts}m/s)`
      : '실시간 해양기상 미확인';

    const kmaText = kmaWarningStatus?.linked
      ? `${kmaWarningStatus.state}${
          kmaWarningStatus.rawSummary ? ` (${kmaWarningStatus.rawSummary})` : ''
        }`
      : '미연동 (기상청 기상특보 미확인)';

    let tideCurrentText = '미연동 (국립해양조사원 조석·조류 미확인)';
    if (tideCurrentStatus?.linked) {
      const portTides = tideCurrentStatus.tides
        .filter((t) => t.port === port && t.time.startsWith(briefing.dutyDate))
        .slice(0, 2);
      const portCurrents = tideCurrentStatus.currents
        .filter((c) => c.port === port && c.time.startsWith(briefing.dutyDate))
        .sort((a, b) => b.speedKnots - a.speedKnots);
      const topCurrent = portCurrents[0];
      const parts: string[] = [];
      if (portTides.length > 0) {
        parts.push(
          portTides.map((t) => `${t.extremeType} ${t.time.slice(11, 16)}(${t.levelCm}cm)`).join(', '),
        );
      }
      if (topCurrent) {
        parts.push(
          `최대조류 ${topCurrent.speedKnots}kn(${topCurrent.direction}, ${topCurrent.time.slice(11, 16)})`,
        );
      }
      tideCurrentText = parts.length > 0 ? parts.join(' / ') : '해당 기준일 조석·조류 예보 없음';
    }

    return { weatherText, kmaText, tideCurrentText };
  }, [activeItem, liveSeaConditions, kmaWarningStatus, tideCurrentStatus, briefing.dutyDate]);

  // Auto-generated concise incident report bullet draft (Section 8)
  const autoIncidentDraft = useMemo(() => {
    if (!activeItem) return '';
    const v = activeItem.voyage;
    const nowKst = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
    const doneItems = checkedList.filter((c) => c.checked).map((c) => `  · [완료] ${c.text}`);
    const todoItems = checkedList.filter((c) => !c.checked).map((c) => `  · [미완료] ${c.text}`);

    return [
      `[제주광역VTS 위험화물선 사고 초기 대응 보고 초안 — ${scenario}]`,
      `□ 작성 시각(KST): ${nowKst}`,
      `□ 대상 선박: ${v.vsslNm} (호출부호: ${v.clsgn || '미확인'} / ${activeItem.hazmatCategory} / ${v.vsslKndNm} / ${v.vsslGrtg.toLocaleString()} GT)`,
      `□ 위치 · 선석: ${v.prtAgNm}항 ${v.berth || '선석 미확인'} (입항 ${activeItem.arrivalLabel} ~ 출항 ${activeItem.departureLabel})`,
      `□ 적재 화물: ${v.primaryCargoItem || '미확인'} / 신고 물동량 ${
        v.cargoVolume > 0 ? `${Math.round(v.cargoVolume).toLocaleString()} R/T` : '미확인'
      } (상대항: ${v.counterPort || '미확인'} / 선사: ${v.harborEntrpsNm || '미확인'})`,
      `□ 현장 기상 · 특보: ${portEnvSummary.weatherText} | 기상특보: ${portEnvSummary.kmaText}`,
      `□ 조석 · 조류: ${portEnvSummary.tideCurrentText}`,
      `□ 초기 대응 체크리스트 진행 현황 (${checkedCount}/${checklistItems.length}건 확인):`,
      ...(doneItems.length > 0 ? doneItems : ['  · 완료 체크 항목 없음']),
      ...(todoItems.length > 0 ? todoItems : ['  · 모든 점검 항목 확인 완료']),
      `※ 본 초안은 화면 내 임시 작성본이며 서버에 저장되지 않습니다. 실제 보고 전 관제사 현장 확인 후 사용하십시오.`,
    ].join('\n');
  }, [activeItem, scenario, checkedList, checkedCount, checklistItems.length, portEnvSummary]);

  useEffect(() => {
    if (!isDraftManuallyEdited) {
      setEditedDraft(autoIncidentDraft);
    }
  }, [autoIncidentDraft, isDraftManuallyEdited]);

  // Reset manual edit flag when switching vessel or scenario
  useEffect(() => {
    setIsDraftManuallyEdited(false);
    setEditedDraft(autoIncidentDraft);
  }, [activeItem?.voyage.clsgn, scenario]);

  const handleCopyDraft = async () => {
    try {
      await navigator.clipboard.writeText(editedDraft);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      const el = document.getElementById('incident-draft-editor') as HTMLTextAreaElement | null;
      if (el) {
        el.select();
        document.execCommand('copy');
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      }
    }
  };

  return (
    <div className="stack-lg">
      {/* Header Status Strip */}
      <section className="freshness-bar" aria-label="위험화물 감시 기준 정보">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span className="badge badge-red">
            <ShieldAlert size={12} /> {briefing.dutyDate} 감시 대상 위험화물선 {briefing.hazmatToday.length}척
          </span>
          <span className="badge badge-neutral">
            Port-MIS {portMisFresh.timeLabel} · {portMisFresh.elapsedLabel}
          </span>
          <span className="badge badge-neutral">
            해양기상 {weatherFresh.timeLabel} · {weatherFresh.elapsedLabel}
          </span>
        </div>
        <button
          type="button"
          className="btn btn-sm"
          onClick={onOpenCumulativeHazmatStats}
        >
          90일 위험화물 누적 통계(통계·보고) <ArrowRight size={13} />
        </button>
      </section>

      {briefing.hazmatToday.length === 0 ? (
        <section className="panel" style={{ padding: '28px 20px', textAlign: 'center' }}>
          <CheckCircle2 size={28} style={{ color: 'var(--text-muted)', marginBottom: '8px' }} />
          <h2 className="panel-title" style={{ marginBottom: '6px' }}>
            {briefing.dutyDate} 기준 확인된 위험화물운반선 입출항이 없습니다
          </h2>
          <p style={{ margin: '0 0 14px', fontSize: '13px', color: 'var(--text-muted)' }}>
            다른 기준일을 선택하거나, 과거 90일 제주·서귀포 위험화물선 전체 목록을 통계·보고 메뉴에서 확인할 수 있습니다.
          </p>
          <button
            type="button"
            className="btn btn-primary btn-touch"
            onClick={onOpenCumulativeHazmatStats}
          >
            누적 위험화물선 목록 보기
          </button>
        </section>
      ) : (
        <>
          {/* Today's Hazmat Watch Cards */}
          <section aria-label="오늘 위험화물선 감시 카드 목록">
            <div style={{ marginBottom: '10px' }}>
              <h2 className="panel-title">오늘·기준일 위험화물선 감시 목록</h2>
              <p className="panel-subtitle">
                카드를 누르면 아래에 선박·화물·선석·기상·특보·조석/조류 집약 정보, 10초 대응 체크리스트(보기·화면점검 전용) 및 보고용 개조식 초안이 즉시 열립니다
              </p>
            </div>

            <div className="hazmat-card-grid">
              {briefing.hazmatToday.map((item) => {
                const isSelected = activeItem?.voyage.id === item.voyage.id;
                const isHighHazard =
                  item.hazmatCategory === 'LPG·가스 운반선' ||
                  item.hazmatCategory === '케미칼 운반선';
                return (
                  <button
                    key={item.voyage.id}
                    type="button"
                    className={`hazmat-watch-card ${isSelected ? 'active' : ''}`}
                    onClick={() => onSelectClsgn(item.voyage.clsgn)}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Flame
                          size={15}
                          style={{
                            color: isHighHazard ? 'var(--alert-red)' : 'var(--alert-amber)',
                          }}
                        />
                        <span style={{ fontSize: '15px', fontWeight: 700 }}>
                          {item.voyage.vsslNm}
                        </span>
                        <span className="callsign-code" style={{ marginLeft: 0 }}>
                          {item.voyage.clsgn || '미확인'}
                        </span>
                      </div>
                      <span className={`badge ${isHighHazard ? 'badge-red' : 'badge-amber'}`}>
                        {item.hazmatCategory}
                      </span>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        flexWrap: 'wrap',
                        fontSize: '12.5px',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <Anchor size={13} />
                        <strong>
                          {item.voyage.prtAgNm}항 {item.voyage.berth || '선석 미확인'}
                        </strong>
                      </span>
                      <span>·</span>
                      <span>품목: {item.voyage.primaryCargoItem || '미확인'}</span>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                        flexWrap: 'wrap',
                        fontSize: '12px',
                        color: 'var(--text-muted)',
                      }}
                    >
                      <span
                        className="tabular"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                      >
                        <Clock size={12} /> {item.arrivalLabel} ~ {item.departureLabel}
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {item.isNight && (
                          <span className="badge badge-amber">
                            <Moon size={11} /> 야간·새벽
                          </span>
                        )}
                        <span className="badge badge-neutral tabular">
                          과거 {item.pastCallCount}회 기항
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 10-Second Initial Accident Response Panel (Section 8 Enhanced, View/Local-Check Only) */}
          {activeItem && (
            <section className="panel" aria-label="10초 사고 초기 대응 화면">
              <div
                className="panel-header"
                style={{
                  borderBottom: '2px solid var(--alert-red)',
                  background: 'var(--alert-red-soft)',
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <AlertOctagon size={18} style={{ color: 'var(--alert-red)' }} />
                    <h2 className="panel-title" style={{ fontSize: '17px' }}>
                      10초 사고 초기 대응 — {activeItem.voyage.vsslNm}
                    </h2>
                    <span className="badge badge-red">{activeItem.hazmatCategory}</span>
                    <span
                      className="badge badge-neutral"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      {activeItem.voyage.clsgn || '호출부호 미확인'}
                    </span>
                    <span className="badge badge-neutral">화면 점검 전용 · 서버 저장 없음</span>
                  </div>
                  <p className="panel-subtitle" style={{ marginTop: '4px', color: 'var(--text-primary)' }}>
                    {activeItem.voyage.prtAgNm}항 {activeItem.voyage.berth || '선석 미확인'} · 입항{' '}
                    {activeItem.arrivalLabel} ~ 출항 {activeItem.departureLabel} · 총톤수{' '}
                    {activeItem.voyage.vsslGrtg.toLocaleString()} GT · 적재{' '}
                    {activeItem.voyage.cargoVolume > 0
                      ? `${Math.round(activeItem.voyage.cargoVolume).toLocaleString()} R/T`
                      : '미확인'}
                  </p>
                </div>
              </div>

              <div className="panel-body stack-lg">
                {/* Consolidated Official Vessel + Berth + Live Weather + KMA Warning + Tide/Current Grid */}
                <div className="spec-grid">
                  <div className="spec-cell">
                    <div className="spec-cell-label">선종 · 선석 · 정박지</div>
                    <div className="spec-cell-value" style={{ fontSize: '13px' }}>
                      {activeItem.voyage.vsslKndNm} · {activeItem.voyage.prtAgNm}항{' '}
                      {activeItem.voyage.berth || '미확인'}
                    </div>
                  </div>
                  <div className="spec-cell">
                    <div className="spec-cell-label">신고 화물 품목 · 상대항 · 과거 기항</div>
                    <div className="spec-cell-value" style={{ fontSize: '13px' }}>
                      {activeItem.voyage.primaryCargoItem || '미확인'} (
                      {activeItem.voyage.counterPort || '미확인'}) ·{' '}
                      {activeProfile ? `${activeProfile.callCount}회` : `${activeItem.pastCallCount}회`}
                    </div>
                  </div>
                  <div className="spec-cell">
                    <div className="spec-cell-label" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <Waves size={12} /> 현재 해역 기상 · 기상청 특보
                    </div>
                    <div className="spec-cell-value" style={{ fontSize: '12.5px', lineHeight: 1.4 }}>
                      <div>{portEnvSummary.weatherText}</div>
                      <div style={{ color: kmaWarningStatus?.state === '발효' ? 'var(--alert-red)' : 'var(--text-secondary)', marginTop: '2px' }}>
                        <CloudLightning size={11} style={{ verticalAlign: '-1px', marginRight: '3px' }} />
                        특보: {portEnvSummary.kmaText}
                      </div>
                    </div>
                  </div>
                  <div className="spec-cell">
                    <div className="spec-cell-label" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <Anchor size={12} /> 조석 · 조류 (국립해양조사원)
                    </div>
                    <div className="spec-cell-value" style={{ fontSize: '12.5px', lineHeight: 1.4 }}>
                      {portEnvSummary.tideCurrentText}
                    </div>
                  </div>
                </div>

                {/* Split: View-Only Local Checklist (Left) + Auto-Generated Editable Report Draft (Right) */}
                <div className="two-col-equal">
                  {/* Existing Scenario Checklist (View & Browser-Local Check Only) */}
                  <div
                    style={{
                      padding: '14px',
                      borderRadius: 'var(--radius-md)',
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div style={{ marginBottom: '12px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' }}>
                        <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 700 }}>
                          사고 유형별 초기 관제 대응 체크리스트
                        </h3>
                        <span className="badge badge-neutral tabular">
                          점검 {checkedCount} / {checklistItems.length}
                        </span>
                      </div>
                      <div className="segmented" style={{ width: '100%', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)' }}>
                        {INCIDENT_SCENARIOS.map((sc) => (
                          <button
                            key={sc}
                            type="button"
                            style={{ minHeight: '40px' }}
                            className={scenario === sc ? 'active' : ''}
                            onClick={() => setScenario(sc)}
                          >
                            {sc}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {checklistItems.map((itemText, idx) => {
                        const key = `${activeItem.voyage.clsgn}-${scenario}-${idx}`;
                        const checked = Boolean(checkedMap[key]);
                        return (
                          <label
                            key={key}
                            style={{
                              display: 'flex',
                              alignItems: 'flex-start',
                              gap: '10px',
                              fontSize: '13px',
                              cursor: 'pointer',
                              padding: '9px 10px',
                              borderRadius: 'var(--radius-sm)',
                              background: checked ? 'var(--success-green-soft)' : 'var(--bg-surface)',
                              border: '1px solid var(--border-subtle)',
                              lineHeight: 1.45,
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                setCheckedMap((prev) => ({ ...prev, [key]: e.target.checked }));
                                setIsDraftManuallyEdited(false);
                              }}
                              style={{ marginTop: '3px', width: '16px', height: '16px', flexShrink: 0 }}
                            />
                            <span>{itemText}</span>
                          </label>
                        );
                      })}
                    </div>

                    <p style={{ margin: '10px 0 0', fontSize: '11.5px', color: 'var(--text-muted)' }}>
                      ※ 체크 표시는 현재 화면에서만 임시 반영되며 서버에 저장되지 않습니다. 체크 진행 상황은 우측 보고 초안에 즉시 반영됩니다.
                    </p>
                  </div>

                  {/* Auto-Generated Incident Report Draft (Editable + Copy, No Server Save) */}
                  <div
                    style={{
                      padding: '14px',
                      borderRadius: 'var(--radius-md)',
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <h3
                        style={{
                          margin: 0,
                          fontSize: '14px',
                          fontWeight: 700,
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                        }}
                      >
                        <FileText size={15} /> 사고 보고용 개조식 초안
                      </h3>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        {isDraftManuallyEdited && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => {
                              setIsDraftManuallyEdited(false);
                              setEditedDraft(autoIncidentDraft);
                            }}
                          >
                            <RotateCcw size={13} /> 자동 초안 복원
                          </button>
                        )}
                        <button
                          id="btn-copy-incident-draft"
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={handleCopyDraft}
                        >
                          {copied ? <Check size={14} /> : <Copy size={14} />}
                          {copied ? '초안 복사됨' : '초안 복사'}
                        </button>
                      </div>
                    </div>

                    <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)' }}>
                      선박 제원·현장 기상·특보·조석/조류 및 체크리스트 진행 상황이 자동 반영됩니다. 보고 전 직접 수정 후 복사하세요.
                    </p>

                    <textarea
                      id="incident-draft-editor"
                      className="textarea-box briefing-box"
                      style={{ minHeight: '280px', flex: 1 }}
                      value={editedDraft}
                      onChange={(e) => {
                        setIsDraftManuallyEdited(true);
                        setEditedDraft(e.target.value);
                      }}
                    />
                  </div>
                </div>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

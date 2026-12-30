import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileSpreadsheet,
  FileText,
  Printer,
  RotateCcw,
  Save,
} from 'lucide-react';
import type {
  AnomalyItem,
  CargoMonthlyStat,
  HarborMonthlyStat,
  MarineWeatherDaily,
  SnapshotMetadata,
  VesselProfile,
  VesselVoyageRecord,
  WeatherRushEvent,
} from '../types/maritime';
import type {
  AlertThresholdConfig,
  DailyObservationLog,
} from '../utils/dutyBriefingEngine';
import {
  buildAvailablePeriodOptions,
  generatePeriodReportDraft,
  type ReportPeriodType,
  type SavedPeriodReportDraft,
} from '../utils/periodReportGenerator';
import { exportWorkbookReport } from '../utils/weatherCorrelation';

interface BriefingAndAuditTabProps {
  portFilter: string;
  waveThreshold: number;
  windThreshold: number;
  thresholds: AlertThresholdConfig;
  anomalies: AnomalyItem[];
  allVoyages: VesselVoyageRecord[];
  voyages: VesselVoyageRecord[];
  profiles: VesselProfile[];
  harborMonthly: HarborMonthlyStat[];
  cargoMonthly: CargoMonthlyStat[];
  weatherDaily: MarineWeatherDaily[];
  dailyObservationLogs: DailyObservationLog[];
  rushEvents: WeatherRushEvent[];
  metadata: SnapshotMetadata;
  savedReports: Record<string, SavedPeriodReportDraft>;
  onSaveEditedReport: (draft: {
    periodKey: string;
    periodType: ReportPeriodType;
    autoText: string;
    editedText: string;
  }) => Promise<{ persisted: 'server' | 'local' }>;
}

const TYPE_LABEL: Record<AnomalyItem['type'], string> = {
  duplicate: '중복 의심',
  'missing-cargo': '물동량 누락',
  'stay-outlier': '장기 체류',
  'volume-outlier': '물동량 이상치',
};

export function BriefingAndAuditTab({
  portFilter,
  waveThreshold,
  windThreshold,
  thresholds,
  anomalies,
  allVoyages,
  voyages,
  profiles,
  harborMonthly,
  cargoMonthly,
  weatherDaily,
  dailyObservationLogs,
  rushEvents,
  metadata,
  savedReports,
  onSaveEditedReport,
}: BriefingAndAuditTabProps) {
  const [periodType, setPeriodType] = useState<ReportPeriodType>('monthly');
  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string>('');
  const [viewMode, setViewMode] = useState<'edited' | 'auto'>('edited');
  const [editorText, setEditorText] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState('');
  const [copied, setCopied] = useState(false);
  const [resolvedIds, setResolvedIds] = useState<Set<string>>(() => new Set());
  const [typeFilter, setTypeFilter] = useState<string>('ALL');

  const periodOptions = useMemo(
    () =>
      buildAvailablePeriodOptions({
        periodType,
        voyages: allVoyages,
        harborMonthly,
        cargoMonthly,
      }),
    [periodType, allVoyages, harborMonthly, cargoMonthly],
  );

  const activePeriod = useMemo(() => {
    if (periodOptions.length === 0) return null;
    return periodOptions.find((p) => p.key === selectedPeriodKey) || periodOptions[0];
  }, [periodOptions, selectedPeriodKey]);

  useEffect(() => {
    if (activePeriod && activePeriod.key !== selectedPeriodKey) {
      setSelectedPeriodKey(activePeriod.key);
    }
  }, [activePeriod, selectedPeriodKey]);

  const generatedReport = useMemo(
    () =>
      generatePeriodReportDraft({
        period: activePeriod,
        periodType,
        portFilter,
        voyages: allVoyages,
        harborMonthly,
        cargoMonthly,
        weatherDaily,
        dailyObservationLogs,
        waveThreshold,
        windThreshold,
        thresholds,
      }),
    [
      activePeriod,
      periodType,
      portFilter,
      allVoyages,
      harborMonthly,
      cargoMonthly,
      weatherDaily,
      dailyObservationLogs,
      waveThreshold,
      windThreshold,
      thresholds,
    ],
  );

  const storageKey = `${generatedReport.periodKey}::${portFilter}`;
  const savedDraft = savedReports[storageKey] || savedReports[generatedReport.periodKey];

  useEffect(() => {
    if (viewMode === 'auto') {
      setEditorText(generatedReport.fullText);
    } else if (savedDraft && savedDraft.editedText) {
      setEditorText(savedDraft.editedText);
    } else {
      setEditorText(generatedReport.fullText);
    }
  }, [generatedReport.fullText, savedDraft, viewMode]);

  const handleSave = async () => {
    if (generatedReport.isInsufficient) return;
    setSaving(true);
    setSaveNotice('');
    try {
      const res = await onSaveEditedReport({
        periodKey: storageKey,
        periodType,
        autoText: generatedReport.fullText,
        editedText: editorText,
      });
      setSaveNotice(
        res.persisted === 'server'
          ? '수정본이 서버(data-live)에 자동 생성본과 구분 저장되었습니다.'
          : '수정본이 현재 브라우저에 자동 생성본과 구분 저장되었습니다.',
      );
      window.setTimeout(() => setSaveNotice(''), 3500);
    } catch (err) {
      setSaveNotice(err instanceof Error ? err.message : '수정본 저장 실패');
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async () => {
    const textToCopy = viewMode === 'auto' ? generatedReport.fullText : editorText;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      const el = document.getElementById('period-report-editor') as HTMLTextAreaElement | null;
      if (el) {
        el.select();
        document.execCommand('copy');
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      }
    }
  };

  const toggleResolved = (id: string) => {
    setResolvedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const filteredAnomalies =
    typeFilter === 'ALL' ? anomalies : anomalies.filter((a) => a.type === typeFilter);

  return (
    <div className="stack-lg">
      {/* Section 6: Monthly / Quarterly Report Sentence Auto-Draft (replaces legacy '기간 관제 현황 보고서 초안') */}
      <section className="panel" aria-label="월간·분기 보고 문장 자동 초안">
        <div className="panel-header">
          <div>
            <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <FileText size={16} /> 월간·분기 보고 문장 자동 초안
            </h2>
            <p className="panel-subtitle">
              실제 공식 집계 수치와 근거 기간만으로 5대 항목 개조식 초안을 생성합니다 (추측 금지 · 데이터 부족 기간 자동 표시)
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <div className="segmented" role="group" aria-label="보고서 기간 단위">
              <button
                type="button"
                className={periodType === 'monthly' ? 'active' : ''}
                onClick={() => setPeriodType('monthly')}
              >
                월간 보고
              </button>
              <button
                type="button"
                className={periodType === 'quarterly' ? 'active' : ''}
                onClick={() => setPeriodType('quarterly')}
              >
                분기 보고
              </button>
            </div>
            <select
              id="period-report-select"
              aria-label="보고 기간 선택"
              className="select-control tabular"
              value={activePeriod?.key || ''}
              onChange={(e) => setSelectedPeriodKey(e.target.value)}
            >
              {periodOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="panel-body stack-lg" style={{ gap: '14px' }}>
          {generatedReport.isInsufficient ? (
            <div
              style={{
                padding: '18px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--alert-amber-soft)',
                border: '1px solid var(--border-subtle)',
                fontSize: '13.5px',
                fontWeight: 600,
              }}
            >
              데이터 부족 — {generatedReport.insufficientReason}
            </div>
          ) : (
            <>
              {/* Structured 5-Item Evidence Preview Cards */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {generatedReport.bullets.map((b) => (
                  <div
                    key={b.section}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 'var(--radius-sm)',
                      background: b.insufficient ? 'var(--alert-amber-soft)' : 'var(--bg-elevated)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                        flexWrap: 'wrap',
                        marginBottom: '4px',
                      }}
                    >
                      <strong style={{ fontSize: '13px' }}>{b.section}</strong>
                      <span className="badge badge-neutral tabular">기준: {b.periodRef}</span>
                    </div>
                    <div style={{ fontSize: '13px', lineHeight: 1.5, marginBottom: '4px' }}>
                      {b.sentence}
                    </div>
                    <div className="tabular" style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                      {b.evidence}
                    </div>
                  </div>
                ))}
              </div>

              {/* Editor Toolbar: Auto vs Saved Edited Separation + Copy + Excel Export */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '10px',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <div className="segmented" role="group" aria-label="초안 보기 전환">
                    <button
                      type="button"
                      className={viewMode === 'edited' ? 'active' : ''}
                      onClick={() => setViewMode('edited')}
                    >
                      수정본 편집 {savedDraft ? '(저장됨)' : ''}
                    </button>
                    <button
                      type="button"
                      className={viewMode === 'auto' ? 'active' : ''}
                      onClick={() => setViewMode('auto')}
                    >
                      자동 생성본 (원본)
                    </button>
                  </div>
                  {savedDraft && (
                    <span className="badge badge-teal tabular">
                      최근 수정 저장: {savedDraft.updatedAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {viewMode === 'edited' && (
                    <>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setEditorText(generatedReport.fullText)}
                      >
                        <RotateCcw size={13} /> 자동 초안으로 초기화
                      </button>
                      <button
                        id="btn-save-period-report"
                        type="button"
                        className="btn btn-sm"
                        onClick={handleSave}
                        disabled={saving}
                      >
                        <Save size={13} /> {saving ? '저장 중...' : '수정본 구분 저장'}
                      </button>
                    </>
                  )}
                  <button
                    id="btn-copy-briefing"
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={handleCopy}
                  >
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                    {copied ? '전체 복사됨' : '전체 복사'}
                  </button>
                  <button
                    id="btn-export-xlsx"
                    type="button"
                    className="btn btn-sm"
                    onClick={() =>
                      exportWorkbookReport({
                        voyages,
                        profiles,
                        harborMonthly,
                        cargoMonthly,
                        rushEvents,
                        anomalies,
                        reportDraftText: viewMode === 'auto' ? generatedReport.fullText : editorText,
                        reportTitle: `보고초안_${generatedReport.periodKey}`,
                      })
                    }
                  >
                    <FileSpreadsheet size={14} /> 엑셀(.xlsx) 내보내기
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm no-print"
                    onClick={() => window.print()}
                  >
                    <Printer size={14} /> 인쇄 / PDF
                  </button>
                </div>
              </div>

              {saveNotice && (
                <div style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--accent-teal)' }}>
                  {saveNotice}
                </div>
              )}

              <textarea
                id="period-report-editor"
                className="textarea-box briefing-box"
                readOnly={viewMode === 'auto'}
                value={viewMode === 'auto' ? generatedReport.fullText : editorText}
                onChange={(e) => setEditorText(e.target.value)}
              />
            </>
          )}
        </div>
      </section>

      {/* Automated Data Audit / Anomaly Checklist (Preserved per Section 6) */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h3 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <AlertTriangle size={16} style={{ color: 'var(--alert-amber)' }} /> 자동 데이터 검수 알림 ({anomalies.length}건 중 {resolvedIds.size}건 확인 완료)
            </h3>
            <p className="panel-subtitle">
              2시간 이내 연속 중복 입항, 5일(120h) 이상 장기 체류, 상위 IQR 초과 대형 물동량 신고 자동 감지
            </p>
          </div>
          <div className="segmented">
            <button
              type="button"
              className={typeFilter === 'ALL' ? 'active' : ''}
              onClick={() => setTypeFilter('ALL')}
            >
              전체 ({anomalies.length})
            </button>
            <button
              type="button"
              className={typeFilter === 'duplicate' ? 'active' : ''}
              onClick={() => setTypeFilter('duplicate')}
            >
              중복 의심
            </button>
            <button
              type="button"
              className={typeFilter === 'stay-outlier' ? 'active' : ''}
              onClick={() => setTypeFilter('stay-outlier')}
            >
              장기 체류
            </button>
            <button
              type="button"
              className={typeFilter === 'volume-outlier' ? 'active' : ''}
              onClick={() => setTypeFilter('volume-outlier')}
            >
              물동량 이상치
            </button>
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th style={{ width: '74px' }}>확인</th>
                <th>유형</th>
                <th>항만</th>
                <th>선명 (호출부호)</th>
                <th>입항일시</th>
                <th>검수 사유</th>
              </tr>
            </thead>
            <tbody>
              {filteredAnomalies.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: '24px', color: 'var(--text-muted)' }}>
                    해당 유형의 검수 알림이 없습니다.
                  </td>
                </tr>
              ) : (
                filteredAnomalies.map((item) => {
                  const done = resolvedIds.has(item.id);
                  return (
                    <tr key={item.id} style={{ opacity: done ? 0.55 : 1 }}>
                      <td>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => toggleResolved(item.id)}
                          aria-label={`${item.vesselName} 확인 상태 전환`}
                        >
                          <CheckCircle2
                            size={14}
                            style={{ color: done ? 'var(--success-green)' : 'var(--text-muted)' }}
                          />
                        </button>
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            item.severity === 'high' ? 'badge-red' : 'badge-amber'
                          }`}
                        >
                          {TYPE_LABEL[item.type]}
                        </span>
                      </td>
                      <td>{item.portName}</td>
                      <td>
                        <strong>{item.vesselName}</strong>{' '}
                        <span className="callsign-code">{item.callSign}</span>
                      </td>
                      <td className="tabular">
                        {item.timestamp ? item.timestamp.slice(0, 16).replace('T', ' ') : '-'}
                      </td>
                      <td>{item.message}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Data Provenance / Factual Verification Notice */}
      <section className="panel">
        <div className="panel-header">
          <h3 className="panel-title">데이터 출처 및 사실 검증 정보</h3>
        </div>
        <div className="panel-body" style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
          <p style={{ margin: '0 0 8px' }}>
            <strong>기준 안내:</strong> {metadata.note}
          </p>
          <p style={{ margin: '0 0 8px' }}>
            <strong>최근 공식 스냅샷 수집 시각:</strong>{' '}
            <span className="tabular">{metadata.fetchedAt.slice(0, 19).replace('T', ' ')} UTC</span>{' '}
            (관제 항차 {metadata.voyagePeriod.start} ~ {metadata.voyagePeriod.end} / 공식 월별통계{' '}
            {metadata.monthlyPeriod.start} ~ {metadata.monthlyPeriod.end})
          </p>
          <ul style={{ margin: '6px 0 0', paddingLeft: '18px' }}>
            {metadata.sources.map((src) => (
              <li key={src} style={{ marginBottom: '3px' }}>
                {src}
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}

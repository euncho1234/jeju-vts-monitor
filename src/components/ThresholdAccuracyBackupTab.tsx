import { useMemo, useState } from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  DatabaseBackup,
  History,
  ShieldCheck,
  SlidersHorizontal,
  Target,
} from 'lucide-react';
import type {
  AlertFeedbackRecord,
  AlertThresholdConfig,
  BackupMeta,
  MergeGuardStatus,
  PredictionAccuracyRecord,
  ThresholdHistoryEntry,
} from '../utils/dutyBriefingEngine';
import {
  buildThresholdAdjustmentReport,
  MIN_ACCURACY_SAMPLE,
  MIN_FEEDBACK_SAMPLE,
  summarizePredictionAccuracy,
} from '../utils/thresholdAndAccuracy';

interface ThresholdAccuracyBackupTabProps {
  thresholds: AlertThresholdConfig;
  thresholdHistory: ThresholdHistoryEntry[];
  feedbackRecords: AlertFeedbackRecord[];
  predictionRecords: PredictionAccuracyRecord[];
  backupMeta?: BackupMeta;
  mergeGuardStatus?: MergeGuardStatus;
  adminSecretRequired: boolean;
  onApproveThreshold: (params: {
    key: keyof AlertThresholdConfig;
    newValue: number;
    reason: string;
    adminSecret: string;
  }) => Promise<string>;
  onRestoreBackup: (adminSecret: string) => Promise<string>;
}

export function ThresholdAccuracyBackupTab({
  thresholds,
  thresholdHistory,
  feedbackRecords,
  predictionRecords,
  backupMeta,
  mergeGuardStatus,
  adminSecretRequired,
  onApproveThreshold,
  onRestoreBackup,
}: ThresholdAccuracyBackupTabProps) {
  const [adminSecret, setAdminSecret] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [busyKey, setBusyKey] = useState('');

  const thresholdRows = useMemo(
    () => buildThresholdAdjustmentReport(feedbackRecords, thresholds),
    [feedbackRecords, thresholds],
  );
  const predSummary = useMemo(
    () => summarizePredictionAccuracy(predictionRecords),
    [predictionRecords],
  );

  const handleApprove = async (
    key: keyof AlertThresholdConfig,
    newValue: number,
    reason: string,
  ) => {
    setBusyKey(key);
    setActionMessage('');
    try {
      const msg = await onApproveThreshold({ key, newValue, reason, adminSecret });
      setActionMessage(msg);
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : '임계값 승인 실패');
    } finally {
      setBusyKey('');
    }
  };

  const handleRestore = async () => {
    if (!window.confirm('직전 1세대 백업(backup_prev)으로 스냅샷을 복구하시겠습니까?')) {
      return;
    }
    setBusyKey('restore');
    setActionMessage('');
    try {
      const msg = await onRestoreBackup(adminSecret);
      setActionMessage(msg);
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : '백업 복구 실패');
    } finally {
      setBusyKey('');
    }
  };

  return (
    <div className="stack-lg">
      {/* Admin Auth Secret Bar (only shown when ADMIN_ACTION_SECRET is configured, or optional note) */}
      <section className="panel" aria-label="관리자 승인 보안 확인">
        <div className="panel-body" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
            <strong>관리자 수동 승인 원칙:</strong> 경고 임계값 변경과 1세대 백업 복구는 자동 실행되지 않으며 관리자가 직접 승인 버튼을 눌렀을 때만 적용됩니다.
          </div>
          {adminSecretRequired && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <label className="filter-label" htmlFor="admin-secret-input">
                관리자 승인 암호
              </label>
              <input
                id="admin-secret-input"
                type="password"
                className="input-control"
                placeholder="ADMIN_ACTION_SECRET 입력"
                value={adminSecret}
                onChange={(e) => setAdminSecret(e.target.value)}
                style={{ width: '210px' }}
              />
            </div>
          )}
        </div>
        {actionMessage && (
          <div
            style={{
              padding: '8px 16px 12px',
              fontSize: '12.5px',
              fontWeight: 600,
              color: 'var(--brand-primary)',
            }}
          >
            {actionMessage}
          </div>
        )}
      </section>

      {/* 1. Section 7: Warning Threshold Adjustment Report */}
      <section className="panel" aria-label="경고 임계값 조정 리포트">
        <div className="panel-header">
          <div>
            <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <SlidersHorizontal size={16} /> 경고 임계값 조정 리포트 (자동 조정 금지 · 관리자 수동 승인)
            </h2>
            <p className="panel-subtitle">
              현재 적용 기준: 선석 겹침 {thresholds.berthOverlapMin}분+ · 동시 진입 {thresholds.simWindowMin}분 내 {thresholds.simMinVessels}척+(위험물 {thresholds.simMinWithHazmat}척+) · 야간 {thresholds.nightStartHour}~0{thresholds.nightEndHour}시 · 장기 체류 {thresholds.longStayHours}시간+ · 대형 물동량 {thresholds.largeCargoRt.toLocaleString()} R/T+
            </p>
          </div>
          <span className="badge badge-neutral tabular">
            최소 표본 기준: 경고 종류별 {MIN_FEEDBACK_SAMPLE}건
          </span>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>경고 종류</th>
                <th className="num-col">유용함</th>
                <th className="num-col">오경고</th>
                <th className="num-col">오경고 비율</th>
                <th>최근 사례</th>
                <th>조정안 · 관리자 승인</th>
              </tr>
            </thead>
            <tbody>
              {thresholdRows.map((row) => (
                <tr key={row.category}>
                  <td>
                    <strong>{row.category}</strong>
                  </td>
                  <td className="num-col tabular">{row.usefulCount}</td>
                  <td className="num-col tabular">{row.falsePositiveCount}</td>
                  <td className="num-col tabular">
                    {row.falsePositiveRatePct !== null ? `${row.falsePositiveRatePct}%` : '-'}
                  </td>
                  <td style={{ fontSize: '12px', maxWidth: '280px' }}>
                    {row.recentExamples.length === 0 ? (
                      <span style={{ color: 'var(--text-muted)' }}>기록 없음</span>
                    ) : (
                      row.recentExamples.map((ex, i) => (
                        <div key={`${ex.alertId}-${i}`} style={{ marginBottom: '2px' }}>
                          <span
                            className={`badge ${ex.verdict === 'useful' ? 'badge-green' : 'badge-amber'}`}
                            style={{ marginRight: '4px' }}
                          >
                            {ex.verdict === 'useful' ? '유용' : '오경고'}
                          </span>
                          <span>{ex.headline.slice(0, 44)}</span>
                        </div>
                      ))
                    )}
                  </td>
                  <td>
                    {!row.hasEnoughSample ? (
                      <span className="badge badge-neutral tabular">
                        데이터 부족 ({row.totalCount}/{MIN_FEEDBACK_SAMPLE}건)
                      </span>
                    ) : row.proposal ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                          {row.proposal.rationale}
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={busyKey === row.proposal.thresholdKey}
                          onClick={() =>
                            handleApprove(
                              row.proposal!.thresholdKey,
                              row.proposal!.proposedValue,
                              row.proposal!.rationale,
                            )
                          }
                        >
                          <ShieldCheck size={13} /> 관리자 승인 적용 ({row.proposal.currentValue}→
                          {row.proposal.proposedValue}
                          {row.proposal.unit})
                        </button>
                      </div>
                    ) : (
                      <span className="badge badge-green">현 기준 유지 적합</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {thresholdHistory.length > 0 && (
          <div className="panel-body" style={{ borderTop: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '12.5px', fontWeight: 700, marginBottom: '6px' }}>
              관리자 임계값 승인 이력 ({thresholdHistory.length}건)
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
              {thresholdHistory.slice(0, 5).map((h) => (
                <div key={h.id} className="tabular">
                  • {h.approvedAt.slice(0, 16).replace('T', ' ')} — {h.key}: {h.oldValue} →{' '}
                  <strong>{h.newValue}</strong> ({h.reason})
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 2. Section 7: Prediction Accuracy Log */}
      <section className="panel" aria-label="예측 정확도 기록">
        <div className="panel-header">
          <div>
            <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Target size={16} /> 기상 해제 밀집 · 혼잡 예측 정확도 기록
            </h2>
            <p className="panel-subtitle">
              예측 발생 시 자동 기록하고, 대상일 경과 후 실제 Port-MIS 입항 기록과 자동 대조합니다 (표본 {MIN_ACCURACY_SAMPLE}건 미만 시 적중률 % 미표시)
            </p>
          </div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <span className="badge badge-neutral tabular">
              전체 {predSummary.total}건 · 검증 완료 {predSummary.verifiedCount}건 · 대기 {predSummary.pendingCount}건
            </span>
            {predSummary.hasEnoughSampleForPct && predSummary.accuracyPct !== null ? (
              <span className="badge badge-teal tabular">
                누적 적중률 {predSummary.accuracyPct}% ({predSummary.hitCount}/{predSummary.verifiedCount})
              </span>
            ) : (
              <span className="badge badge-amber tabular">
                표본 누적 중 ({predSummary.verifiedCount}/{MIN_ACCURACY_SAMPLE}건 — % 미표시)
              </span>
            )}
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>대상일</th>
                <th>예측 유형</th>
                <th>예측 내용 · 근거</th>
                <th>실제 입항 대조</th>
                <th>판정</th>
              </tr>
            </thead>
            <tbody>
              {predictionRecords.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', padding: '22px', color: 'var(--text-muted)' }}>
                    자동 동기화가 실행되면 당일 혼잡 피크 및 기상 해제 밀집 예측 사례가 이곳에 누적됩니다.
                  </td>
                </tr>
              ) : (
                predictionRecords.slice(0, 20).map((rec) => (
                  <tr key={rec.id}>
                    <td className="tabular">
                      <strong>{rec.targetDate}</strong>
                    </td>
                    <td>
                      <span className={`badge ${rec.type === 'post_storm_surge' ? 'badge-amber' : 'badge-blue'}`}>
                        {rec.type === 'post_storm_surge' ? '기상 해제 밀집' : '혼잡 피크'}
                      </span>
                    </td>
                    <td style={{ fontSize: '12.5px' }}>
                      <div>{rec.predictedSummary}</div>
                      <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>{rec.basis}</div>
                    </td>
                    <td className="tabular" style={{ fontSize: '12px' }}>
                      {rec.status === 'verified'
                        ? `실제 ${rec.actualCalls ?? '-'}척 · 피크 ${
                            rec.actualPeakHour !== null
                              ? `${String(rec.actualPeakHour).padStart(2, '0')}시`
                              : '-'
                          }`
                        : '대조 대기 중'}
                    </td>
                    <td>
                      {rec.status === 'pending' ? (
                        <span className="badge badge-neutral">대기</span>
                      ) : rec.hit ? (
                        <span className="badge badge-green">적중</span>
                      ) : (
                        <span className="badge badge-red">미적중</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 3. Section 5: Data Continuity, 1-Generation backup_prev & Merge Anomaly Guard */}
      <section className="panel" aria-label="데이터 백업 및 병합 보호">
        <div className="panel-header">
          <div>
            <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <DatabaseBackup size={16} /> 데이터 1세대 백업(backup_prev) · 병합 보호 · 관리자 복구
            </h2>
            <p className="panel-subtitle">
              모든 자동·수동 병합 직전에 직전 스냅샷을 backup_prev로 보관하고, 비정상 결과 감지 시 병합을 자동 중단합니다
            </p>
          </div>
          <button
            id="btn-admin-restore-backup"
            type="button"
            className="btn btn-sm"
            disabled={busyKey === 'restore' || !backupMeta?.exists}
            onClick={handleRestore}
          >
            <History size={13} /> {busyKey === 'restore' ? '복구 중...' : 'backup_prev로 관리자 복구'}
          </button>
        </div>

        <div className="panel-body stack-lg" style={{ gap: '12px' }}>
          <div className="spec-grid">
            <div className="spec-cell">
              <div className="spec-cell-label">1세대 백업 상태 (backup_prev)</div>
              <div className="spec-cell-value" style={{ fontSize: '13px' }}>
                {backupMeta?.exists
                  ? `보관 중 · ${backupMeta.voyageCount.toLocaleString()}항차 (${backupMeta.createdAt.slice(0, 16).replace('T', ' ')} UTC)`
                  : '초기 백업 대기 중 (첫 병합 시 자동 생성)'}
              </div>
              {backupMeta?.reason && (
                <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '3px' }}>
                  {backupMeta.reason}
                </div>
              )}
            </div>
            <div className="spec-cell">
              <div className="spec-cell-label">최근 병합 무결성 검사</div>
              <div
                className="spec-cell-value"
                style={{
                  fontSize: '13px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  color: mergeGuardStatus?.status === 'aborted' ? 'var(--alert-red)' : 'var(--success-green)',
                }}
              >
                {mergeGuardStatus?.status === 'aborted' ? (
                  <AlertOctagon size={15} />
                ) : (
                  <CheckCircle2 size={15} />
                )}
                <span>{mergeGuardStatus?.reason || '정상 (비정상 병합 차단 이력 없음)'}</span>
              </div>
            </div>
          </div>

          <div
            style={{
              padding: '12px 14px',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border-subtle)',
              fontSize: '12.5px',
            }}
          >
            <strong style={{ display: 'block', marginBottom: '6px' }}>
              비정상 병합 자동 중단 기준 (명시된 4대 검증 규칙)
            </strong>
            <ul style={{ margin: 0, paddingLeft: '18px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              {(
                mergeGuardStatus?.criteria || [
                  '필수 최상위 필드(voyages 배열, metadata, harborMonthly 배열, portMisUpdatedAt) 누락 시 병합 중단',
                  '기존 항차 50건 이상 보유 상태에서 병합 후 항차 건수가 20% 초과 급감하거나 0건이면 병합 중단',
                  '병합 후보 항차 중 선명(vsslNm) 또는 입항일시(aprtfEtryptDt) 누락 비율이 30% 초과 시 병합 중단',
                  '기존 누적 물동량 100,000 R/T 이상 상태에서 병합 후 물동량이 30% 초과 급감 시 병합 중단',
                ]
              ).map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}

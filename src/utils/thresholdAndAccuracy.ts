import type {
  AlertFeedbackRecord,
  AlertThresholdConfig,
  DutyExceptionCategory,
  PredictionAccuracyRecord,
} from './dutyBriefingEngine';

export const MIN_FEEDBACK_SAMPLE = 10;
export const MIN_ACCURACY_SAMPLE = 10;

export const DEFAULT_THRESHOLDS: AlertThresholdConfig = {
  berthOverlapMin: 15,
  simWindowMin: 90,
  simMinVessels: 3,
  simMinWithHazmat: 2,
  nightStartHour: 18,
  nightEndHour: 6,
  longStayHours: 120,
  largeCargoRt: 15000,
};

export interface CategoryThresholdReportRow {
  category: DutyExceptionCategory;
  usefulCount: number;
  falsePositiveCount: number;
  totalCount: number;
  falsePositiveRatePct: number | null;
  hasEnoughSample: boolean;
  recentExamples: AlertFeedbackRecord[];
  proposal: {
    thresholdKey: keyof AlertThresholdConfig;
    thresholdLabel: string;
    currentValue: number;
    proposedValue: number;
    unit: string;
    rationale: string;
  } | null;
}

const ALL_CATEGORIES: DutyExceptionCategory[] = [
  '선석 겹침',
  '동시 진입',
  '야간 위험화물선',
  '당일 이상치',
  '기상 해제 밀집',
  '여객선 겹침',
  '조류·조석 주의',
];

function computeProposalForCategory(
  category: DutyExceptionCategory,
  fpRatePct: number,
  thresholds: AlertThresholdConfig,
): CategoryThresholdReportRow['proposal'] {
  // Only propose conservative adjustment when false-positive rate >= 40% (never auto-applied!)
  if (fpRatePct < 40) return null;

  if (category === '선석 겹침') {
    const nextVal = Math.min(60, thresholds.berthOverlapMin + 15);
    if (nextVal === thresholds.berthOverlapMin) return null;
    return {
      thresholdKey: 'berthOverlapMin',
      thresholdLabel: '선석 겹침 최소 시간',
      currentValue: thresholds.berthOverlapMin,
      proposedValue: nextVal,
      unit: '분',
      rationale: `오경고 비율 ${fpRatePct.toFixed(1)}%로 높아 최소 겹침 시간을 ${thresholds.berthOverlapMin}분 → ${nextVal}분으로 완화 검토 제안`,
    };
  }
  if (category === '동시 진입') {
    const nextVal = Math.min(5, thresholds.simMinVessels + 1);
    if (nextVal === thresholds.simMinVessels) return null;
    return {
      thresholdKey: 'simMinVessels',
      thresholdLabel: '동시 진입 최소 척수(일반)',
      currentValue: thresholds.simMinVessels,
      proposedValue: nextVal,
      unit: '척',
      rationale: `오경고 비율 ${fpRatePct.toFixed(1)}%로 높아 90분 내 일반 동시 진입 기준을 ${thresholds.simMinVessels}척 → ${nextVal}척으로 상향 검토 제안`,
    };
  }
  if (category === '당일 이상치') {
    const nextVal = Math.min(240, thresholds.longStayHours + 24);
    if (nextVal === thresholds.longStayHours) return null;
    return {
      thresholdKey: 'longStayHours',
      thresholdLabel: '장기 체류 기준 시간',
      currentValue: thresholds.longStayHours,
      proposedValue: nextVal,
      unit: '시간',
      rationale: `오경고 비율 ${fpRatePct.toFixed(1)}%로 높아 장기 체류 임계값을 ${thresholds.longStayHours}시간 → ${nextVal}시간으로 완화 검토 제안`,
    };
  }
  return null;
}

export function buildThresholdAdjustmentReport(
  records: AlertFeedbackRecord[],
  thresholds: AlertThresholdConfig = DEFAULT_THRESHOLDS,
): CategoryThresholdReportRow[] {
  return ALL_CATEGORIES.map((category) => {
    const list = records
      .filter((r) => r.category === category)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const usefulCount = list.filter((r) => r.verdict === 'useful').length;
    const falsePositiveCount = list.filter((r) => r.verdict === 'false_positive').length;
    const totalCount = usefulCount + falsePositiveCount;
    const hasEnoughSample = totalCount >= MIN_FEEDBACK_SAMPLE;
    const falsePositiveRatePct =
      totalCount > 0 ? Math.round((falsePositiveCount / totalCount) * 1000) / 10 : null;

    return {
      category,
      usefulCount,
      falsePositiveCount,
      totalCount,
      falsePositiveRatePct,
      hasEnoughSample,
      recentExamples: list.slice(0, 3),
      proposal:
        hasEnoughSample && falsePositiveRatePct !== null
          ? computeProposalForCategory(category, falsePositiveRatePct, thresholds)
          : null,
    };
  });
}

export function summarizePredictionAccuracy(records: PredictionAccuracyRecord[]): {
  total: number;
  verifiedCount: number;
  pendingCount: number;
  hitCount: number;
  hasEnoughSampleForPct: boolean;
  accuracyPct: number | null;
} {
  const verified = records.filter((r) => r.status === 'verified');
  const pendingCount = records.length - verified.length;
  const hitCount = verified.filter((r) => r.hit === true).length;
  const hasEnoughSampleForPct = verified.length >= MIN_ACCURACY_SAMPLE;
  const accuracyPct =
    hasEnoughSampleForPct && verified.length > 0
      ? Math.round((hitCount / verified.length) * 1000) / 10
      : null;

  return {
    total: records.length,
    verifiedCount: verified.length,
    pendingCount,
    hitCount,
    hasEnoughSampleForPct,
    accuracyPct,
  };
}

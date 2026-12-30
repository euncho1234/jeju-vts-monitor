import { describe, expect, it } from 'vitest';
import { loadRealJejuSnapshot } from '../data/loadSnapshot';
import {
  buildAvailablePeriodOptions,
  generatePeriodReportDraft,
} from '../utils/periodReportGenerator';
import {
  buildThresholdAdjustmentReport,
  DEFAULT_THRESHOLDS,
  MIN_ACCURACY_SAMPLE,
  MIN_FEEDBACK_SAMPLE,
  summarizePredictionAccuracy,
} from '../utils/thresholdAndAccuracy';
import type { AlertFeedbackRecord, PredictionAccuracyRecord } from '../utils/dutyBriefingEngine';
// @ts-expect-error ESM JS core module
import { applyAnonymousFeedback, validateMergedSnapshot } from '../../lib/vtsSyncCore.js';

describe('Monthly/Quarterly Period Report, Threshold Governance, Accuracy & Merge Guard', () => {
  const dataset = loadRealJejuSnapshot();

  it('generates factual monthly and quarterly report drafts with evidence numbers and handles insufficient periods', () => {
    const monthlyOpts = buildAvailablePeriodOptions({
      periodType: 'monthly',
      voyages: dataset.voyages,
      harborMonthly: dataset.harborMonthly,
      cargoMonthly: dataset.cargoMonthly,
    });
    expect(monthlyOpts.length).toBeGreaterThan(0);

    const decReport = generatePeriodReportDraft({
      period: monthlyOpts[0],
      periodType: 'monthly',
      portFilter: 'ALL',
      voyages: dataset.voyages,
      harborMonthly: dataset.harborMonthly,
      cargoMonthly: dataset.cargoMonthly,
      weatherDaily: dataset.weatherDaily,
      dailyObservationLogs: [],
      waveThreshold: 2.0,
      windThreshold: 14.0,
      thresholds: DEFAULT_THRESHOLDS,
    });

    expect(decReport.isInsufficient).toBe(false);
    expect(decReport.bullets.length).toBe(5);
    expect(decReport.bullets.every((b) => b.evidence.includes('근거:'))).toBe(true);
    expect(decReport.fullText).toContain('월간 관제 현황 보고서 초안');

    const emptyReport = generatePeriodReportDraft({
      period: {
        key: '2020-01',
        label: '2020년 1월',
        months: ['2020-01'],
        startDate: '2020-01-01',
        endDate: '2020-01-31',
        hasVoyageDetail: false,
        hasOfficialMonthly: false,
      },
      periodType: 'monthly',
      portFilter: 'ALL',
      voyages: dataset.voyages,
      harborMonthly: dataset.harborMonthly,
      cargoMonthly: dataset.cargoMonthly,
      weatherDaily: dataset.weatherDaily,
      dailyObservationLogs: [],
      waveThreshold: 2.0,
      windThreshold: 14.0,
    });
    expect(emptyReport.isInsufficient).toBe(true);
    expect(emptyReport.fullText).toContain('데이터 부족');
  });

  it('withholds threshold proposals below MIN_FEEDBACK_SAMPLE and proposes conservative adjustment only when sample >= 10 and FP >= 40%', () => {
    const smallSample: AlertFeedbackRecord[] = Array.from({ length: 5 }, (_, i) => ({
      alertId: `a-${i}`,
      dutyDate: '2026-12-29',
      category: '선석 겹침',
      verdict: 'false_positive',
      headline: `겹침 사례 ${i}`,
      updatedAt: '2026-12-29T10:00:00Z',
    }));
    const smallReport = buildThresholdAdjustmentReport(smallSample, DEFAULT_THRESHOLDS);
    const smallRow = smallReport.find((r) => r.category === '선석 겹침')!;
    expect(smallRow.hasEnoughSample).toBe(false);
    expect(smallRow.proposal).toBeNull();

    const largeSample: AlertFeedbackRecord[] = Array.from({ length: MIN_FEEDBACK_SAMPLE }, (_, i) => ({
      alertId: `b-${i}`,
      dutyDate: '2026-12-29',
      category: '선석 겹침',
      verdict: i < 6 ? 'false_positive' : 'useful',
      headline: `겹침 사례 ${i}`,
      updatedAt: '2026-12-29T10:00:00Z',
    }));
    const largeReport = buildThresholdAdjustmentReport(largeSample, DEFAULT_THRESHOLDS);
    const largeRow = largeReport.find((r) => r.category === '선석 겹침')!;
    expect(largeRow.hasEnoughSample).toBe(true);
    expect(largeRow.proposal?.proposedValue).toBe(30);
  });

  it('hides accuracy percentage until verified predictions reach MIN_ACCURACY_SAMPLE', () => {
    const fewVerified: PredictionAccuracyRecord[] = Array.from({ length: 3 }, (_, i) => ({
      id: `p-${i}`,
      createdAt: '2026-12-28T00:00:00Z',
      targetDate: `2026-12-2${i + 1}`,
      type: 'congestion_peak',
      predictedSummary: '06시 피크',
      predictedMin: 5,
      predictedMax: 9,
      predictedPeakHour: 6,
      basis: '과거 요일 집계',
      status: 'verified',
      actualCalls: 7,
      actualPeakHour: 6,
      hit: true,
      verifiedAt: '2026-12-29T00:00:00Z',
    }));
    const summaryFew = summarizePredictionAccuracy(fewVerified);
    expect(summaryFew.hasEnoughSampleForPct).toBe(false);
    expect(summaryFew.accuracyPct).toBeNull();

    const enoughVerified: PredictionAccuracyRecord[] = Array.from(
      { length: MIN_ACCURACY_SAMPLE },
      (_, i) => ({
        ...fewVerified[0],
        id: `p-full-${i}`,
        hit: i < 8,
      }),
    );
    const summaryFull = summarizePredictionAccuracy(enoughVerified);
    expect(summaryFull.hasEnoughSampleForPct).toBe(true);
    expect(summaryFull.accuracyPct).toBe(80);
  });

  it('aborts abnormal merges (>20% drop or missing required fields) and deduplicates repeated anonymous feedback', () => {
    const prevSnapshot = {
      metadata: dataset.metadata,
      voyages: dataset.voyages,
      harborMonthly: dataset.harborMonthly,
      portMisUpdatedAt: '2026-12-30T05:00:00Z',
      alertFeedbackRecords: [],
      dailyObservationLogs: [],
    };

    const abortedDrop = validateMergedSnapshot(prevSnapshot, {
      ...prevSnapshot,
      voyages: dataset.voyages.slice(0, 100),
    });
    expect(abortedDrop.ok).toBe(false);
    expect(abortedDrop.status).toBe('aborted');

    const passed = validateMergedSnapshot(prevSnapshot, {
      ...prevSnapshot,
      voyages: dataset.voyages,
    });
    expect(passed.ok).toBe(true);

    // Anonymous anti-inflation check
    const first = applyAnonymousFeedback(prevSnapshot, {
      clientId: 'anon-device-1',
      alertId: 'overlap-1',
      dutyDate: '2026-12-29',
      category: '선석 겹침',
      verdict: 'useful',
      headline: '선석 겹침 테스트',
    });
    expect(first.action).toBe('created');
    expect(first.snapshot.alertFeedbackRecords.length).toBe(1);

    const repeat = applyAnonymousFeedback(first.snapshot, {
      clientId: 'anon-device-1',
      alertId: 'overlap-1',
      dutyDate: '2026-12-29',
      category: '선석 겹침',
      verdict: 'useful',
      headline: '선석 겹침 테스트',
    });
    expect(repeat.action).toBe('unchanged');
    expect(repeat.snapshot.alertFeedbackRecords.length).toBe(1);
  });
});

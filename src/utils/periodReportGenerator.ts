import type {
  CargoMonthlyStat,
  HarborMonthlyStat,
  MarineWeatherDaily,
  VesselVoyageRecord,
} from '../types/maritime';
import { classifyHazmatCategory } from '../data/jejuPorts';
import { buildCongestionMatrix, extractKstDayAndHour } from './congestionAnalyzer';
import {
  detectBerthOverlaps,
  detectSimultaneousEntries,
  type AlertThresholdConfig,
  type DailyObservationLog,
} from './dutyBriefingEngine';
import { buildWeatherCargoTimeline } from './weatherCorrelation';

export type ReportPeriodType = 'monthly' | 'quarterly';

export interface PeriodOption {
  key: string; // e.g. '2026-12' or '2026-Q4'
  label: string;
  months: string[]; // ['2026-12'] or ['2026-10','2026-11','2026-12']
  startDate: string;
  endDate: string;
  hasVoyageDetail: boolean;
  hasOfficialMonthly: boolean;
}

export interface PeriodReportBullet {
  section: string;
  sentence: string;
  evidence: string;
  periodRef: string;
  insufficient?: boolean;
}

export interface GeneratedPeriodReport {
  periodKey: string;
  periodType: ReportPeriodType;
  periodLabel: string;
  isInsufficient: boolean;
  insufficientReason?: string;
  bullets: PeriodReportBullet[];
  fullText: string;
  generatedAt: string;
}

export interface SavedPeriodReportDraft {
  periodKey: string;
  periodType: ReportPeriodType;
  autoText: string;
  editedText: string;
  updatedAt: string;
}

function monthToLastDay(ym: string): string {
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${ym}-${String(last).padStart(2, '0')}`;
}

function shiftMonth(ym: string, deltaMonths: number): string {
  const [yStr, mStr] = ym.split('-');
  const d = new Date(Date.UTC(Number(yStr), Number(mStr) - 1 + deltaMonths, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatDeltaPct(current: number, prev: number): string {
  if (prev <= 0) return '비교 기준 미확인';
  const pct = ((current - prev) / prev) * 100;
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(1)}%`;
}

export function buildAvailablePeriodOptions(params: {
  periodType: ReportPeriodType;
  voyages: VesselVoyageRecord[];
  harborMonthly: HarborMonthlyStat[];
  cargoMonthly: CargoMonthlyStat[];
}): PeriodOption[] {
  const { periodType, voyages, harborMonthly, cargoMonthly } = params;
  const monthSet = new Set<string>();
  const detailMonthSet = new Set<string>();
  const officialMonthSet = new Set<string>();

  for (const v of voyages) {
    const ym = (v.aprtfEtryptDt || '').slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(ym)) {
      monthSet.add(ym);
      detailMonthSet.add(ym);
    }
  }
  for (const h of harborMonthly) {
    if (/^\d{4}-\d{2}$/.test(h.useYm)) {
      monthSet.add(h.useYm);
      officialMonthSet.add(h.useYm);
    }
  }
  for (const c of cargoMonthly) {
    if (/^\d{4}-\d{2}$/.test(c.useYm)) {
      monthSet.add(c.useYm);
      officialMonthSet.add(c.useYm);
    }
  }

  const monthsSorted = Array.from(monthSet).sort((a, b) => b.localeCompare(a));

  if (periodType === 'monthly') {
    return monthsSorted.map((ym) => ({
      key: ym,
      label: `${ym.slice(0, 4)}년 ${Number(ym.slice(5, 7))}월`,
      months: [ym],
      startDate: `${ym}-01`,
      endDate: monthToLastDay(ym),
      hasVoyageDetail: detailMonthSet.has(ym),
      hasOfficialMonthly: officialMonthSet.has(ym),
    }));
  }

  const quarterMap = new Map<string, Set<string>>();
  for (const ym of monthsSorted) {
    const y = ym.slice(0, 4);
    const m = Number(ym.slice(5, 7));
    const q = Math.ceil(m / 3);
    const qKey = `${y}-Q${q}`;
    if (!quarterMap.has(qKey)) quarterMap.set(qKey, new Set());
    quarterMap.get(qKey)!.add(ym);
  }

  return Array.from(quarterMap.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([qKey, mSet]) => {
      const [y, qStr] = qKey.split('-Q');
      const qNum = Number(qStr);
      const startM = (qNum - 1) * 3 + 1;
      const allThree = [0, 1, 2].map((o) => `${y}-${String(startM + o).padStart(2, '0')}`);
      const hasDetail = allThree.some((m) => detailMonthSet.has(m));
      const hasOfficial = allThree.some((m) => officialMonthSet.has(m));
      return {
        key: qKey,
        label: `${y}년 ${qNum}분기 (${startM}~${startM + 2}월 · 보유 ${mSet.size}/3개월)`,
        months: allThree,
        startDate: `${allThree[0]}-01`,
        endDate: monthToLastDay(allThree[2]),
        hasVoyageDetail: hasDetail,
        hasOfficialMonthly: hasOfficial,
      };
    });
}

export function generatePeriodReportDraft(params: {
  period: PeriodOption | null;
  periodType: ReportPeriodType;
  portFilter: string;
  voyages: VesselVoyageRecord[];
  harborMonthly: HarborMonthlyStat[];
  cargoMonthly: CargoMonthlyStat[];
  weatherDaily: MarineWeatherDaily[];
  dailyObservationLogs: DailyObservationLog[];
  waveThreshold: number;
  windThreshold: number;
  thresholds?: AlertThresholdConfig;
}): GeneratedPeriodReport {
  const {
    period,
    periodType,
    portFilter,
    voyages,
    harborMonthly,
    cargoMonthly,
    weatherDaily,
    dailyObservationLogs,
    waveThreshold,
    windThreshold,
    thresholds,
  } = params;

  const generatedAt = new Date().toISOString();
  if (!period) {
    return {
      periodKey: 'none',
      periodType,
      periodLabel: '기간 미선택',
      isInsufficient: true,
      insufficientReason: '데이터 부족 — 선택 가능한 공식 집계 기간이 없습니다.',
      bullets: [],
      fullText: '데이터 부족: 선택 가능한 월간/분기 공식 데이터가 없습니다.',
      generatedAt,
    };
  }

  const monthSet = new Set(period.months);
  const scopedVoyages = voyages.filter((v) => {
    const ym = (v.aprtfEtryptDt || '').slice(0, 7);
    if (!monthSet.has(ym)) return false;
    return portFilter === 'ALL' ? true : v.prtAgNm === portFilter;
  });

  const scopedHarbor = harborMonthly.filter(
    (h) => monthSet.has(h.useYm) && (portFilter === 'ALL' ? true : h.prtAgNm.includes(portFilter)),
  );
  const scopedCargo = cargoMonthly.filter(
    (c) => monthSet.has(c.useYm) && (portFilter === 'ALL' ? true : c.prtAgNm.includes(portFilter)),
  );

  if (scopedVoyages.length === 0 && scopedHarbor.length === 0 && scopedCargo.length === 0) {
    return {
      periodKey: period.key,
      periodType,
      periodLabel: period.label,
      isInsufficient: true,
      insufficientReason: `데이터 부족 — ${period.label}에 해당하는 공식 입출항·물동량 데이터가 없습니다.`,
      bullets: [],
      fullText: `[${period.label} 관제 현황 보고서 초안]\n※ 데이터 부족: 해당 기간의 공식 Port-MIS 및 월별 실적 데이터가 없어 보고 문장을 생성하지 않았습니다.`,
      generatedAt,
    };
  }

  const portLabel = portFilter === 'ALL' ? '제주광역VTS 관할 전체(제주항·서귀포항)' : `${portFilter}항`;
  const periodRef = `${period.startDate} ~ ${period.endDate}`;

  // Previous period & YoY comparison months
  const shiftDelta = periodType === 'monthly' ? -1 : -3;
  const prevMonths = new Set(period.months.map((m) => shiftMonth(m, shiftDelta)));
  const yoyMonths = new Set(period.months.map((m) => shiftMonth(m, -12)));

  const sumCalls = (mSet: Set<string>) => {
    const hRows = harborMonthly.filter(
      (h) => mSet.has(h.useYm) && (portFilter === 'ALL' ? true : h.prtAgNm.includes(portFilter)),
    );
    if (hRows.length > 0) {
      return {
        source: '월별공식실적',
        calls: hRows.reduce((s, r) => s + r.arrivalCount, 0),
        gt: hRows.reduce((s, r) => s + r.arrivalGt, 0),
      };
    }
    const vRows = voyages.filter(
      (v) =>
        mSet.has((v.aprtfEtryptDt || '').slice(0, 7)) &&
        (portFilter === 'ALL' ? true : v.prtAgNm === portFilter),
    );
    return {
      source: 'Port-MIS 관제항차',
      calls: vRows.length,
      gt: Math.round(vRows.reduce((s, v) => s + v.vsslGrtg, 0)),
    };
  };

  const sumCargoRt = (mSet: Set<string>) => {
    const cRows = cargoMonthly.filter(
      (c) => mSet.has(c.useYm) && (portFilter === 'ALL' ? true : c.prtAgNm.includes(portFilter)),
    );
    if (cRows.length > 0) {
      return {
        source: '월별품목실적',
        rt: Math.round(cRows.reduce((s, r) => s + r.total, 0)),
      };
    }
    const vRows = voyages.filter(
      (v) =>
        mSet.has((v.aprtfEtryptDt || '').slice(0, 7)) &&
        (portFilter === 'ALL' ? true : v.prtAgNm === portFilter),
    );
    return {
      source: '내항화물반출입',
      rt: Math.round(vRows.reduce((s, v) => s + v.cargoVolume, 0)),
    };
  };

  const curCalls = sumCalls(monthSet);
  const prevCalls = sumCalls(prevMonths);
  const yoyCalls = sumCalls(yoyMonths);

  const curCargo = sumCargoRt(monthSet);
  const prevCargo = sumCargoRt(prevMonths);
  const yoyCargo = sumCargoRt(yoyMonths);

  const bullets: PeriodReportBullet[] = [];

  // 1) 전체 입출항 항차와 물동량(R/T), 전월/전분기·전년 동기 대비 증감
  const prevLabel = periodType === 'monthly' ? '전월' : '전분기';
  const callsPrevText =
    prevCalls.calls > 0
      ? `${prevLabel}(${prevCalls.calls.toLocaleString()}항차) 대비 ${formatDeltaPct(curCalls.calls, prevCalls.calls)}`
      : `${prevLabel} 비교 데이터 미확인`;
  const callsYoyText =
    yoyCalls.calls > 0
      ? `전년 동기(${yoyCalls.calls.toLocaleString()}항차) 대비 ${formatDeltaPct(curCalls.calls, yoyCalls.calls)}`
      : '전년 동기 데이터 미확인';
  const cargoPrevText =
    prevCargo.rt > 0
      ? `${prevLabel}(${prevCargo.rt.toLocaleString()} R/T) 대비 ${formatDeltaPct(curCargo.rt, prevCargo.rt)}`
      : `${prevLabel} 물동량 비교 데이터 미확인`;
  const cargoYoyText =
    yoyCargo.rt > 0
      ? `전년 동기(${yoyCargo.rt.toLocaleString()} R/T) 대비 ${formatDeltaPct(curCargo.rt, yoyCargo.rt)}`
      : '전년 동기 물동량 미확인';

  bullets.push({
    section: '1. 전체 입출항 항차 · 물동량 증감',
    sentence: `${period.label} ${portLabel} 입출항은 총 ${curCalls.calls.toLocaleString()}항차(${callsPrevText}, ${callsYoyText})이며, 확인 물동량은 ${curCargo.rt.toLocaleString()} R/T(${cargoPrevText}, ${cargoYoyText})입니다.`,
    evidence: `근거: ${curCalls.source} ${curCalls.calls.toLocaleString()}항차(${curCalls.gt.toLocaleString()} GT) · ${curCargo.source} ${curCargo.rt.toLocaleString()} R/T`,
    periodRef,
  });

  // 2) 항만별(제주·서귀포) 물동량과 주요 품목 변화
  const portRtMap = new Map<string, number>();
  const itemRtMap = new Map<string, number>();
  const prevItemRtMap = new Map<string, number>();

  if (scopedCargo.length > 0) {
    for (const c of scopedCargo) {
      const pName = c.prtAgNm.includes('서귀포') ? '서귀포' : '제주';
      portRtMap.set(pName, (portRtMap.get(pName) || 0) + c.total);
      if (c.frghtPrdlstNm) {
        itemRtMap.set(c.frghtPrdlstNm, (itemRtMap.get(c.frghtPrdlstNm) || 0) + c.total);
      }
    }
    for (const c of cargoMonthly) {
      if (!prevMonths.has(c.useYm)) continue;
      if (portFilter !== 'ALL' && !c.prtAgNm.includes(portFilter)) continue;
      if (c.frghtPrdlstNm) {
        prevItemRtMap.set(c.frghtPrdlstNm, (prevItemRtMap.get(c.frghtPrdlstNm) || 0) + c.total);
      }
    }
  } else {
    for (const v of scopedVoyages) {
      portRtMap.set(v.prtAgNm, (portRtMap.get(v.prtAgNm) || 0) + v.cargoVolume);
      if (v.primaryCargoItem) {
        itemRtMap.set(
          v.primaryCargoItem,
          (itemRtMap.get(v.primaryCargoItem) || 0) + v.cargoVolume,
        );
      }
    }
    for (const v of voyages) {
      if (!prevMonths.has((v.aprtfEtryptDt || '').slice(0, 7))) continue;
      if (portFilter !== 'ALL' && v.prtAgNm !== portFilter) continue;
      if (v.primaryCargoItem) {
        prevItemRtMap.set(
          v.primaryCargoItem,
          (prevItemRtMap.get(v.primaryCargoItem) || 0) + v.cargoVolume,
        );
      }
    }
  }

  const jejuRt = Math.round(portRtMap.get('제주') || 0);
  const sgpRt = Math.round(portRtMap.get('서귀포') || 0);
  const topItems = Array.from(itemRtMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);

  if (jejuRt === 0 && sgpRt === 0 && topItems.length === 0) {
    bullets.push({
      section: '2. 항만별 물동량 · 주요 품목 변화',
      sentence: '데이터 부족: 해당 기간 항만별·품목별 물동량 세부 신고 데이터가 없습니다.',
      evidence: '근거: 물동량 품목 집계 0건',
      periodRef,
      insufficient: true,
    });
  } else {
    const itemSummaries = topItems.map(([name, rt]) => {
      const prevRt = prevItemRtMap.get(name) || 0;
      const delta = prevRt > 0 ? `, ${prevLabel} 대비 ${formatDeltaPct(rt, prevRt)}` : '';
      return `${name} ${Math.round(rt).toLocaleString()} R/T${delta}`;
    });
    bullets.push({
      section: '2. 항만별 물동량 · 주요 품목 변화',
      sentence: `항만별 물동량은 제주항 ${jejuRt.toLocaleString()} R/T, 서귀포항 ${sgpRt.toLocaleString()} R/T이며, 상위 품목은 ${itemSummaries.join(' / ') || '미확인'} 순입니다.`,
      evidence: `근거: 제주 ${jejuRt.toLocaleString()} R/T · 서귀포 ${sgpRt.toLocaleString()} R/T · 상위 ${topItems.length}개 품목 합계`,
      periodRef,
    });
  }

  // 3) 위험화물운반선 항차·선종별 현황, 야간 입항 비율
  if (scopedVoyages.length === 0) {
    bullets.push({
      section: '3. 위험화물운반선 현황 · 야간 입항 비율',
      sentence: '데이터 부족: 해당 기간 Port-MIS 상세 선박 항차 데이터가 없어 위험화물선 선종·야간 비율을 산출할 수 없습니다.',
      evidence: '근거: 상세 항차 0건',
      periodRef,
      insufficient: true,
    });
  } else {
    const hazmatList = scopedVoyages
      .map((v) => ({ v, cat: classifyHazmatCategory(v.vsslKndNm) }))
      .filter((x) => Boolean(x.cat));
    const oil = hazmatList.filter((x) => x.cat === '유조선·석유제품선').length;
    const gas = hazmatList.filter((x) => x.cat === 'LPG·가스 운반선').length;
    const chem = hazmatList.filter((x) => x.cat === '케미칼 운반선').length;
    const nightStart = thresholds?.nightStartHour ?? 18;
    const nightEnd = thresholds?.nightEndHour ?? 6;
    const nightHz = hazmatList.filter((x) => {
      const dt = extractKstDayAndHour(x.v.aprtfEtryptDt);
      return dt ? dt.hour >= nightStart || dt.hour < nightEnd : false;
    }).length;
    const nightPct = hazmatList.length > 0 ? ((nightHz / hazmatList.length) * 100).toFixed(1) : '0.0';
    const uniqueHz = new Set(hazmatList.map((x) => x.v.clsgn).filter(Boolean)).size;

    bullets.push({
      section: '3. 위험화물운반선 현황 · 야간 입항 비율',
      sentence: `위험화물운반선은 총 ${hazmatList.length}항차(고유 ${uniqueHz}척)이며 선종별 유조선·석유제품선 ${oil}항차, LPG·가스선 ${gas}항차, 케미칼선 ${chem}항차이고, 야간(${nightStart}~0${nightEnd}시) 입항은 ${nightHz}항차(${nightPct}%)입니다.`,
      evidence: `근거: 상세 항차 ${scopedVoyages.length}건 중 위험화물 ${hazmatList.length}건 · 야간 ${nightHz}/${hazmatList.length}건`,
      periodRef,
    });
  }

  // 4) 혼잡 시간대와 동시 진입·선석 겹침 발생 현황
  if (scopedVoyages.length < 5) {
    bullets.push({
      section: '4. 혼잡 시간대 · 동시 진입 · 선석 겹침',
      sentence: '데이터 부족: 해당 기간 상세 항차가 5건 미만이어서 혼잡 시간대 및 동시 진입·선석 겹침 통계를 산출하지 않았습니다.',
      evidence: `근거: 상세 항차 ${scopedVoyages.length}건`,
      periodRef,
      insufficient: true,
    });
  } else {
    const cong = buildCongestionMatrix(scopedVoyages, 'arrival');
    const topSlot = cong.volumePeakSlots[0] || cong.peakSlots[0];
    const uniqueDays = Array.from(
      new Set(
        scopedVoyages
          .map((v) => (v.aprtfEtryptDt || '').slice(0, 10))
          .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)),
      ),
    );
    let overlapCount = 0;
    let simCount = 0;
    for (const d of uniqueDays) {
      overlapCount += detectBerthOverlaps(scopedVoyages, d, thresholds).length;
      simCount += detectSimultaneousEntries(scopedVoyages, d, thresholds?.simWindowMin ?? 90, thresholds).length;
    }

    bullets.push({
      section: '4. 혼잡 시간대 · 동시 진입 · 선석 겹침',
      sentence: `최다 혼잡 시간대는 ${
        topSlot
          ? `${topSlot.dayLabel}요일 ${String(topSlot.hour).padStart(2, '0')}시(${topSlot.count}척 · ${Math.round(topSlot.volume).toLocaleString()} R/T)`
          : '미확인'
      }이며, 분석 기간(${uniqueDays.length}일) 내 동시 진입 ${simCount}건, 선석 겹침 ${overlapCount}건이 감지되었습니다.`,
      evidence: `근거: ${uniqueDays.length}일 ${scopedVoyages.length}항차 분석 (임계값: 겹침 ${thresholds?.berthOverlapMin ?? 15}분+ / 동시진입 ${thresholds?.simWindowMin ?? 90}분 내 ${thresholds?.simMinVessels ?? 3}척+)`,
      periodRef,
    });
  }

  // 5) 기상특보·여객선 결항이 물동량에 준 영향 (확인 범위만, 추측 금지)
  const scopedWx = weatherDaily.filter((w) => monthSet.has(w.date.slice(0, 7)));
  const scopedObs = dailyObservationLogs.filter((o) => monthSet.has(o.date.slice(0, 7)));
  const ferryDisruptedTotal = scopedObs.reduce((s, o) => s + (o.ferryDisruptedCount || 0), 0);

  if (scopedVoyages.length === 0 || scopedWx.length === 0) {
    bullets.push({
      section: '5. 기상 악화 · 여객선 결항 영향 (확인 범위)',
      sentence: '데이터 부족: 해당 기간의 일별 해양기상 또는 상세 항차 데이터가 없어 기상·여객선 영향을 산출할 수 없습니다.',
      evidence: `근거: 기상 ${scopedWx.length}일 · 항차 ${scopedVoyages.length}건 · 관찰 로그 ${scopedObs.length}일`,
      periodRef,
      insufficient: true,
    });
  } else {
    const wxZone = portFilter === '제주' ? '900' : portFilter === '서귀포' ? '901' : 'ALL';
    const wxTimeline = buildWeatherCargoTimeline(
      scopedVoyages,
      scopedWx,
      wxZone,
      waveThreshold,
      windThreshold,
    );
    const badDays = wxTimeline.badWeatherDates.size;
    const obsNote =
      scopedObs.length > 0
        ? `관찰 로그 보유 ${scopedObs.length}일간 여객선 결항·통제 누적 ${ferryDisruptedTotal}편 확인`
        : '해당 기간 여객선 결항·기상특보 일별 관찰 로그 미보유(미확인)';

    bullets.push({
      section: '5. 기상 악화 · 여객선 결항 영향 (확인 범위)',
      sentence: `파고 ${waveThreshold}m↑ 또는 풍속 ${windThreshold}m/s↑ 기상 악화일은 ${badDays}일이며, 평상시 일평균 ${wxTimeline.normalAvgCalls}항차 대비 기상 악화일 일평균 ${wxTimeline.badWeatherAvgCalls}항차(악화 해제 후 밀집 사례 ${wxTimeline.rushEvents.length}회)로 확인되었습니다. (${obsNote})`,
      evidence: `근거: 해양기상 ${scopedWx.length}일(악화 ${badDays}일) · 평시 ${wxTimeline.normalAvgCalls}항차 vs 악화 ${wxTimeline.badWeatherAvgCalls}항차 · 관찰로그 ${scopedObs.length}일`,
      periodRef,
    });
  }

  const lines = [
    `[제주광역VTS ${periodType === 'monthly' ? '월간' : '분기'} 관제 현황 보고서 초안 — ${period.label}]`,
    `□ 대상 항만 / 기준 기간: ${portLabel} (${periodRef})`,
    ...bullets.map((b) => `□ ${b.section}\n  - ${b.sentence}\n  - (${b.evidence} / 기준: ${b.periodRef})`),
    `※ 본 초안은 해양수산부 Port-MIS 공식 데이터·월별 실적·Open-Meteo 제주 해역 기상 및 누적 관찰 로그의 확인된 수치만으로 자동 작성되었습니다.`,
  ];

  return {
    periodKey: period.key,
    periodType,
    periodLabel: period.label,
    isInsufficient: false,
    bullets,
    fullText: lines.join('\n'),
    generatedAt,
  };
}

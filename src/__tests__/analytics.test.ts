import { describe, expect, it } from 'vitest';
import { loadRealJejuSnapshot } from '../data/loadSnapshot';
import { buildVesselProfiles, filterVoyages } from '../utils/vesselProfiler';
import { buildCongestionMatrix, extractKstDayAndHour } from '../utils/congestionAnalyzer';
import {
  buildWeatherCargoTimeline,
  detectAnomalies,
  generateFactualBriefing,
} from '../utils/weatherCorrelation';
import { decodeCsvBytes, inferColumnMapping, mapRowsToVoyages } from '../utils/fileParser';
import {
  calcStayHours,
  parseCoastalCargoXml,
  parseCntlVsslXml,
  parseHarborMonthlyXml,
} from '../services/portMisApi';
import {
  buildDutyBriefing,
  buildTideCurrentAdvisories,
  detectBerthOverlaps,
  detectSimultaneousEntries,
  formatFreshnessInfo,
} from '../utils/dutyBriefingEngine';

describe('Jeju Regional VTS Real Snapshot & Analytics Engines', () => {
  const snapshot = loadRealJejuSnapshot();

  it('loads 100% factual real Port-MIS & Open-Meteo snapshot data', () => {
    expect(snapshot.voyages.length).toBeGreaterThan(500);
    expect(snapshot.harborMonthly.length).toBeGreaterThanOrEqual(20);
    expect(snapshot.weatherDaily.length).toBeGreaterThanOrEqual(150);

    const ports = new Set(snapshot.voyages.map((v) => v.prtAgNm));
    expect(ports.has('제주')).toBe(true);
    expect(ports.has('서귀포')).toBe(true);

    const totalCargo = snapshot.voyages.reduce((s, v) => s + v.cargoVolume, 0);
    expect(totalCargo).toBeGreaterThan(1_000_000);
  });

  it('builds accurate vessel profiles and filters cargo vessels properly', () => {
    const cargoOnly = filterVoyages(snapshot.voyages, {
      port: 'ALL',
      vesselScope: 'cargo',
      vesselType: 'ALL',
      startDate: '2026-10-01',
      endDate: '2026-12-29',
      search: '',
      waveThreshold: 2.0,
      windThreshold: 14.0,
    });
    expect(cargoOnly.length).toBeGreaterThan(400);
    expect(cargoOnly.every((v) => v.isCargoVessel)).toBe(true);

    const profiles = buildVesselProfiles(cargoOnly);
    expect(profiles.length).toBeGreaterThan(20);
    expect(profiles[0].callCount).toBeGreaterThanOrEqual(profiles[1].callCount);
    expect(profiles[0].primaryBerth).not.toBe('');
  });

  it('extracts KST day/hour accurately and builds 7x24 congestion heatmap', () => {
    // 2026-12-01 is Tuesday (dayIndex 1)
    const parsed = extractKstDayAndHour('2026-12-01T06:45:00+09:00');
    expect(parsed).toEqual({ dayIndex: 1, hour: 6 });

    const matrix = buildCongestionMatrix(snapshot.voyages, 'arrival');
    expect(matrix.matrix.length).toBe(7);
    expect(matrix.matrix[0].length).toBe(24);
    expect(matrix.totalEvents).toBeGreaterThan(500);
    expect(matrix.peakSlots.length).toBeGreaterThan(0);
    expect(matrix.berthRanking.length).toBeGreaterThan(0);
  });

  it('correlates marine weather with daily arrivals and detects post-storm rush events', () => {
    const result = buildWeatherCargoTimeline(
      snapshot.voyages,
      snapshot.weatherDaily,
      '900',
      2.0,
      14.0,
    );
    expect(result.timeline.length).toBeGreaterThanOrEqual(80);
    expect(result.badWeatherDates.size).toBeGreaterThan(5);
    expect(result.rushEvents.length).toBeGreaterThan(0);
    expect(result.normalAvgCalls).toBeGreaterThan(0);

    const anomalies = detectAnomalies(snapshot.voyages);
    expect(Array.isArray(anomalies)).toBe(true);

    const briefing = generateFactualBriefing({
      portLabel: '제주항',
      startDate: '2026-10-01',
      endDate: '2026-12-29',
      voyages: snapshot.voyages,
      profiles: buildVesselProfiles(snapshot.voyages),
      peakSlots: buildCongestionMatrix(snapshot.voyages, 'arrival').peakSlots,
      rushEvents: result.rushEvents,
      normalAvgCalls: result.normalAvgCalls,
      badWeatherAvgCalls: result.badWeatherAvgCalls,
      waveThreshold: 2.0,
      windThreshold: 14.0,
      anomaliesCount: anomalies.length,
    });
    expect(briefing).toContain('[제주광역VTS 화물선·위험화물선 관제 현황 요약]');
    expect(briefing).toContain('R/T');

    const congestion = buildCongestionMatrix(snapshot.voyages, 'arrival');
    expect(congestion.volumePeakSlots.length).toBeGreaterThan(0);
    expect(congestion.volumePeakSlots[0].volume).toBeGreaterThan(50000);
  });

  it('parses Port-MIS XML payloads cleanly', () => {
    const cntlXml = `<?xml version="1.0" encoding="UTF-8"?><response><header><resultCode>00</resultCode><resultMsg>NORMAL_SERVICE</resultMsg></header><body><items><item><prtAgCd>900</prtAgCd><prtAgNm>제주</prtAgNm><etryptYear>2026</etryptYear><etryptCo>012</etryptCo><clsgn>D7RO</clsgn><vsslKndCd>21</vsslKndCd><vsslKndNm>산물선(벌크선)</vsslKndNm><vsslNm>성우제주</vsslNm><vsslGrtg>4500</vsslGrtg><vsslNltyNm>대한민국</vsslNltyNm><aprtfEtryptDt>2026-12-01T06:00:00+09:00</aprtfEtryptDt><tkoffDt>2026-12-01T18:00:00+09:00</tkoffDt><harborEntrpsNm>성우해운</harborEntrpsNm><details><detail><cntrlNm>입항</cntrlNm><cntrlOpertDt>2026-12-01T06:00:00+09:00</cntrlOpertDt><fcltyCd>MB4</fcltyCd><fcltyNm>제4부두 45선석</fcltyNm></detail></details></item></items><totalCount>1</totalCount></body></response>`;
    const parsedCntl = parseCntlVsslXml(cntlXml);
    expect(parsedCntl.totalCount).toBe(1);
    expect(parsedCntl.items[0].vsslNm).toBe('성우제주');
    expect(parsedCntl.items[0].berth).toBe('제4부두 45선석');
    expect(parsedCntl.items[0].stayHours).toBe(12);

    const cargoXml = `<?xml version="1.0" encoding="UTF-8"?><response><header><resultCode>00</resultCode></header><body><items><item><tkinTkoutNm>반입</tkinTkoutNm><frghtClNm>시멘트</frghtClNm><frghtPrdlstKorNm>포틀랜드시멘트</frghtPrdlstKorNm><lduldPrtNm>동해</lduldPrtNm><laidupFcltyNm>제4부두 45선석</laidupFcltyNm><cychgTon>3200</cychgTon><wtTon>3200</wtTon><packngKndNm>벌크</packngKndNm></item></items></body></response>`;
    const parsedCargo = parseCoastalCargoXml(cargoXml);
    expect(parsedCargo[0].cychgTon).toBe(3200);
    expect(parsedCargo[0].lduldPrtNm).toBe('동해');

    const harborXml = `<?xml version="1.0" encoding="UTF-8"?><response><header><resultCode>00</resultCode></header><body><items><item><useYm>202611</useYm><prtAgNm>제주</prtAgNm><details><detail><nm>연안선</nm><etrVsslCo>400</etrVsslCo><etrGrtg>4200000</etrGrtg><satVsslCo>401</satVsslCo><satGrtg>4210000</satGrtg></detail></details></item></items></body></response>`;
    const parsedHarbor = parseHarborMonthlyXml(harborXml);
    expect(parsedHarbor.length).toBe(1);
    expect(parsedHarbor[0].arrivalCount).toBe(400);

    expect(calcStayHours('2026-12-01T06:00:00+09:00', '2026-12-01T12:30:00+09:00')).toBe(6.5);
  });

  it('infers Korean Port-MIS columns and decodes UTF-8 CSV cleanly', () => {
    const headers = ['항만명', '호출부호', '선명', '선종', '총톤수', '입항일시', '출항일시', '선석', '물동량', 'TEU', '화물품목'];
    const mapping = inferColumnMapping(headers);
    expect(mapping.prtAgNm).toBe('항만명');
    expect(mapping.clsgn).toBe('호출부호');
    expect(mapping.cargoVolume).toBe('물동량');
    expect(mapping.teu).toBe('TEU');

    const mapped = mapRowsToVoyages(
      [
        {
          항만명: '제주항',
          호출부호: 'D7RO',
          선명: '성우제주',
          선종: '산물선(벌크선)',
          총톤수: '4,500',
          입항일시: '2026-12-05 08:30',
          출항일시: '2026-12-05 20:30',
          선석: '제4부두 45선석',
          물동량: '3,250',
          TEU: '12',
          화물품목: '광,슬랙,회',
        },
      ],
      mapping,
    );
    expect(mapped.length).toBe(1);
    expect(mapped[0].prtAgNm).toBe('제주');
    expect(mapped[0].cargoVolume).toBe(3250);
    expect(mapped[0].teu).toBe(12);
    expect(mapped[0].stayHours).toBe(12);

    const utf8Bytes = new TextEncoder().encode('항만명,선명\n제주,대양');
    const decoded = decodeCsvBytes(utf8Bytes.buffer);
    expect(decoded.encoding).toBe('UTF-8');
    expect(decoded.text).toContain('제주,대양');
  });
});

describe('Phase 1 Duty Briefing Engine (Real Port-MIS Data)', () => {
  const snapshot = loadRealJejuSnapshot();
  const allProfiles = buildVesselProfiles(snapshot.voyages);

  it('detects real berth occupancy overlap on 2026-12-28 (oil tankers at Jeju Berth 41)', () => {
    const overlaps = detectBerthOverlaps(snapshot.voyages, '2026-12-28');
    expect(overlaps.length).toBeGreaterThanOrEqual(1);
    const berth41 = overlaps.find((o) => o.berth.includes('41'));
    expect(berth41).toBeDefined();
    expect(berth41?.hasHazmat).toBe(true);
    expect(berth41?.overlapMinutes).toBeGreaterThanOrEqual(60);
  });

  it('detects real simultaneous entries and hazmat watch vessels on 2026-12-29', () => {
    const sims = detectSimultaneousEntries(snapshot.voyages, '2026-12-29', 90);
    expect(sims.length).toBeGreaterThanOrEqual(1);
    expect(sims[0].vesselCount).toBeGreaterThanOrEqual(3);

    const briefing = buildDutyBriefing({
      allVoyages: snapshot.voyages,
      scopedVoyages: snapshot.voyages,
      profiles: allProfiles,
      weatherDaily: snapshot.weatherDaily,
      liveSeaConditions: [],
      portFilter: 'ALL',
      requestedDate: '2026-12-29',
      shift: 'all',
      waveThreshold: 2.0,
      windThreshold: 14.0,
      now: new Date('2026-12-30T07:00:00Z'),
    });

    expect(briefing.dutyDate).toBe('2026-12-29');
    expect(briefing.isLatestFallback).toBe(true);
    expect(briefing.hazmatToday.length).toBeGreaterThanOrEqual(3);
    expect(briefing.judgments.length).toBeGreaterThanOrEqual(3);
    expect(briefing.judgments.length).toBeLessThanOrEqual(5);
    expect(briefing.surgeEstimate.isEstimate).toBe(true);
    expect(briefing.surgeEstimate.historicalBasis).toContain('실제 Port-MIS');
  });

  it('computes freshness, integrates KMA warnings, ferry disruptions/overlaps, and KHOA tide/current advisories', () => {
    const fresh = formatFreshnessInfo(
      '2026-12-30T06:45:00Z',
      new Date('2026-12-30T07:00:00Z'),
      60,
    );
    expect(fresh.elapsedMinutes).toBe(15);
    expect(fresh.isStale).toBe(false);

    const stale = formatFreshnessInfo(
      '2026-12-29T10:00:00Z',
      new Date('2026-12-30T07:00:00Z'),
      60,
    );
    expect(stale.isStale).toBe(true);
    expect(stale.isCriticalStale).toBe(true);

    const briefing = buildDutyBriefing({
      allVoyages: snapshot.voyages,
      scopedVoyages: snapshot.voyages,
      profiles: allProfiles,
      weatherDaily: snapshot.weatherDaily,
      liveSeaConditions: [],
      kmaWarningStatus: {
        configured: true,
        linked: true,
        updatedAt: '2026-12-29T06:00:00Z',
        state: '발효',
        activeWarnings: ['o 풍랑주의보 : 제주도앞바다'],
        preliminaryWarnings: [],
        latestReleaseTitle: '',
        effectiveTimeText: '2026-12-29 06:00',
        expectedReleaseText: '12월 29일 밤 해제 예고',
        rawSummary: 'o 풍랑주의보 : 제주도앞바다',
      },
      ferryStatus: {
        configured: true,
        linked: true,
        updatedAt: '2026-12-29T06:00:00Z',
        items: [
          {
            id: 'f-1',
            date: '2026-12-29',
            vesselName: '퀸제누비아호',
            sailTime: '07:00',
            routeName: '제주-목포',
            portName: '제주',
            direction: '출항',
            statusName: '정상운항',
            isDisrupted: false,
          },
          {
            id: 'f-2',
            date: '2026-12-29',
            vesselName: '송림블루오션',
            sailTime: '09:00',
            routeName: '제주-추자-완도',
            portName: '제주',
            direction: '출항',
            statusName: '결항',
            isDisrupted: true,
          },
        ],
      },
      tideCurrentStatus: {
        configured: true,
        linked: true,
        updatedAt: '2026-12-29T06:00:00Z',
        tides: [
          { port: '제주', obsCode: 'DT_0004', time: '2026-12-29 07:00', levelCm: 35, extremeType: '저조' },
        ],
        currents: [
          {
            port: '제주',
            obsCode: '02JJ-1',
            time: '2026-12-29 07:00',
            direction: '북동',
            speedCmPerSec: 95,
            speedKnots: 1.85,
          },
        ],
      },
      portFilter: 'ALL',
      requestedDate: '2026-12-29',
      shift: 'all',
      waveThreshold: 2.0,
      windThreshold: 14.0,
    });

    expect(briefing.surgeEstimate.headline).toContain('해제 예정(12월 29일 밤 해제 예고)');
    expect(briefing.disruptedFerries.length).toBe(1);
    expect(briefing.judgments.some((j) => j.includes('[여객선 통제]'))).toBe(true);
    expect(briefing.exceptions.some((e) => e.category === '여객선 겹침')).toBe(true);
    expect(briefing.exceptions.some((e) => e.category === '조류·조석 주의')).toBe(true);

    const directAdv = buildTideCurrentAdvisories({
      tideCurrentStatus: {
        configured: true,
        linked: true,
        updatedAt: '2026-12-29T06:00:00Z',
        tides: [],
        currents: [
          {
            port: '제주',
            obsCode: '02JJ-1',
            time: '2026-12-29 07:00',
            direction: '북동',
            speedCmPerSec: 90,
            speedKnots: 1.75,
          },
        ],
      },
      timelineItems: briefing.timelineItems,
      dutyDate: '2026-12-29',
      portFilter: 'ALL',
    });
    expect(directAdv.length).toBeGreaterThanOrEqual(1);
  });
});


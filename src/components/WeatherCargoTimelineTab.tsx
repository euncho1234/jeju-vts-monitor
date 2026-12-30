import { useMemo, useRef, useState } from 'react';
import { Bar, Chart as ReactChart } from 'react-chartjs-2';
import type { Chart as ChartJS } from 'chart.js';
import { CloudLightning, Download, RefreshCw, Waves, Wind } from 'lucide-react';
import type {
  HarborMonthlyStat,
  MarineWeatherDaily,
  VesselVoyageRecord,
  WeatherRushEvent,
} from '../types/maritime';
import type { DailyTimelinePoint } from '../utils/weatherCorrelation';

export interface LiveSeaPoint {
  zoneId: string;
  zoneName: string;
  time: string;
  waveHeight: number;
  windSpeed: number;
  windGusts: number;
}

interface WeatherCargoTimelineTabProps {
  timeline: DailyTimelinePoint[];
  rushEvents: WeatherRushEvent[];
  normalAvgCalls: number;
  badWeatherAvgCalls: number;
  waveThreshold: number;
  windThreshold: number;
  onChangeThresholds: (wave: number, wind: number) => void;
  harborMonthly: HarborMonthlyStat[];
  voyages: VesselVoyageRecord[];
  weatherDaily: MarineWeatherDaily[];
  liveSeaConditions: LiveSeaPoint[];
  weatherUpdatedAt: string;
  onRefreshLiveWeather: () => Promise<void>;
  darkMode: boolean;
}

export function WeatherCargoTimelineTab({
  timeline,
  rushEvents,
  normalAvgCalls,
  badWeatherAvgCalls,
  waveThreshold,
  windThreshold,
  onChangeThresholds,
  harborMonthly,
  voyages,
  liveSeaConditions,
  weatherUpdatedAt,
  onRefreshLiveWeather,
  darkMode,
}: WeatherCargoTimelineTabProps) {
  const [metricMode, setMetricMode] = useState<'calls' | 'cargo'>('cargo');
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState('');
  const timelineChartRef = useRef<ChartJS<'bar' | 'line'> | null>(null);

  const handleRefresh = async () => {
    setLiveLoading(true);
    setLiveError('');
    try {
      await onRefreshLiveWeather();
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : '실시간 해양기상 갱신 실패');
    } finally {
      setLiveLoading(false);
    }
  };

  const handleDownloadPng = () => {
    const chart = timelineChartRef.current;
    if (!chart) return;
    const url = chart.toBase64Image('image/png', 1);
    const a = document.createElement('a');
    a.href = url;
    a.download = `제주광역VTS_기상연계_물동량분석_${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
  };

  const commodityRanking = useMemo(() => {
    const map = new Map<string, number>();
    for (const v of voyages) {
      if (v.cargoRecords.length > 0) {
        for (const cr of v.cargoRecords) {
          const name = cr.frghtPrdlstNm || cr.frghtDetailNm || '미기재';
          map.set(name, (map.get(name) || 0) + cr.cychgTon);
        }
      } else if (v.primaryCargoItem && v.cargoVolume > 0) {
        map.set(v.primaryCargoItem, (map.get(v.primaryCargoItem) || 0) + v.cargoVolume);
      }
    }
    return Array.from(map.entries())
      .map(([name, volume]) => ({ name, volume: Math.round(volume) }))
      .sort((a, b) => b.volume - a.volume)
      .slice(0, 8);
  }, [voyages]);

  const monthlyGrouped = useMemo(() => {
    const months = Array.from(new Set(harborMonthly.map((h) => h.useYm))).sort();
    const jejuMap = new Map(
      harborMonthly.filter((h) => h.prtAgNm === '제주').map((h) => [h.useYm, h]),
    );
    const seogwipoMap = new Map(
      harborMonthly.filter((h) => h.prtAgNm === '서귀포').map((h) => [h.useYm, h]),
    );
    return {
      labels: months.map((ym) => `${ym.slice(0, 4)}-${ym.slice(4, 6)}`),
      jejuCalls: months.map((ym) => jejuMap.get(ym)?.arrivalCount || 0),
      seogwipoCalls: months.map((ym) => seogwipoMap.get(ym)?.arrivalCount || 0),
    };
  }, [harborMonthly]);

  const textColor = darkMode ? '#b1c0d1' : '#43556b';
  const gridColor = darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(15,29,46,0.07)';

  const combinedData = {
    labels: timeline.map((t) => t.date.slice(5)),
    datasets: [
      {
        type: 'bar' as const,
        label: metricMode === 'calls' ? '일별 입항 척수(항차)' : '일별 신고 물동량(R/T)',
        data: timeline.map((t) => (metricMode === 'calls' ? t.vesselCalls : Math.round(t.cargoVolume))),
        backgroundColor: timeline.map((t) => {
          if (t.isBadWeather) return darkMode ? 'rgba(248,113,113,0.75)' : 'rgba(185,28,28,0.72)';
          if (t.isPostStormRushDay) return darkMode ? 'rgba(245,158,11,0.85)' : 'rgba(217,119,6,0.82)';
          return darkMode ? 'rgba(78,161,224,0.65)' : 'rgba(14,74,123,0.68)';
        }),
        borderRadius: 3,
        yAxisID: 'y',
      },
      {
        type: 'line' as const,
        label: '최대 유의파고(m)',
        data: timeline.map((t) => t.waveHeightMax),
        borderColor: darkMode ? '#2dd4bf' : '#0b7a75',
        backgroundColor: 'transparent',
        borderWidth: 2,
        pointRadius: 1.5,
        tension: 0.25,
        yAxisID: 'y1',
      },
      {
        type: 'line' as const,
        label: '최대 풍속(m/s)',
        data: timeline.map((t) => t.windSpeedMax),
        borderColor: darkMode ? '#94a3b8' : '#64748b',
        borderDash: [4, 4],
        backgroundColor: 'transparent',
        borderWidth: 1.5,
        pointRadius: 0,
        tension: 0.25,
        yAxisID: 'y2',
      },
    ],
  };

  return (
    <div className="stack-lg">
      {/* Live Jeju 5-Zone Marine Weather Strip (Auto-updated every 3 hours) */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
              <Waves size={17} style={{ color: 'var(--accent-teal)' }} /> 제주광역VTS 5개 해역 실시간 파고·풍속 (3시간 주기 자동 갱신)
            </h2>
            <p className="panel-subtitle">
              최근 기상 갱신: <span className="tabular">{weatherUpdatedAt ? weatherUpdatedAt.slice(0, 16).replace('T', ' ') + ' UTC' : '동기화 중'}</span>
            </p>
          </div>
          <button
            id="btn-sync-live-weather"
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleRefresh}
            disabled={liveLoading}
          >
            <RefreshCw size={14} />
            {liveLoading ? '갱신 중...' : '지금 바로 기상 갱신'}
          </button>
        </div>

        <div className="panel-body">
          {liveError && (
            <p style={{ margin: '0 0 10px', fontSize: '12.5px', color: 'var(--alert-red)' }}>
              {liveError}
            </p>
          )}
          {liveSeaConditions.length === 0 ? (
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)' }}>
              우측 <strong>[지금 바로 기상 갱신]</strong>을 누르면 제주 북부·남부·서부·동부·추자도 해역의 현재 파고와 풍속을 불러옵니다.
            </p>
          ) : (
            <div className="zone-strip">
              {liveSeaConditions.map((z) => {
                const isAdvisory = z.waveHeight >= waveThreshold || z.windSpeed >= windThreshold;
                return (
                  <div key={z.zoneId} className={`zone-card ${isAdvisory ? 'advisory' : ''}`}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <strong style={{ fontSize: '12.5px' }}>{z.zoneName}</strong>
                      <span className={`badge ${isAdvisory ? 'badge-red' : 'badge-green'}`}>
                        {isAdvisory ? '주의' : '양호'}
                      </span>
                    </div>
                    <div
                      className="tabular"
                      style={{ marginTop: '8px', display: 'flex', gap: '12px', fontSize: '13px' }}
                    >
                      <span>
                        파고 <strong>{z.waveHeight}m</strong>
                      </span>
                      <span>
                        풍속 <strong>{z.windSpeed}m/s</strong>
                      </span>
                    </div>
                    <div style={{ marginTop: '4px', fontSize: '11px', color: 'var(--text-muted)' }}>
                      돌풍 {z.windGusts}m/s · {(z.time || '').slice(0, 16).replace('T', ' ')}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Main Weather vs Cargo/Voyage Combined Timeline */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">제주 해역 파고·풍속 및 화물선 물동량·입항 연계 분석</h2>
            <p className="panel-subtitle">
              막대 색상: <strong style={{ color: 'var(--alert-red)' }}>적색(기상 악화)</strong> ·{' '}
              <strong style={{ color: 'var(--alert-amber)' }}>주황(기상 해제 후 48시간 집중 입항)</strong> ·{' '}
              <strong style={{ color: 'var(--brand-primary)' }}>청색(평상시)</strong>
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div className="filter-group">
              <label className="filter-label" htmlFor="wave-thresh">
                파고 기준(m)
              </label>
              <input
                id="wave-thresh"
                type="number"
                step="0.2"
                min="0.5"
                max="6"
                className="input-control tabular"
                style={{ width: '68px' }}
                value={waveThreshold}
                onChange={(e) => onChangeThresholds(Number(e.target.value) || 2.0, windThreshold)}
              />
            </div>

            <div className="filter-group">
              <label className="filter-label" htmlFor="wind-thresh">
                풍속 기준(m/s)
              </label>
              <input
                id="wind-thresh"
                type="number"
                step="1"
                min="5"
                max="30"
                className="input-control tabular"
                style={{ width: '68px' }}
                value={windThreshold}
                onChange={(e) => onChangeThresholds(waveThreshold, Number(e.target.value) || 14.0)}
              />
            </div>

            <div className="segmented">
              <button
                type="button"
                className={metricMode === 'cargo' ? 'active' : ''}
                onClick={() => setMetricMode('cargo')}
              >
                물동량(R/T)
              </button>
              <button
                type="button"
                className={metricMode === 'calls' ? 'active' : ''}
                onClick={() => setMetricMode('calls')}
              >
                입항 척수
              </button>
            </div>

            <button type="button" className="btn btn-sm" onClick={handleDownloadPng}>
              <Download size={13} /> 이미지 저장
            </button>
          </div>
        </div>

        <div className="panel-body stack-lg">
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', fontSize: '13px' }}>
            <span className="badge badge-blue tabular">평상시 일평균: {normalAvgCalls}항차</span>
            <span className="badge badge-red tabular">기상 악화 시 일평균: {badWeatherAvgCalls}항차</span>
            <span className="badge badge-amber tabular">기상 해제 후 집중 입항 감지: {rushEvents.length}회</span>
          </div>

          <div className="chart-box" style={{ height: '330px' }}>
            <ReactChart
              ref={timelineChartRef}
              type="bar"
              data={combinedData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                  legend: { position: 'top', labels: { color: textColor, boxWidth: 12 } },
                },
                scales: {
                  x: { ticks: { color: textColor, maxTicksLimit: 18 }, grid: { display: false } },
                  y: {
                    type: 'linear',
                    position: 'left',
                    beginAtZero: true,
                    ticks: { color: textColor },
                    grid: { color: gridColor },
                    title: {
                      display: true,
                      text: metricMode === 'calls' ? '일별 항차' : '물동량 (R/T)',
                      color: textColor,
                    },
                  },
                  y1: {
                    type: 'linear',
                    position: 'right',
                    beginAtZero: true,
                    ticks: { color: darkMode ? '#2dd4bf' : '#0b7a75' },
                    grid: { drawOnChartArea: false },
                    title: { display: true, text: '파고 (m)', color: darkMode ? '#2dd4bf' : '#0b7a75' },
                  },
                  y2: { type: 'linear', position: 'right', display: false, beginAtZero: true },
                },
              }}
            />
          </div>
        </div>
      </section>

      {/* Post-Storm Concentrated Arrivals Table */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h3 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <CloudLightning size={16} style={{ color: 'var(--alert-amber)' }} /> 기상 악화 해제 후(48시간) 화물선 집중 입항 현황
            </h3>
            <p className="panel-subtitle">
              파고 {waveThreshold}m 이상 또는 풍속 {windThreshold}m/s 이상 구간 종료 직후 2일간 통항 집중 배수 비교
            </p>
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>기상 악화 구간</th>
                <th className="num-col">지속</th>
                <th className="num-col">최대파고</th>
                <th className="num-col">최대풍속</th>
                <th className="num-col">악화 시 평균</th>
                <th>해제 후 집중 구간(48h)</th>
                <th className="num-col">해제후 평균</th>
                <th className="num-col">평시대비 배수</th>
                <th className="num-col">해제후 물동량(R/T)</th>
              </tr>
            </thead>
            <tbody>
              {rushEvents.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: '24px', color: 'var(--text-muted)' }}>
                    설정 기준(파고 {waveThreshold}m / 풍속 {windThreshold}m/s)을 초과한 기상 악화 구간이 없습니다.
                  </td>
                </tr>
              ) : (
                rushEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td className="tabular">
                      {ev.startDate} ~ {ev.endDate}
                    </td>
                    <td className="num-col">{ev.durationDays}일</td>
                    <td className="num-col">
                      <span className="badge badge-red">{ev.maxWaveHeight}m</span>
                    </td>
                    <td className="num-col">
                      <Wind size={12} style={{ verticalAlign: 'middle', marginRight: '3px' }} />
                      {ev.maxWindSpeed}m/s
                    </td>
                    <td className="num-col">{ev.duringAvgCalls}척</td>
                    <td className="tabular">
                      {ev.rushStartDate} ~ {ev.rushEndDate}
                    </td>
                    <td className="num-col" style={{ fontWeight: 700 }}>
                      {ev.rushAvgCalls}척
                    </td>
                    <td className="num-col">
                      <span
                        className={`badge ${
                          ev.rushRatioVsNormal >= 1.15 ? 'badge-amber' : 'badge-neutral'
                        }`}
                      >
                        {ev.rushRatioVsNormal}배
                      </span>
                    </td>
                    <td className="num-col">{Math.round(ev.rushCargoVolume).toLocaleString()}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Bottom Split: Official 12-Month Port-MIS Monthly Trend + Real Coastal Commodity Top 8 */}
      <div className="two-col-equal">
        <section className="panel">
          <div className="panel-header">
            <div>
              <h3 className="panel-title">해양수산부 공식 12개월 항만 입항 실적 (제주 · 서귀포)</h3>
              <p className="panel-subtitle">외항선·연안선 전체 공식 입항 척수 추이</p>
            </div>
          </div>
          <div className="panel-body">
            <div className="chart-box">
              <Bar
                data={{
                  labels: monthlyGrouped.labels,
                  datasets: [
                    {
                      label: '제주항 입항(척)',
                      data: monthlyGrouped.jejuCalls,
                      backgroundColor: darkMode ? '#4ea1e0' : '#0e4a7b',
                      borderRadius: 4,
                    },
                    {
                      label: '서귀포항 입항(척)',
                      data: monthlyGrouped.seogwipoCalls,
                      backgroundColor: darkMode ? '#2dd4bf' : '#0b7a75',
                      borderRadius: 4,
                    },
                  ],
                }}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: {
                    legend: { position: 'top', labels: { color: textColor, boxWidth: 12 } },
                  },
                  scales: {
                    x: { ticks: { color: textColor }, grid: { display: false } },
                    y: { beginAtZero: true, ticks: { color: textColor }, grid: { color: gridColor } },
                  },
                }}
              />
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <h3 className="panel-title">내항화물 품목별 신고 물동량 Top 8 (R/T)</h3>
              <p className="panel-subtitle">현재 필터 조건 기준 실제 신고 운임톤 집계</p>
            </div>
          </div>
          <div className="panel-body">
            {commodityRanking.length === 0 ? (
              <p style={{ margin: 0, color: 'var(--text-muted)' }}>품목별 물동량 데이터 없음</p>
            ) : (
              <div className="chart-box">
                <Bar
                  data={{
                    labels: commodityRanking.map((c) => c.name),
                    datasets: [
                      {
                        label: '물동량 (R/T)',
                        data: commodityRanking.map((c) => c.volume),
                        backgroundColor: darkMode ? '#2dd4bf' : '#0b7a75',
                        borderRadius: 4,
                      },
                    ],
                  }}
                  options={{
                    indexAxis: 'y',
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                      x: { beginAtZero: true, ticks: { color: textColor }, grid: { color: gridColor } },
                      y: { ticks: { color: textColor }, grid: { display: false } },
                    },
                  }}
                />
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

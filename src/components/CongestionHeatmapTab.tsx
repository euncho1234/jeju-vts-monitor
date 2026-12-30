import { useMemo, useState } from 'react';
import { Bar } from 'react-chartjs-2';
import { Anchor, Flame, ShieldAlert, Waves } from 'lucide-react';
import type { VesselVoyageRecord } from '../types/maritime';
import { buildCongestionMatrix, DAY_LABELS_KR } from '../utils/congestionAnalyzer';
import { extractDateOnly } from '../utils/vesselProfiler';

interface CongestionHeatmapTabProps {
  voyages: VesselVoyageRecord[];
  rushDates: Set<string>;
  badWeatherDates: Set<string>;
  darkMode: boolean;
}

function formatCompactRt(val: number): string {
  if (val >= 10000) return `${Math.round(val / 1000)}k`;
  if (val >= 1000) return `${(val / 1000).toFixed(1)}k`;
  return String(val);
}

export function CongestionHeatmapTab({
  voyages,
  rushDates,
  badWeatherDates,
  darkMode,
}: CongestionHeatmapTabProps) {
  const [metricMode, setMetricMode] = useState<'volume' | 'count'>('volume');
  const [eventMode, setEventMode] = useState<'arrival' | 'departure' | 'both'>('arrival');
  const [weatherScope, setWeatherScope] = useState<'all' | 'normal' | 'rush'>('all');
  const [hoveredSlot, setHoveredSlot] = useState<{ dayIndex: number; hour: number } | null>(null);

  const scopedVoyages = useMemo(() => {
    if (weatherScope === 'all') return voyages;
    return voyages.filter((v) => {
      const dt = extractDateOnly(v.aprtfEtryptDt || v.tkoffDt);
      if (weatherScope === 'rush') return rushDates.has(dt);
      return !rushDates.has(dt) && !badWeatherDates.has(dt);
    });
  }, [voyages, weatherScope, rushDates, badWeatherDates]);

  const congestion = useMemo(
    () => buildCongestionMatrix(scopedVoyages, eventMode),
    [scopedVoyages, eventMode],
  );

  const activeMatrix = metricMode === 'volume' ? congestion.volumeMatrix : congestion.matrix;
  const activeTopSlots =
    metricMode === 'volume' ? congestion.volumePeakSlots : congestion.peakSlots;
  const activeDayTotals =
    metricMode === 'volume' ? congestion.dayVolumes : congestion.dayTotals;
  const activeHourlyTotals =
    metricMode === 'volume' ? congestion.hourlyVolumes : congestion.hourlyTotals;

  const maxCell = useMemo(() => {
    let max = 1;
    for (const row of activeMatrix) {
      for (const val of row) {
        if (val > max) max = val;
      }
    }
    return max;
  }, [activeMatrix]);

  const getCellStyle = (val: number) => {
    if (val === 0) {
      return {
        backgroundColor: darkMode ? '#162231' : '#f1f5f9',
        color: darkMode ? '#4a5f78' : '#94a3b8',
      };
    }
    const ratio = val / maxCell;
    if (darkMode) {
      if (ratio >= 0.72) return { backgroundColor: '#c2410c', color: '#ffffff' };
      if (ratio >= 0.45) return { backgroundColor: '#0284c7', color: '#ffffff' };
      if (ratio >= 0.2) return { backgroundColor: '#1d4ed8', color: '#e2e8f0' };
      return { backgroundColor: '#1e3a5f', color: '#cbd5e1' };
    }
    if (ratio >= 0.72) return { backgroundColor: '#b91c1c', color: '#ffffff' };
    if (ratio >= 0.45) return { backgroundColor: '#0e4a7b', color: '#ffffff' };
    if (ratio >= 0.2) return { backgroundColor: '#3b82b6', color: '#ffffff' };
    return { backgroundColor: '#dbeafe', color: '#1e3a5f' };
  };

  const getWatchLevel = (d: number, h: number) => {
    const val = activeMatrix[d][h];
    const ratio = val / maxCell;
    if (ratio >= 0.72) return { label: '집중 관제 필요', cls: 'badge-red' };
    if (ratio >= 0.4) return { label: '혼잡 주의', cls: 'badge-amber' };
    return { label: '통상 관제', cls: 'badge-teal' };
  };

  const textColor = darkMode ? '#b1c0d1' : '#43556b';
  const gridColor = darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(15,29,46,0.07)';

  const hourlyChartData = {
    labels: Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}시`),
    datasets: [
      {
        label: metricMode === 'volume' ? '시간대별 누적 물동량(R/T)' : '시간대별 통항 척수(항차)',
        data: activeHourlyTotals,
        backgroundColor: activeHourlyTotals.map((val) => {
          const maxH = Math.max(...activeHourlyTotals, 1);
          if (val >= maxH * 0.75) return darkMode ? '#f87171' : '#b91c1c';
          if (val >= maxH * 0.45) return darkMode ? '#f59e0b' : '#b45309';
          return darkMode ? '#4ea1e0' : '#0e4a7b';
        }),
        borderRadius: 4,
      },
    ],
  };

  const activeSlot =
    hoveredSlot ||
    (activeTopSlots[0]
      ? { dayIndex: activeTopSlots[0].dayIndex, hour: activeTopSlots[0].hour }
      : null);

  return (
    <div className="stack-lg">
      {/* Main Heatmap Panel */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">요일 × 시간대별 물동량·통항 혼잡 분석 (집중 관제 지원)</h2>
            <p className="panel-subtitle">
              물동량과 선박 통항이 동시에 몰리는 시간대를 사전에 파악해 주변 통항 선박을 집중 관제합니다
            </p>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <div className="segmented" role="group" aria-label="혼잡 분석 기준">
              <button
                type="button"
                className={metricMode === 'volume' ? 'active' : ''}
                onClick={() => setMetricMode('volume')}
              >
                물동량(R/T) 혼잡
              </button>
              <button
                type="button"
                className={metricMode === 'count' ? 'active' : ''}
                onClick={() => setMetricMode('count')}
              >
                통항 척수 혼잡
              </button>
            </div>

            <div className="segmented" role="group" aria-label="입출항 기준">
              <button
                type="button"
                className={eventMode === 'arrival' ? 'active' : ''}
                onClick={() => setEventMode('arrival')}
              >
                입항
              </button>
              <button
                type="button"
                className={eventMode === 'departure' ? 'active' : ''}
                onClick={() => setEventMode('departure')}
              >
                출항
              </button>
              <button
                type="button"
                className={eventMode === 'both' ? 'active' : ''}
                onClick={() => setEventMode('both')}
              >
                입·출항
              </button>
            </div>

            <div className="segmented" role="group" aria-label="기상 조건 비교">
              <button
                type="button"
                className={weatherScope === 'all' ? 'active' : ''}
                onClick={() => setWeatherScope('all')}
              >
                전체 기간
              </button>
              <button
                type="button"
                className={weatherScope === 'normal' ? 'active' : ''}
                onClick={() => setWeatherScope('normal')}
              >
                평상시
              </button>
              <button
                type="button"
                className={weatherScope === 'rush' ? 'active' : ''}
                onClick={() => setWeatherScope('rush')}
                title="풍랑특보급 악천후 해제 직후 48시간 이내 집중 입항 패턴"
              >
                기상 해제 후 집중 입항 ({rushDates.size}일)
              </button>
            </div>
          </div>
        </div>

        <div className="panel-body stack-lg">
          {/* Top Congested Hours Highlight Bar */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span className="badge badge-red">
              <Flame size={13} /> 집중 관제 권고 시간대 Top 5
            </span>
            {activeTopSlots.length === 0 ? (
              <span style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>데이터 없음</span>
            ) : (
              activeTopSlots.map((slot, idx) => (
                <button
                  key={`${slot.dayIndex}-${slot.hour}`}
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setHoveredSlot({ dayIndex: slot.dayIndex, hour: slot.hour })}
                >
                  {idx + 1}위 {slot.dayLabel} {String(slot.hour).padStart(2, '0')}시 (
                  {metricMode === 'volume'
                    ? `${Math.round(slot.volume).toLocaleString()} R/T · ${slot.count}척`
                    : `${slot.count}척 · ${Math.round(slot.volume).toLocaleString()} R/T`}
                  )
                </button>
              ))
            )}
          </div>

          {/* 7x24 Heatmap Matrix */}
          <div className="heatmap-wrap">
            <div className="heatmap-grid" role="grid" aria-label="요일 및 시간대별 혼잡도 표">
              <div className="hm-header-cell">요일</div>
              {Array.from({ length: 24 }, (_, h) => (
                <div key={h} className="hm-header-cell tabular">
                  {String(h).padStart(2, '0')}
                </div>
              ))}
              <div className="hm-header-cell">합계</div>

              {DAY_LABELS_KR.map((dayLabel, dIdx) => (
                <div key={dayLabel} style={{ display: 'contents' }}>
                  <div className="hm-day-label">{dayLabel}</div>
                  {activeMatrix[dIdx].map((val, hIdx) => {
                    const cnt = congestion.matrix[dIdx][hIdx];
                    const vol = congestion.volumeMatrix[dIdx][hIdx];
                    return (
                      <button
                        key={`${dIdx}-${hIdx}`}
                        type="button"
                        className="hm-cell"
                        style={getCellStyle(val)}
                        onMouseEnter={() => setHoveredSlot({ dayIndex: dIdx, hour: hIdx })}
                        onClick={() => setHoveredSlot({ dayIndex: dIdx, hour: hIdx })}
                        title={`${dayLabel}요일 ${String(hIdx).padStart(2, '0')}시: ${cnt}척 / ${vol.toLocaleString()} R/T`}
                      >
                        {val > 0
                          ? metricMode === 'volume'
                            ? formatCompactRt(val)
                            : val
                          : '·'}
                      </button>
                    );
                  })}
                  <div className="hm-total-cell">
                    {metricMode === 'volume'
                      ? formatCompactRt(activeDayTotals[dIdx])
                      : activeDayTotals[dIdx]}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Inspected Slot Details for Focused VTS Control */}
          {activeSlot && (
            <div
              style={{
                padding: '13px 16px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <ShieldAlert size={15} style={{ color: 'var(--brand-primary)' }} />
                  <strong>
                    {DAY_LABELS_KR[activeSlot.dayIndex]}요일{' '}
                    {String(activeSlot.hour).padStart(2, '0')}시~
                    {String(activeSlot.hour).padStart(2, '0')}시 59분
                  </strong>
                  <span className={`badge ${getWatchLevel(activeSlot.dayIndex, activeSlot.hour).cls}`}>
                    {getWatchLevel(activeSlot.dayIndex, activeSlot.hour).label}
                  </span>
                  <span className="badge badge-blue tabular">
                    통항 {congestion.matrix[activeSlot.dayIndex][activeSlot.hour]}척 · 물동량{' '}
                    {congestion.volumeMatrix[activeSlot.dayIndex][activeSlot.hour].toLocaleString()}{' '}
                    R/T
                  </span>
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  gap: '18px',
                  flexWrap: 'wrap',
                  fontSize: '12.5px',
                  color: 'var(--text-secondary)',
                }}
              >
                <span>
                  <Waves size={13} style={{ verticalAlign: 'middle', marginRight: '4px' }} />
                  주요 동시 진입 화물선:{' '}
                  <strong style={{ color: 'var(--text-primary)' }}>
                    {congestion.cellTopVessels[activeSlot.dayIndex][activeSlot.hour].length > 0
                      ? congestion.cellTopVessels[activeSlot.dayIndex][activeSlot.hour].join(', ')
                      : '기록 없음'}
                  </strong>
                </span>
                <span>
                  <Anchor size={13} style={{ verticalAlign: 'middle', marginRight: '4px' }} />
                  집중 이용 부두·선석:{' '}
                  <strong style={{ color: 'var(--text-primary)' }}>
                    {congestion.cellTopBerths[activeSlot.dayIndex][activeSlot.hour].length > 0
                      ? congestion.cellTopBerths[activeSlot.dayIndex][activeSlot.hour].join(', ')
                      : '기록 없음'}
                  </strong>
                </span>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Bottom Split: Hourly Distribution + Berth Concentration */}
      <div className="two-col-equal">
        <section className="panel">
          <div className="panel-header">
            <div>
              <h3 className="panel-title">
                24시간대별 {metricMode === 'volume' ? '물동량(R/T)' : '통항 척수'} 혼잡 분포
              </h3>
              <p className="panel-subtitle">적색(집중 관제 시간대) · 주황(혼잡 주의 시간대)</p>
            </div>
          </div>
          <div className="panel-body">
            <div className="chart-box">
              <Bar
                data={hourlyChartData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: { legend: { display: false } },
                  scales: {
                    x: { ticks: { color: textColor, maxRotation: 0, autoSkip: true }, grid: { display: false } },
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
              <h3 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Anchor size={15} /> 선석(부두)별 화물선 집중 현황 Top 12
              </h3>
              <p className="panel-subtitle">Port-MIS 실제 관제 선석별 기항 횟수 및 누적 물동량</p>
            </div>
          </div>
          <div className="panel-body">
            {congestion.berthRanking.length === 0 ? (
              <p style={{ margin: 0, color: 'var(--text-muted)' }}>선석 기록 없음</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {congestion.berthRanking.map((item) => (
                  <div key={`${item.port}-${item.berth}`}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: '12.5px',
                        marginBottom: '4px',
                        gap: '8px',
                      }}
                    >
                      <span>
                        <span className="badge badge-neutral" style={{ marginRight: '6px' }}>
                          {item.port}
                        </span>
                        <strong>{item.berth}</strong>
                      </span>
                      <span className="tabular" style={{ fontWeight: 600, flexShrink: 0 }}>
                        {item.count}회 · {item.volume.toLocaleString()} R/T
                      </span>
                    </div>
                    <div className="bar-track">
                      <div
                        className="bar-fill"
                        style={{
                          width: `${Math.min(100, (item.count / congestion.berthRanking[0].count) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

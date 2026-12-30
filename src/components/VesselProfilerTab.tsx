import { useEffect, useMemo, useState } from 'react';
import { Bar } from 'react-chartjs-2';
import { Anchor, Clock, MapPin, Package, ShieldAlert, Ship } from 'lucide-react';
import type { VesselProfile } from '../types/maritime';
import { classifyHazmatCategory } from '../data/jejuPorts';

interface VesselProfilerTabProps {
  profiles: VesselProfile[];
  darkMode: boolean;
  selectedClsgn: string;
  onSelectClsgn: (clsgn: string) => void;
}

function formatDt(iso: string): string {
  if (!iso) return '-';
  return iso.slice(0, 16).replace('T', ' ');
}

export function VesselProfilerTab({
  profiles,
  darkMode,
  selectedClsgn,
  onSelectClsgn,
}: VesselProfilerTabProps) {
  const [sortBy, setSortBy] = useState<'calls' | 'cargo' | 'gt'>('calls');

  const sortedProfiles = useMemo(() => {
    const copy = [...profiles];
    if (sortBy === 'cargo') {
      copy.sort((a, b) => b.totalCargoVolume - a.totalCargoVolume || b.callCount - a.callCount);
    } else if (sortBy === 'gt') {
      copy.sort((a, b) => b.vsslGrtg - a.vsslGrtg || b.callCount - a.callCount);
    } else {
      copy.sort((a, b) => b.callCount - a.callCount || b.totalCargoVolume - a.totalCargoVolume);
    }
    return copy;
  }, [profiles, sortBy]);

  const activeProfile = useMemo(() => {
    if (sortedProfiles.length === 0) return null;
    return sortedProfiles.find((p) => p.clsgn === selectedClsgn) || sortedProfiles[0];
  }, [sortedProfiles, selectedClsgn]);

  useEffect(() => {
    if (activeProfile && activeProfile.clsgn !== selectedClsgn) {
      onSelectClsgn(activeProfile.clsgn);
    }
  }, [activeProfile, selectedClsgn, onSelectClsgn]);

  if (sortedProfiles.length === 0 || !activeProfile) {
    return (
      <div className="panel">
        <div className="panel-body" style={{ textAlign: 'center', padding: '48px 20px' }}>
          <p style={{ margin: 0, color: 'var(--text-secondary)', fontWeight: 600 }}>
            현재 필터 조건에 일치하는 관제 대상 선박이 없습니다.
          </p>
        </div>
      </div>
    );
  }

  const activeHazmat = classifyHazmatCategory(activeProfile.vsslKndNm);
  const textColor = darkMode ? '#b1c0d1' : '#43556b';
  const gridColor = darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(15,29,46,0.07)';

  const monthlyChartData = {
    labels: activeProfile.monthlyCalls.map((m) => m.ym),
    datasets: [
      {
        label: '기항 횟수(항차)',
        data: activeProfile.monthlyCalls.map((m) => m.count),
        backgroundColor: darkMode ? '#4ea1e0' : '#0e4a7b',
        borderRadius: 5,
        yAxisID: 'y',
      },
      {
        label: '물동량(R/T)',
        data: activeProfile.monthlyCalls.map((m) => Math.round(m.cargoVolume)),
        backgroundColor: darkMode ? 'rgba(45,212,191,0.55)' : 'rgba(11,122,117,0.45)',
        borderRadius: 5,
        yAxisID: 'y1',
      },
    ],
  };

  return (
    <div className="two-col-split">
      {/* Left: Repeat Cargo Vessel Ranking List */}
      <section className="panel" aria-label="관제 대상 선박 목록">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">관제 대상 선박 현황 ({sortedProfiles.length}척)</h2>
            <p className="panel-subtitle">호출부호 기준 통합 · 클릭 시 상세 운항 이력 조회</p>
          </div>
          <div className="segmented" role="group" aria-label="정렬 기준">
            <button
              type="button"
              className={sortBy === 'calls' ? 'active' : ''}
              onClick={() => setSortBy('calls')}
            >
              기항순
            </button>
            <button
              type="button"
              className={sortBy === 'cargo' ? 'active' : ''}
              onClick={() => setSortBy('cargo')}
            >
              물동량순
            </button>
            <button
              type="button"
              className={sortBy === 'gt' ? 'active' : ''}
              onClick={() => setSortBy('gt')}
            >
              톤수순
            </button>
          </div>
        </div>

        <div className="vessel-list">
          {sortedProfiles.map((p, idx) => {
            const isSelected = p.clsgn === activeProfile.clsgn;
            const hz = classifyHazmatCategory(p.vsslKndNm);
            return (
              <button
                key={p.clsgn}
                type="button"
                className={`vessel-row-btn ${isSelected ? 'active' : ''}`}
                onClick={() => onSelectClsgn(p.clsgn)}
              >
                <div className="vessel-row-top">
                  <div>
                    <span className="vessel-name">
                      {idx + 1}. {p.vsslNm}
                    </span>
                    <span className="callsign-code">{p.clsgn}</span>
                  </div>
                  <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                    {hz && <span className="badge badge-red">위험물</span>}
                    <span className="badge badge-blue tabular">{p.callCount}회</span>
                  </div>
                </div>

                <div className="vessel-meta-line">
                  <span>
                    {p.vsslKndNm} · {p.vsslGrtg.toLocaleString()} GT
                  </span>
                  <span className="tabular" style={{ fontWeight: 600 }}>
                    {p.totalCargoVolume > 0
                      ? `${Math.round(p.totalCargoVolume).toLocaleString()} R/T`
                      : '신고 미연계'}
                  </span>
                </div>

                <div className="vessel-meta-line" style={{ fontSize: '11.5px' }}>
                  <span>
                    {p.primaryPort}항{p.primaryBerth !== '미기재' ? ` · ${p.primaryBerth}` : ''}
                  </span>
                  <span>
                    {p.avgStayHours !== null ? `평균 체류 ${p.avgStayHours}h` : '체류시간 미기재'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Right: Vessel Detailed Dossier */}
      <section className="stack-lg" aria-label="선택 선박 상세 운항 이력">
        <div className="panel">
          <div className="panel-header">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                {activeHazmat ? (
                  <ShieldAlert size={18} style={{ color: 'var(--alert-red)' }} />
                ) : (
                  <Ship size={18} style={{ color: 'var(--brand-primary)' }} />
                )}
                <h2 className="panel-title" style={{ fontSize: '18px' }}>
                  {activeProfile.vsslNm}
                </h2>
                <span className="badge badge-neutral" style={{ fontFamily: 'var(--font-mono)' }}>
                  호출부호 {activeProfile.clsgn}
                </span>
                <span className={`badge ${activeHazmat ? 'badge-red' : 'badge-blue'}`}>
                  {activeHazmat || activeProfile.vsslKndNm}
                </span>
                <span className="badge badge-teal">{activeProfile.vsslNltyNm}</span>
              </div>
              <p className="panel-subtitle" style={{ marginTop: '4px' }}>
                선사/대리점: <strong>{activeProfile.harborEntrpsNm}</strong> · 최근 입항:{' '}
                <span className="tabular">{formatDt(activeProfile.lastArrivalDt)}</span>
              </p>
            </div>
          </div>

          <div className="panel-body stack-lg">
            <div className="spec-grid">
              <div className="spec-cell">
                <div className="spec-cell-label">총톤수 (GT)</div>
                <div className="spec-cell-value tabular">
                  {activeProfile.vsslGrtg.toLocaleString()} GT
                </div>
              </div>
              <div className="spec-cell">
                <div className="spec-cell-label">기간 내 기항 / 주 항만</div>
                <div className="spec-cell-value tabular">
                  {activeProfile.callCount}회 · {activeProfile.primaryPort}항
                </div>
              </div>
              <div className="spec-cell">
                <div className="spec-cell-label">평균 체류시간 (입→출항)</div>
                <div className="spec-cell-value tabular">
                  {activeProfile.avgStayHours !== null ? `${activeProfile.avgStayHours} 시간` : '-'}
                </div>
              </div>
              <div className="spec-cell">
                <div className="spec-cell-label">누적 신고 물동량</div>
                <div className="spec-cell-value tabular">
                  {Math.round(activeProfile.totalCargoVolume).toLocaleString()} R/T
                  {activeProfile.totalTeu > 0 ? ` (${activeProfile.totalTeu.toLocaleString()} TEU)` : ''}
                </div>
              </div>
            </div>

            <div className="two-col-equal">
              <div>
                <h3
                  style={{
                    margin: '0 0 10px',
                    fontSize: '13px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <Anchor size={14} /> 주 이용 선석 (부두·정박지)
                </h3>
                {activeProfile.berths.length === 0 ? (
                  <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--text-muted)' }}>
                    선석 기록 없음
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {activeProfile.berths.slice(0, 5).map((b) => {
                      const pct = Math.round((b.count / activeProfile.callCount) * 100);
                      return (
                        <div key={b.name}>
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              fontSize: '12.5px',
                              marginBottom: '3px',
                            }}
                          >
                            <span>{b.name}</span>
                            <span className="tabular" style={{ fontWeight: 600 }}>
                              {b.count}회 ({pct}%)
                            </span>
                          </div>
                          <div className="bar-track">
                            <div className="bar-fill" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {activeProfile.counterPorts.length > 0 && (
                  <div style={{ marginTop: '14px' }}>
                    <h3
                      style={{
                        margin: '0 0 8px',
                        fontSize: '13px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <MapPin size={14} /> 주요 왕래 상대항
                    </h3>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      {activeProfile.counterPorts.slice(0, 6).map((cp) => (
                        <span key={cp.name} className="badge badge-neutral tabular">
                          {cp.name} ({cp.count})
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div>
                <h3
                  style={{
                    margin: '0 0 10px',
                    fontSize: '13px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <Package size={14} /> 주 취급 화물 품목 (신고 R/T)
                </h3>
                {activeProfile.cargoItems.length === 0 ? (
                  <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--text-muted)' }}>
                    내항화물 반출입 신고 내역 없음 (외항선·미신고 등)
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {activeProfile.cargoItems.slice(0, 5).map((item) => {
                      const pct =
                        activeProfile.totalCargoVolume > 0
                          ? Math.round((item.volume / activeProfile.totalCargoVolume) * 100)
                          : 0;
                      return (
                        <div key={item.name}>
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              fontSize: '12.5px',
                              marginBottom: '3px',
                              gap: '8px',
                            }}
                          >
                            <span
                              style={{
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                              title={item.name}
                            >
                              {item.name}
                            </span>
                            <span className="tabular" style={{ fontWeight: 600, flexShrink: 0 }}>
                              {Math.round(item.volume).toLocaleString()} R/T ({pct}%)
                            </span>
                          </div>
                          <div className="bar-track">
                            <div className="bar-fill bar-fill-teal" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div>
              <h3 style={{ margin: '0 0 8px', fontSize: '13px' }}>월별 기항 횟수 및 물동량 추이</h3>
              <div className="chart-box-sm">
                <Bar
                  data={monthlyChartData}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                      legend: { position: 'top', labels: { color: textColor, boxWidth: 12 } },
                    },
                    scales: {
                      x: { ticks: { color: textColor }, grid: { display: false } },
                      y: {
                        type: 'linear',
                        position: 'left',
                        beginAtZero: true,
                        ticks: { color: textColor, precision: 0 },
                        grid: { color: gridColor },
                        title: { display: true, text: '항차', color: textColor },
                      },
                      y1: {
                        type: 'linear',
                        position: 'right',
                        beginAtZero: true,
                        ticks: { color: textColor },
                        grid: { drawOnChartArea: false },
                        title: { display: true, text: '물동량 (R/T)', color: textColor },
                      },
                    },
                  }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Recent Voyages History Table */}
        <div className="panel">
          <div className="panel-header">
            <div>
              <h3 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Clock size={15} /> 최근 입출항 관제 이력 (최신 {Math.min(activeProfile.voyages.length, 30)}건)
              </h3>
              <p className="panel-subtitle">Port-MIS 실제 입항/출항 시각 · 선석 · 신고 화물 연계</p>
            </div>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>항만</th>
                  <th>입항일시</th>
                  <th>출항일시</th>
                  <th className="num-col">체류</th>
                  <th>선석</th>
                  <th>상대항</th>
                  <th>주 화물품목</th>
                  <th className="num-col">물동량(R/T)</th>
                </tr>
              </thead>
              <tbody>
                {activeProfile.voyages.slice(0, 30).map((v) => (
                  <tr key={v.id}>
                    <td>{v.prtAgNm}</td>
                    <td className="tabular">{formatDt(v.aprtfEtryptDt)}</td>
                    <td className="tabular">{formatDt(v.tkoffDt)}</td>
                    <td className="num-col">{v.stayHours !== null ? `${v.stayHours}h` : '-'}</td>
                    <td>{v.berth || '-'}</td>
                    <td>{v.counterPort || '-'}</td>
                    <td
                      style={{
                        maxWidth: '180px',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      title={v.primaryCargoItem}
                    >
                      {v.primaryCargoItem || '-'}
                    </td>
                    <td className="num-col">
                      {v.cargoVolume > 0 ? Math.round(v.cargoVolume).toLocaleString() : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}

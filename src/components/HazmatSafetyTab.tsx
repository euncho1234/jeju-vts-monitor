import { useEffect, useMemo, useState } from 'react';
import { Bar } from 'react-chartjs-2';
import {
  AlertTriangle,
  Anchor,
  Flame,
  Moon,
  ShieldAlert,
  Ship,
} from 'lucide-react';
import type { VesselProfile, VesselVoyageRecord } from '../types/maritime';
import {
  classifyHazmatCategory,
  HAZMAT_RESPONSE_CHECKLISTS,
  INCIDENT_SCENARIOS,
  type HazmatCategory,
  type IncidentScenario,
} from '../data/jejuPorts';
import { extractKstDayAndHour } from '../utils/congestionAnalyzer';

interface HazmatSafetyTabProps {
  voyages: VesselVoyageRecord[];
  profiles: VesselProfile[];
  darkMode: boolean;
}

export function HazmatSafetyTab({
  voyages,
  profiles,
  darkMode,
}: HazmatSafetyTabProps) {
  const [catFilter, setCatFilter] = useState<'ALL' | HazmatCategory>('ALL');
  const [selectedClsgn, setSelectedClsgn] = useState<string>('');
  const [scenario, setScenario] = useState<IncidentScenario>('화재·폭발');
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>({});

  const hazmatVoyages = useMemo(
    () =>
      voyages
        .map((v) => ({ ...v, hzCat: classifyHazmatCategory(v.vsslKndNm) }))
        .filter((v) => Boolean(v.hzCat)),
    [voyages],
  );

  const hazmatProfiles = useMemo(
    () =>
      profiles
        .map((p) => ({ ...p, hzCat: classifyHazmatCategory(p.vsslKndNm) }))
        .filter((p) => Boolean(p.hzCat)),
    [profiles],
  );

  const filteredProfiles = useMemo(
    () =>
      catFilter === 'ALL'
        ? hazmatProfiles
        : hazmatProfiles.filter((p) => p.hzCat === catFilter),
    [hazmatProfiles, catFilter],
  );

  const activeVessel = useMemo(() => {
    if (filteredProfiles.length === 0) return null;
    return filteredProfiles.find((p) => p.clsgn === selectedClsgn) || filteredProfiles[0];
  }, [filteredProfiles, selectedClsgn]);

  useEffect(() => {
    if (activeVessel && activeVessel.clsgn !== selectedClsgn) {
      setSelectedClsgn(activeVessel.clsgn);
    }
  }, [activeVessel, selectedClsgn]);

  const stats = useMemo(() => {
    const counts = {
      oil: 0,
      gas: 0,
      chemical: 0,
      nightCount: 0,
      totalCargo: 0,
    };
    const hourly = Array(24).fill(0);
    const berthMap = new Map<string, { port: string; berth: string; count: number; cats: Set<string> }>();

    for (const v of hazmatVoyages) {
      if (v.hzCat === '유조선·석유제품선') counts.oil += 1;
      else if (v.hzCat === 'LPG·가스 운반선') counts.gas += 1;
      else if (v.hzCat === '케미칼 운반선') counts.chemical += 1;

      counts.totalCargo += Math.round(v.cargoVolume || 0);

      const dt = extractKstDayAndHour(v.aprtfEtryptDt);
      if (dt) {
        hourly[dt.hour] += 1;
        if (dt.hour >= 18 || dt.hour <= 6) counts.nightCount += 1;
      }

      if (v.berth) {
        const key = `${v.prtAgNm}::${v.berth}`;
        const prev = berthMap.get(key);
        if (prev) {
          prev.count += 1;
          prev.cats.add(v.hzCat);
        } else {
          berthMap.set(key, {
            port: v.prtAgNm,
            berth: v.berth,
            count: 1,
            cats: new Set([v.hzCat]),
          });
        }
      }
    }

    const berthList = Array.from(berthMap.values())
      .map((b) => ({ ...b, cats: Array.from(b.cats) }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    return { ...counts, hourly, berthList };
  }, [hazmatVoyages]);

  const checklistItems = HAZMAT_RESPONSE_CHECKLISTS[scenario];
  const checkedCount = checklistItems.filter((_, idx) => checkedMap[`${scenario}-${idx}`]).length;

  const textColor = darkMode ? '#b1c0d1' : '#43556b';
  const gridColor = darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(15,29,46,0.07)';

  return (
    <div className="stack-lg">
      {/* Hazmat Safety Summary Banner */}
      <section className="kpi-grid" style={{ marginBottom: 0 }}>
        <div className="kpi-card">
          <div className="kpi-label">
            <span>위험화물운반선 입출항</span>
            <ShieldAlert size={15} style={{ color: 'var(--alert-red)' }} />
          </div>
          <div className="kpi-value tabular">
            {hazmatVoyages.length.toLocaleString()}
            <span className="kpi-unit">항차</span>
          </div>
          <div className="kpi-sub tabular">
            고유 선박 {hazmatProfiles.length}척 · 총 {stats.totalCargo.toLocaleString()} R/T
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>유조선 · 석유제품선</span>
            <Flame size={15} style={{ color: 'var(--alert-amber)' }} />
          </div>
          <div className="kpi-value tabular">
            {stats.oil}
            <span className="kpi-unit">항차</span>
          </div>
          <div className="kpi-sub">인화성 액체·유류 유출 및 화재 집중 감시</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>LPG·가스 / 케미컬선</span>
            <AlertTriangle size={15} style={{ color: 'var(--alert-red)' }} />
          </div>
          <div className="kpi-value tabular">
            {stats.gas} <span className="kpi-unit">가스</span> / {stats.chemical}{' '}
            <span className="kpi-unit">케미컬</span>
          </div>
          <div className="kpi-sub">폭발·유독가스 확산 위험 — 하역·투묘 구역 주의</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>야간·새벽 입항(18~06시)</span>
            <Moon size={15} style={{ color: 'var(--brand-primary)' }} />
          </div>
          <div className="kpi-value tabular">
            {stats.nightCount}
            <span className="kpi-unit">항차</span>
          </div>
          <div className="kpi-sub tabular">
            전체의{' '}
            {hazmatVoyages.length > 0
              ? Math.round((stats.nightCount / hazmatVoyages.length) * 100)
              : 0}
            % (시계 불량·교대 취약 시간대)
          </div>
        </div>
      </section>

      {/* Main Split: Hazmat Vessels List + Pre-Incident Response Workspace */}
      <div className="two-col-split">
        {/* Left: Dangerous Cargo Vessels List */}
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">제주 입출항 위험화물선 현황 ({filteredProfiles.length}척)</h2>
              <p className="panel-subtitle">선박을 선택해 접안 부두·정박지 및 사고 대응 점검을 진행합니다</p>
            </div>
            <div className="segmented" style={{ flexWrap: 'wrap' }}>
              {(['ALL', '유조선·석유제품선', 'LPG·가스 운반선', '케미칼 운반선'] as const).map(
                (cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={catFilter === cat ? 'active' : ''}
                    onClick={() => setCatFilter(cat)}
                  >
                    {cat === 'ALL'
                      ? '전체'
                      : cat === '유조선·석유제품선'
                        ? '유조선'
                        : cat === 'LPG·가스 운반선'
                          ? 'LPG·가스'
                          : '케미컬'}
                  </button>
                ),
              )}
            </div>
          </div>

          <div className="vessel-list">
            {filteredProfiles.length === 0 ? (
              <div style={{ padding: '32px 16px', textAlign: 'center', color: 'var(--text-muted)' }}>
                현재 조건에 해당하는 위험화물선이 없습니다.
              </div>
            ) : (
              filteredProfiles.map((p) => {
                const isSel = activeVessel?.clsgn === p.clsgn;
                const badgeClass =
                  p.hzCat === 'LPG·가스 운반선' || p.hzCat === '케미칼 운반선'
                    ? 'badge-red'
                    : 'badge-amber';
                return (
                  <button
                    key={p.clsgn}
                    type="button"
                    className={`vessel-row-btn ${isSel ? 'active' : ''}`}
                    onClick={() => setSelectedClsgn(p.clsgn)}
                  >
                    <div className="vessel-row-top">
                      <div>
                        <span className="vessel-name">{p.vsslNm}</span>
                        <span className="callsign-code">{p.clsgn}</span>
                      </div>
                      <span className={`badge ${badgeClass}`}>{p.hzCat}</span>
                    </div>
                    <div className="vessel-meta-line">
                      <span>
                        {p.vsslKndNm} · {p.vsslGrtg.toLocaleString()} GT
                      </span>
                      <span className="tabular" style={{ fontWeight: 700 }}>
                        {p.callCount}회 입출항
                      </span>
                    </div>
                    <div className="vessel-meta-line" style={{ fontSize: '11.5px' }}>
                      <span>
                        주 구역: <strong>{p.primaryPort}항 · {p.primaryBerth}</strong>
                      </span>
                      <span>{p.harborEntrpsNm}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right: Selected Hazmat Vessel + Accident Response Checklist */}
        <section className="stack-lg">
          {activeVessel && (
            <div className="panel">
              <div className="panel-header">
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <Ship size={18} style={{ color: 'var(--alert-red)' }} />
                    <h2 className="panel-title" style={{ fontSize: '17px' }}>
                      {activeVessel.vsslNm}
                    </h2>
                    <span className="badge badge-red">{activeVessel.hzCat}</span>
                    <span className="badge badge-neutral" style={{ fontFamily: 'var(--font-mono)' }}>
                      {activeVessel.clsgn}
                    </span>
                  </div>
                  <p className="panel-subtitle" style={{ marginTop: '4px' }}>
                    {activeVessel.vsslKndNm} · {activeVessel.vsslGrtg.toLocaleString()} GT · 국적{' '}
                    {activeVessel.vsslNltyNm} · 선사 {activeVessel.harborEntrpsNm}
                  </p>
                </div>
              </div>

              <div className="panel-body stack-lg">
                <div className="spec-grid">
                  <div className="spec-cell">
                    <div className="spec-cell-label">주요 접안·투묘 구역</div>
                    <div className="spec-cell-value">
                      {activeVessel.primaryPort} · {activeVessel.primaryBerth}
                    </div>
                  </div>
                  <div className="spec-cell">
                    <div className="spec-cell-label">이용 선석·정박지 이력</div>
                    <div className="spec-cell-value" style={{ fontSize: '12.5px' }}>
                      {activeVessel.berths
                        .slice(0, 3)
                        .map((b) => `${b.name}(${b.count})`)
                        .join(', ') || '미기재'}
                    </div>
                  </div>
                  <div className="spec-cell">
                    <div className="spec-cell-label">평균 체류시간</div>
                    <div className="spec-cell-value tabular">
                      {activeVessel.avgStayHours !== null ? `${activeVessel.avgStayHours}시간` : '-'}
                    </div>
                  </div>
                  <div className="spec-cell">
                    <div className="spec-cell-label">주요 출항지(상대항)</div>
                    <div className="spec-cell-value" style={{ fontSize: '12.5px' }}>
                      {activeVessel.counterPorts
                        .slice(0, 3)
                        .map((c) => `${c.name}(${c.count})`)
                        .join(', ') || '외항/미기재'}
                    </div>
                  </div>
                </div>

                {/* Incident Pre-Response Checklist */}
                <div
                  style={{
                    padding: '14px',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '8px',
                      marginBottom: '12px',
                    }}
                  >
                    <div>
                      <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 700 }}>
                        해양사고 유형별 초기 관제 대응 체크리스트
                      </h3>
                      <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
                        사고 시나리오별 사전 확인 및 대응 메모를 계정에 저장해 교대 근무 시 참고할 수 있습니다
                      </p>
                    </div>
                    <div className="segmented">
                      {INCIDENT_SCENARIOS.map((sc) => (
                        <button
                          key={sc}
                          type="button"
                          className={scenario === sc ? 'active' : ''}
                          onClick={() => setScenario(sc)}
                        >
                          {sc}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '12px' }}>
                    {checklistItems.map((item, idx) => {
                      const key = `${scenario}-${idx}`;
                      const checked = Boolean(checkedMap[key]);
                      return (
                        <label
                          key={key}
                          style={{
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: '8px',
                            fontSize: '13px',
                            cursor: 'pointer',
                            padding: '6px 8px',
                            borderRadius: 'var(--radius-sm)',
                            background: checked ? 'var(--success-green-soft)' : 'var(--bg-surface)',
                            border: '1px solid var(--border-subtle)',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setCheckedMap((prev) => ({ ...prev, [key]: e.target.checked }))
                            }
                            style={{ marginTop: '3px' }}
                          />
                          <span>{item}</span>
                        </label>
                      );
                    })}
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '10px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span className="badge badge-neutral tabular">
                      점검 항목 {checkedCount} / {checklistItems.length} 확인
                    </span>
                    <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                      화면 점검 전용 (체크 표시는 브라우저에만 임시 유지 · 서버 저장 없음)
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Bottom Split: Hazmat Arrival Hours + Hazmat Berths/Anchorages */}
      <div className="two-col-equal">
        <section className="panel">
          <div className="panel-header">
            <div>
              <h3 className="panel-title">위험화물운반선 시간대별 입항 분포 (KST)</h3>
              <p className="panel-subtitle">
                주황색: 일반 화물선 혼잡 시간대(05~07시) 또는 야간 취약 시간대(18~05시) 입항
              </p>
            </div>
          </div>
          <div className="panel-body">
            <div className="chart-box-sm">
              <Bar
                data={{
                  labels: Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}시`),
                  datasets: [
                    {
                      label: '위험화물선 입항(항차)',
                      data: stats.hourly,
                      backgroundColor: stats.hourly.map((_, h) =>
                        h >= 5 && h <= 7
                          ? darkMode
                            ? '#f87171'
                            : '#b91c1c'
                          : h >= 18 || h <= 4
                            ? darkMode
                              ? '#f59e0b'
                              : '#b45309'
                            : darkMode
                              ? '#4ea1e0'
                              : '#0e4a7b',
                      ),
                      borderRadius: 4,
                    },
                  ],
                }}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: { legend: { display: false } },
                  scales: {
                    x: { ticks: { color: textColor, maxRotation: 0, autoSkip: true }, grid: { display: false } },
                    y: { beginAtZero: true, ticks: { color: textColor, precision: 0 }, grid: { color: gridColor } },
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
                <Anchor size={15} /> 위험화물선 주요 하역 부두 · 투묘 정박지
              </h3>
              <p className="panel-subtitle">화재·좌초·유출 대비 중점 감시 구역 (실제 Port-MIS 선석·정박지 집계)</p>
            </div>
          </div>
          <div className="panel-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {stats.berthList.map((b) => (
                <div key={`${b.port}-${b.berth}`}>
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
                        {b.port}
                      </span>
                      <strong>{b.berth}</strong>{' '}
                      <span style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                        ({b.cats.join(', ')})
                      </span>
                    </span>
                    <span className="tabular" style={{ fontWeight: 700, flexShrink: 0 }}>
                      {b.count}회
                    </span>
                  </div>
                  <div className="bar-track">
                    <div
                      className="bar-fill"
                      style={{
                        width: `${Math.min(100, (b.count / (stats.berthList[0]?.count || 1)) * 100)}%`,
                        background: b.berth.includes('정박지') ? 'var(--alert-amber)' : 'var(--alert-red)',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

import { useState } from 'react';
import {
  CloudDownload,
  Database,
  FileSpreadsheet,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import type { VesselVoyageRecord } from '../types/maritime';
import {
  downloadStandardTemplate,
  mapRowsToVoyages,
  parseUploadedFile,
  type ColumnMapping,
  type ParsedSheetPreview,
} from '../utils/fileParser';

interface DataHubModalProps {
  open: boolean;
  onClose: () => void;
  onPortMisSynced: (rawSnapshot: unknown, summaryText: string) => void;
  onRefreshWeather: () => Promise<void>;
  onImportVoyages: (records: VesselVoyageRecord[], mode: 'replace' | 'append', label: string) => void;
  weatherUpdatedAt: string;
  portMisUpdatedAt: string;
}

const MAPPING_LABELS: Array<{ key: keyof ColumnMapping; label: string; required?: boolean }> = [
  { key: 'prtAgNm', label: '항만명' },
  { key: 'clsgn', label: '호출부호', required: true },
  { key: 'vsslNm', label: '선명', required: true },
  { key: 'vsslKndNm', label: '선종' },
  { key: 'vsslGrtg', label: '총톤수(GT)' },
  { key: 'aprtfEtryptDt', label: '입항일시', required: true },
  { key: 'tkoffDt', label: '출항일시' },
  { key: 'berth', label: '선석/부두' },
  { key: 'cargoVolume', label: '물동량(R/T)' },
  { key: 'teu', label: 'TEU (보조)' },
  { key: 'primaryCargoItem', label: '화물품목' },
  { key: 'counterPort', label: '상대항' },
];

export function DataHubModal({
  open,
  onClose,
  onPortMisSynced,
  onRefreshWeather,
  onImportVoyages,
  weatherUpdatedAt,
  portMisUpdatedAt,
}: DataHubModalProps) {
  const [tab, setTab] = useState<'portmis' | 'upload'>('portmis');

  // Port-MIS live sync state (optional override key; falls back to server DATA_GO_KR_API_KEY)
  const [serviceKey, setServiceKey] = useState('');
  const [apiPort, setApiPort] = useState<'900' | '901' | 'BOTH'>('BOTH');
  const [apiStartDate, setApiStartDate] = useState('2026-12-01');
  const [apiEndDate, setApiEndDate] = useState('2026-12-30');
  const [apiLoading, setApiLoading] = useState(false);
  const [apiStatus, setApiStatus] = useState('');

  // Upload state
  const [preview, setPreview] = useState<ParsedSheetPreview | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [importMode, setImportMode] = useState<'replace' | 'append'>('append');
  const [uploadError, setUploadError] = useState('');

  if (!open) return null;

  const handleSyncPortMis = async () => {
    setApiLoading(true);
    setApiStatus('Port-MIS 최신 데이터 수집 및 무결성 검증 중...');
    try {
      const ports = apiPort === 'BOTH' ? ['900', '901'] : [apiPort];
      const res = await fetch('/api/sync/portmis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceKey: serviceKey.trim() || undefined,
          startDate: apiStartDate,
          endDate: apiEndDate,
          ports,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        aborted?: boolean;
        error?: string;
        fetchedCount?: number;
        totalVoyages?: number;
        snapshot?: unknown;
      };
      if (!res.ok || !json.ok) {
        if (json.aborted && json.snapshot) {
          onPortMisSynced(json.snapshot, `병합 중단(기존 데이터 유지): ${json.error || '무결성 검증 실패'}`);
        }
        throw new Error(json.error || `동기화 오류 (HTTP ${res.status})`);
      }
      onPortMisSynced(
        json.snapshot,
        `Port-MIS 최신 데이터 ${json.fetchedCount || 0}항차를 수집해 전체 ${json.totalVoyages || 0}항차로 갱신했습니다 (직전 백업 자동 보관).`,
      );
      setApiStatus(`동기화 완료! 최신 ${json.fetchedCount || 0}항차가 반영되었습니다.`);
    } catch (err) {
      setApiStatus(err instanceof Error ? err.message : 'Port-MIS 동기화 실패');
    } finally {
      setApiLoading(false);
    }
  };

  const handleSyncWeatherNow = async () => {
    setApiLoading(true);
    setApiStatus('제주 5개 해역 실시간 파고·풍속 갱신 중...');
    try {
      await onRefreshWeather();
      setApiStatus('제주 5개 해역 실시간 해양기상이 최신 상태로 갱신되었습니다.');
    } catch (err) {
      setApiStatus(err instanceof Error ? err.message : '해양기상 갱신 실패');
    } finally {
      setApiLoading(false);
    }
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setUploadError('');
    try {
      const parsed = await parseUploadedFile(file);
      setPreview(parsed);
      setMapping(parsed.suggestedMapping);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : '파일을 읽을 수 없습니다.');
    }
  };

  const handleApplyUpload = () => {
    if (!preview || !mapping) return;
    const mapped = mapRowsToVoyages(preview.rows, mapping);
    if (mapped.length === 0) {
      setUploadError('유효한 선박 행이 없습니다. 선명·호출부호 열을 확인해 주세요.');
      return;
    }
    onImportVoyages(mapped, importMode, `추가 업로드 파일 (${preview.fileName}, ${mapped.length}건)`);
    onClose();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="비상 동기화 및 업로드">
      <div className="modal-card">
        <div className="panel-header">
          <div>
            <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Database size={17} /> 비상 수동 동기화 · 엑셀 추가 분석
            </h2>
            <p className="panel-subtitle">
              GitHub Actions 30분 자동 동기화 장애 시 비상 수동 동기화 또는 엑셀 업로드를 사용합니다 (별도 로그인 불필요)
            </p>
          </div>
          <button type="button" className="btn btn-icon" onClick={onClose} aria-label="닫기">
            <X size={16} />
          </button>
        </div>

        <div className="nav-strip" style={{ borderTop: 'none', borderBottom: '1px solid var(--border-subtle)' }}>
          <button
            type="button"
            className={`nav-tab ${tab === 'portmis' ? 'active' : ''}`}
            onClick={() => setTab('portmis')}
          >
            <CloudDownload size={15} /> 비상 수동 동기화 (Port-MIS)
          </button>
          <button
            type="button"
            className={`nav-tab ${tab === 'upload' ? 'active' : ''}`}
            onClick={() => setTab('upload')}
          >
            <FileSpreadsheet size={15} /> 엑셀 / CSV 추가 업로드
          </button>
        </div>

        <div className="modal-body stack-lg">
          {tab === 'portmis' && (
            <div className="stack-lg">
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: '12.5px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                  <span>
                    <strong>해양기상 자동 갱신:</strong> 3시간 주기 자동 수집 (최근:{' '}
                    <span className="tabular">{weatherUpdatedAt.slice(0, 16).replace('T', ' ')}</span>)
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={handleSyncWeatherNow}
                    disabled={apiLoading}
                  >
                    <RefreshCw size={13} /> 기상 즉시 갱신
                  </button>
                </div>
                <div>
                  <strong>Port-MIS 최근 동기화:</strong>{' '}
                  <span className="tabular">{portMisUpdatedAt.slice(0, 16).replace('T', ' ')}</span>{' '}
                  (GitHub Actions 30분 주기 자동 동기화 · 병합 직전 backup_prev 1세대 자동 보관)
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <label className="filter-label" htmlFor="portmis-key-input">
                  공공데이터포털 인증키 (선택 입력 — 비워두면 Vercel 서버 환경변수 DATA_GO_KR_API_KEY 사용)
                </label>
                <input
                  id="portmis-key-input"
                  type="password"
                  className="input-control"
                  placeholder="비워두면 서버 환경변수 사용 · 직접 입력 시 저장 안 함"
                  value={serviceKey}
                  onChange={(e) => setServiceKey(e.target.value)}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '10px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label className="filter-label">대상 항만</label>
                  <select
                    className="select-control"
                    value={apiPort}
                    onChange={(e) => setApiPort(e.target.value as '900' | '901' | 'BOTH')}
                  >
                    <option value="BOTH">제주항(900) + 서귀포항(901)</option>
                    <option value="900">제주항(900)</option>
                    <option value="901">서귀포항(901)</option>
                  </select>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label className="filter-label">조회 시작일</label>
                  <input
                    type="date"
                    className="input-control"
                    value={apiStartDate}
                    onChange={(e) => setApiStartDate(e.target.value)}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label className="filter-label">조회 종료일</label>
                  <input
                    type="date"
                    className="input-control"
                    value={apiEndDate}
                    onChange={(e) => setApiEndDate(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleSyncPortMis}
                  disabled={apiLoading}
                >
                  <CloudDownload size={14} />{' '}
                  {apiLoading ? '수집 및 검증 중...' : 'Port-MIS 비상 수동 동기화 실행'}
                </button>
              </div>

              {apiStatus && (
                <p style={{ margin: 0, fontSize: '13px', fontWeight: 600, color: 'var(--brand-primary)' }}>
                  {apiStatus}
                </p>
              )}
            </div>
          )}

          {tab === 'upload' && (
            <div className="stack-lg">
              <div>
                <button type="button" className="btn btn-sm" onClick={downloadStandardTemplate}>
                  <FileSpreadsheet size={14} /> 표준 엑셀 양식 다운로드
                </button>
              </div>

              <label className="dropzone" htmlFor="vts-file-input">
                <Upload size={24} style={{ color: 'var(--brand-primary)', marginBottom: '6px' }} />
                <div style={{ fontWeight: 700, fontSize: '14px' }}>
                  Port-MIS 또는 관제 엑셀(.xlsx, .xls) / CSV 파일 선택
                </div>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
                  UTF-8 · EUC-KR 한글 인코딩 자동 감지 · 현재 화면 분석용으로 즉시 반영
                </div>
                <input
                  id="vts-file-input"
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  style={{ display: 'none' }}
                  onChange={(e) => handleFileChange(e.target.files?.[0])}
                />
              </label>

              {uploadError && (
                <p style={{ margin: 0, color: 'var(--alert-red)', fontSize: '13px', fontWeight: 600 }}>
                  {uploadError}
                </p>
              )}

              {preview && mapping && (
                <div className="stack-lg">
                  <div>
                    <strong>{preview.fileName}</strong>{' '}
                    <span className="badge badge-teal">{preview.encoding}</span>{' '}
                    <span className="badge badge-neutral">{preview.rows.length}행 인식</span>
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))',
                      gap: '10px',
                    }}
                  >
                    {MAPPING_LABELS.map(({ key, label, required }) => (
                      <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        <label className="filter-label">
                          {label} {required ? '*' : ''}
                        </label>
                        <select
                          className="select-control"
                          value={mapping[key]}
                          onChange={(e) =>
                            setMapping((prev) => (prev ? { ...prev, [key]: e.target.value } : prev))
                          }
                        >
                          <option value="">(사용 안 함)</option>
                          {preview.headers.map((h) => (
                            <option key={h} value={h}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <div className="segmented">
                      <button
                        type="button"
                        className={importMode === 'append' ? 'active' : ''}
                        onClick={() => setImportMode('append')}
                      >
                        기존 데이터에 합치기
                      </button>
                      <button
                        type="button"
                        className={importMode === 'replace' ? 'active' : ''}
                        onClick={() => setImportMode('replace')}
                      >
                        파일 데이터로 대체
                      </button>
                    </div>
                    <button type="button" className="btn btn-primary" onClick={handleApplyUpload}>
                      화면에 반영하기
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

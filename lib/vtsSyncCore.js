import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { XMLParser } from 'fast-xml-parser';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const xmlParser = new XMLParser({ ignoreAttributes: true, parseTagValue: false });

export const DEFAULT_REPO_OWNER = 'euncho1234';
export const DEFAULT_REPO_NAME = 'jeju-vts-monitor';
export const DEFAULT_DATA_BRANCH = 'data-live';

// Sync intervals strictly verified against official data.go.kr daily quotas:
// - Port-MIS CntlVssl2 (15006354): 10,000/day -> 30 min (48 runs/day)
// - KMA Warnings (15000415):       10,000/day -> 30 min (48 runs/day)
// - KOMSA Ferry Status (15142304): 100/day    -> 30 min (48 runs/day, 1 call/run = 48/day < 50%)
// - KHOA Tide/Current (15156018/24): 10,000/day -> 6 hours (4 runs/day)
// - Open-Meteo Live Sea Weather:   no key     -> 3 hours
export const PORTMIS_AUTO_SYNC_INTERVAL_MS = 30 * 60 * 1000;
export const KMA_SYNC_INTERVAL_MS = 30 * 60 * 1000;
export const KOMSA_FERRY_SYNC_INTERVAL_MS = 30 * 60 * 1000;
export const KHOA_TIDE_CURRENT_SYNC_INTERVAL_MS = 6 * 60 * 60 * 1000;
export const AUTO_WEATHER_INTERVAL_MS = 3 * 60 * 60 * 1000;

export const MAX_SYNC_LOGS = 40;
export const MAX_DAILY_OBSERVATIONS = 30;
export const MAX_PREDICTION_RECORDS = 60;

export const MERGE_GUARD_CRITERIA = [
  '필수 최상위 필드(voyages 배열, metadata, harborMonthly 배열, portMisUpdatedAt) 누락 시 병합 중단',
  '기존 항차 50건 이상 보유 상태에서 병합 후 항차 건수가 20% 초과 급감하거나 0건이면 병합 중단',
  '병합 후보 항차 중 선명(vsslNm) 또는 입항일시(aprtfEtryptDt) 누락 비율이 30% 초과 시 병합 중단',
  '기존 누적 물동량 100,000 R/T 이상 상태에서 병합 후 물동량이 30% 초과 급감 시 병합 중단',
];

export const DEFAULT_ALERT_THRESHOLDS = {
  berthOverlapMin: 15,
  simWindowMin: 90,
  simMinVessels: 3,
  simMinWithHazmat: 2,
  nightStartHour: 18,
  nightEndHour: 6,
  longStayHours: 120,
  largeCargoRt: 15000,
};

const JEJU_ZONES = [
  { code: '900', name: '제주북부(제주항)', lat: 33.53, lon: 126.54 },
  { code: '901', name: '제주남부(서귀포항)', lat: 33.23, lon: 126.56 },
  { code: '900-W', name: '제주서부(애월·한림)', lat: 33.42, lon: 126.25 },
  { code: '900-E', name: '제주동부(성산포)', lat: 33.47, lon: 126.94 },
  { code: '900-N', name: '제주북부 통과해역(추자도)', lat: 33.96, lon: 126.3 },
];

const JEJU_FERRY_KEYWORDS = [
  '제주',
  '서귀포',
  '추자',
  '우도',
  '마라',
  '가파',
  '성산',
  '모슬포',
  '화순',
  '한림',
  '애월',
];

export function resolveApiKeys(env = process.env) {
  const dataGoKr = (env.DATA_GO_KR_API_KEY || '').trim();
  const kma = (env.KMA_API_KEY || dataGoKr).trim();
  const komsa = (env.KOMSA_API_KEY || dataGoKr).trim();
  const khoa = (env.KHOA_API_KEY || dataGoKr).trim();
  return { dataGoKr, kma, komsa, khoa };
}

export function getLiveSnapshotRawUrl(env = process.env) {
  const explicit = (env.LIVE_SNAPSHOT_RAW_URL || '').trim();
  if (explicit) return explicit;
  const repo = (env.GITHUB_DATA_REPO || `${DEFAULT_REPO_OWNER}/${DEFAULT_REPO_NAME}`).trim();
  const branch = (env.GITHUB_DATA_BRANCH || DEFAULT_DATA_BRANCH).trim();
  return `https://raw.githubusercontent.com/${repo}/${branch}/liveSnapshot.json`;
}

export function getBackupSnapshotRawUrl(env = process.env) {
  const repo = (env.GITHUB_DATA_REPO || `${DEFAULT_REPO_OWNER}/${DEFAULT_REPO_NAME}`).trim();
  const branch = (env.GITHUB_DATA_BRANCH || DEFAULT_DATA_BRANCH).trim();
  return `https://raw.githubusercontent.com/${repo}/${branch}/backup_prev.json`;
}

function encodeServiceKey(rawKey) {
  return /%[0-9A-Fa-f]{2}/.test(rawKey) ? rawKey : encodeURIComponent(rawKey);
}

async function fetchWithRetry(url, options = {}, { timeoutMs = 20000, retries = 2 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status >= 500 && attempt < retries) {
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      }
    }
  }
  throw lastErr || new Error('외부 공공 API 요청 시간 초과');
}

function calcElapsedMin(iso) {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return null;
  return Math.max(0, Math.round((Date.now() - ms) / 60000));
}

export function buildHealthReport(snapshot, source, env = process.env) {
  const keys = resolveApiKeys(env);
  const s = ensureSnapshotDefaults(snapshot, env);
  const portMisLastSuccess = s.portMisAutoSync?.lastSuccessAt || s.portMisUpdatedAt || '';
  const vsslEtryndLastSuccess = s.vsslEtryndStatus?.lastSuccessAt || '';
  const kmaLastSuccess = s.kmaWarningStatus?.lastSuccessAt || '';
  const ferryLastSuccess = s.ferryStatus?.lastSuccessAt || '';
  const tideLastSuccess = s.tideCurrentStatus?.lastSuccessAt || '';
  const weatherLastSuccess = s.weatherUpdatedAt || '';

  return {
    ok: true,
    service: 'jeju-vts-vercel',
    runtime: 'vercel-serverless',
    dataSource: source,
    liveDataUrl: getLiveSnapshotRawUrl(env),
    updatedAt: s.updatedAt || null,
    voyageCount: s.voyages.length,
    voyagePeriod: s.metadata?.voyagePeriod || null,
    portMisAutoConfigured: Boolean(keys.dataGoKr),
    kmaConfigured: Boolean(keys.kma),
    komsaConfigured: Boolean(keys.komsa),
    khoaConfigured: Boolean(keys.khoa),
    serverPersistenceConfigured: Boolean((env.GITHUB_DATA_TOKEN || '').trim()),
    adminSecretConfigured: Boolean((env.ADMIN_ACTION_SECRET || '').trim()),
    sources: {
      portmis: {
        configured: Boolean(keys.dataGoKr) || Boolean(s.portMisAutoSync?.configured),
        linked: Boolean(s.portMisAutoSync?.lastSuccessAt),
        lastOk: Boolean(s.portMisAutoSync?.lastOk),
        lastAttemptAt: s.portMisAutoSync?.lastAttemptAt || null,
        lastSuccessAt: portMisLastSuccess || null,
        elapsedMinutes: calcElapsedMin(portMisLastSuccess),
        lastFetchedCount: s.portMisAutoSync?.lastFetchedCount || 0,
        lastError: s.portMisAutoSync?.lastError || '',
      },
      vssl_etrynd: {
        configured: Boolean(keys.dataGoKr) || Boolean(s.vsslEtryndStatus?.configured),
        linked: Boolean(s.vsslEtryndStatus?.linked),
        lastSuccessAt: vsslEtryndLastSuccess || null,
        elapsedMinutes: calcElapsedMin(vsslEtryndLastSuccess),
        fetchedCount: s.vsslEtryndStatus?.fetchedCount || 0,
        tomorrowCount: s.vsslEtryndStatus?.tomorrowCount || 0,
        lastError: s.vsslEtryndStatus?.errorMessage || '',
      },
      kma_warning: {
        configured: Boolean(keys.kma) || Boolean(s.kmaWarningStatus?.configured),
        linked: Boolean(s.kmaWarningStatus?.linked),
        state: s.kmaWarningStatus?.state || '미연동',
        lastSuccessAt: kmaLastSuccess || null,
        elapsedMinutes: calcElapsedMin(kmaLastSuccess),
        activeCount: s.kmaWarningStatus?.activeWarnings?.length || 0,
        preliminaryCount: s.kmaWarningStatus?.preliminaryWarnings?.length || 0,
        summary: s.kmaWarningStatus?.rawSummary || '',
        lastError: s.kmaWarningStatus?.errorMessage || '',
      },
      komsa_ferry: {
        configured: Boolean(keys.komsa) || Boolean(s.ferryStatus?.configured),
        linked: Boolean(s.ferryStatus?.linked),
        lastSuccessAt: ferryLastSuccess || null,
        elapsedMinutes: calcElapsedMin(ferryLastSuccess),
        itemCount: s.ferryStatus?.items?.length || 0,
        disruptedCount: (s.ferryStatus?.items || []).filter((f) => f.isDisrupted).length,
        lastError: s.ferryStatus?.errorMessage || '',
      },
      khoa_tide_current: {
        configured: Boolean(keys.khoa) || Boolean(s.tideCurrentStatus?.configured),
        linked: Boolean(s.tideCurrentStatus?.linked),
        lastSuccessAt: tideLastSuccess || null,
        elapsedMinutes: calcElapsedMin(tideLastSuccess),
        tideCount: s.tideCurrentStatus?.tides?.length || 0,
        currentCount: s.tideCurrentStatus?.currents?.length || 0,
        lastError: s.tideCurrentStatus?.errorMessage || '',
      },
      weather: {
        configured: true,
        linked: s.liveSeaConditions.length > 0,
        lastSuccessAt: weatherLastSuccess || null,
        elapsedMinutes: calcElapsedMin(weatherLastSuccess),
        zoneCount: s.liveSeaConditions.length,
      },
    },
    dailyObservationToday: s.dailyObservationLogs?.[0] || null,
  };
}

export function getKstDateString(offsetDays = 0) {
  const kst = new Date(Date.now() + 9 * 60 * 60 * 1000 + offsetDays * 86400000);
  return kst.toISOString().slice(0, 10);
}

function asArray(v) {
  if (!v) return [];
  return Array.isArray(v) ? v : [v];
}

export function defaultPortMisAutoSync(configured = false) {
  return {
    configured,
    intervalMinutes: Math.round(PORTMIS_AUTO_SYNC_INTERVAL_MS / 60000),
    lastAttemptAt: '',
    lastSuccessAt: '',
    lastOk: false,
    lastFetchedCount: 0,
    lastError: configured ? '' : '서버 환경변수 DATA_GO_KR_API_KEY 미설정 (자동 동기화 대기)',
  };
}

export function defaultVsslEtryndStatus(configured = false) {
  return {
    configured,
    linked: false,
    updatedAt: '',
    lastSuccessAt: '',
    fetchedCount: 0,
    tomorrowCount: 0,
    errorMessage: configured
      ? ''
      : '환경변수 DATA_GO_KR_API_KEY 미설정 — 공공데이터포털 15006353 활용신청 필요',
  };
}

export function defaultKmaWarningStatus(configured = false) {
  return {
    configured,
    linked: false,
    updatedAt: '',
    lastSuccessAt: '',
    errorMessage: configured ? '' : '환경변수 DATA_GO_KR_API_KEY(또는 KMA_API_KEY) 미설정',
    state: '미연동',
    activeWarnings: [],
    preliminaryWarnings: [],
    latestReleaseTitle: '',
    effectiveTimeText: '미확인',
    expectedReleaseText: '미확인',
    rawSummary: '',
  };
}

export function defaultFerryStatus(configured = false) {
  return {
    configured,
    linked: false,
    updatedAt: '',
    lastSuccessAt: '',
    errorMessage: configured
      ? ''
      : '환경변수 KOMSA_API_KEY(또는 DATA_GO_KR_API_KEY) 미설정 — 공공데이터포털 15142304 활용신청 필요',
    items: [],
  };
}

export function defaultTideCurrentStatus(configured = false) {
  return {
    configured,
    linked: false,
    updatedAt: '',
    lastSuccessAt: '',
    errorMessage: configured
      ? ''
      : '환경변수 KHOA_API_KEY(또는 DATA_GO_KR_API_KEY) 미설정 — 공공데이터포털 15156018·15156024 활용신청 필요',
    tides: [],
    currents: [],
  };
}

export function ensureSnapshotDefaults(raw, env = process.env) {
  const keys = resolveApiKeys(env);
  const nowIso = new Date().toISOString();
  const base = raw && typeof raw === 'object' ? raw : {};
  return {
    metadata: base.metadata || {
      fetchedAt: nowIso,
      voyagePeriod: { start: '', end: '' },
      monthlyPeriod: { start: '', end: '' },
      sources: [],
      note: '해양수산부 Port-MIS 및 공공데이터 실데이터 기반',
    },
    voyages: Array.isArray(base.voyages) ? base.voyages : [],
    harborMonthly: Array.isArray(base.harborMonthly) ? base.harborMonthly : [],
    cargoMonthly: Array.isArray(base.cargoMonthly) ? base.cargoMonthly : [],
    weatherDaily: Array.isArray(base.weatherDaily) ? base.weatherDaily : [],
    weatherForecastDaily: Array.isArray(base.weatherForecastDaily)
      ? base.weatherForecastDaily
      : [],
    liveSeaConditions: Array.isArray(base.liveSeaConditions) ? base.liveSeaConditions : [],
    weatherUpdatedAt: base.weatherUpdatedAt || base.metadata?.fetchedAt || nowIso,
    portMisUpdatedAt: base.portMisUpdatedAt || base.metadata?.fetchedAt || nowIso,
    autoSyncIntervalHours: Number(base.autoSyncIntervalHours || 3),
    portMisAutoSync: {
      ...defaultPortMisAutoSync(Boolean(keys.dataGoKr)),
      ...(base.portMisAutoSync || {}),
      configured: Boolean(keys.dataGoKr) || Boolean(base.portMisAutoSync?.lastSuccessAt),
    },
    vsslEtryndStatus: {
      ...defaultVsslEtryndStatus(Boolean(keys.dataGoKr)),
      ...(base.vsslEtryndStatus || {}),
      configured: Boolean(keys.dataGoKr) || Boolean(base.vsslEtryndStatus?.linked),
    },
    kmaWarningStatus: {
      ...defaultKmaWarningStatus(Boolean(keys.kma)),
      ...(base.kmaWarningStatus || {}),
      configured: Boolean(keys.kma) || Boolean(base.kmaWarningStatus?.linked),
    },
    ferryStatus: {
      ...defaultFerryStatus(Boolean(keys.komsa)),
      ...(base.ferryStatus || {}),
      configured: Boolean(keys.komsa) || Boolean(base.ferryStatus?.linked),
    },
    tideCurrentStatus: {
      ...defaultTideCurrentStatus(Boolean(keys.khoa)),
      ...(base.tideCurrentStatus || {}),
      configured: Boolean(keys.khoa) || Boolean(base.tideCurrentStatus?.linked),
    },
    syncLogs: Array.isArray(base.syncLogs) ? base.syncLogs.slice(0, MAX_SYNC_LOGS) : [],
    dailyObservationLogs: Array.isArray(base.dailyObservationLogs)
      ? base.dailyObservationLogs.slice(0, MAX_DAILY_OBSERVATIONS)
      : [],
    backupMeta: base.backupMeta || {
      exists: false,
      createdAt: '',
      voyageCount: 0,
      portMisUpdatedAt: '',
      reason: '초기 백업 대기 중',
    },
    mergeGuardStatus: base.mergeGuardStatus || {
      status: 'ok',
      checkedAt: '',
      reason: '정상 (비정상 병합 차단 이력 없음)',
      prevCount: 0,
      candidateCount: 0,
      criteria: MERGE_GUARD_CRITERIA,
    },
    approvedThresholds: {
      ...DEFAULT_ALERT_THRESHOLDS,
      ...(base.approvedThresholds || {}),
    },
    thresholdHistory: Array.isArray(base.thresholdHistory) ? base.thresholdHistory.slice(0, 30) : [],
    alertFeedbackRecords: Array.isArray(base.alertFeedbackRecords)
      ? base.alertFeedbackRecords.slice(0, 500)
      : [],
    predictionRecords: Array.isArray(base.predictionRecords)
      ? base.predictionRecords.slice(0, MAX_PREDICTION_RECORDS)
      : [],
    savedReports:
      base.savedReports && typeof base.savedReports === 'object' ? base.savedReports : {},
    updatedAt: base.updatedAt || nowIso,
  };
}

export function readSeedSnapshot(env = process.env) {
  const candidates = [
    path.join(ROOT_DIR, 'data', 'realJejuSnapshot.json'),
    path.join(process.cwd(), 'data', 'realJejuSnapshot.json'),
    path.join(ROOT_DIR, 'src', 'data', 'realJejuSnapshot.json'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
      return ensureSnapshotDefaults(raw, env);
    }
  }
  return ensureSnapshotDefaults({}, env);
}

export async function loadLatestSnapshot(env = process.env) {
  const localLivePath = (env.LOCAL_LIVE_SNAPSHOT_PATH || '').trim();
  if (localLivePath && fs.existsSync(localLivePath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(localLivePath, 'utf8'));
      return { snapshot: ensureSnapshotDefaults(raw, env), source: 'local-file' };
    } catch {
      // fall through
    }
  }

  const rawUrl = getLiveSnapshotRawUrl(env);
  if (rawUrl && env.DISABLE_REMOTE_SNAPSHOT_FETCH !== 'true') {
    try {
      const res = await fetch(`${rawUrl}?t=${Math.floor(Date.now() / 60000)}`, {
        headers: { 'User-Agent': 'JejuVTS-Vercel/3.0', Accept: 'application/json' },
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) {
        const raw = await res.json();
        return { snapshot: ensureSnapshotDefaults(raw, env), source: 'github-data-live' };
      }
    } catch {
      // Fall back cleanly to bundled official seed snapshot
    }
  }

  return { snapshot: readSeedSnapshot(env), source: 'bundled-seed' };
}

export async function loadBackupSnapshot(env = process.env) {
  const localBackupPath = (env.LOCAL_BACKUP_SNAPSHOT_PATH || '').trim();
  if (localBackupPath && fs.existsSync(localBackupPath)) {
    return JSON.parse(fs.readFileSync(localBackupPath, 'utf8'));
  }

  const backupUrl = getBackupSnapshotRawUrl(env);
  if (backupUrl && env.DISABLE_REMOTE_SNAPSHOT_FETCH !== 'true') {
    const res = await fetch(`${backupUrl}?t=${Date.now()}`, {
      headers: { 'User-Agent': 'JejuVTS-Vercel/3.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) return await res.json();
  }
  return null;
}

// ============================================================================
// GitHub data-live Branch Persistence (Free, Optional GITHUB_DATA_TOKEN)
// ============================================================================
export async function commitFileToDataBranch({ filePath, contentObj, message, env = process.env }) {
  const token = (env.GITHUB_DATA_TOKEN || '').trim();
  if (!token) {
    return { persisted: false, reason: 'GITHUB_DATA_TOKEN 미설정' };
  }
  const repo = (env.GITHUB_DATA_REPO || `${DEFAULT_REPO_OWNER}/${DEFAULT_REPO_NAME}`).trim();
  const branch = (env.GITHUB_DATA_BRANCH || DEFAULT_DATA_BRANCH).trim();
  const apiUrl = `https://api.github.com/repos/${repo}/contents/${filePath}`;

  let sha = undefined;
  const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'JejuVTS-Vercel/3.0',
    },
    signal: AbortSignal.timeout(8000),
  });
  if (getRes.ok) {
    const meta = await getRes.json();
    sha = meta.sha;
  }

  const encodedContent = Buffer.from(JSON.stringify(contentObj), 'utf8').toString('base64');
  const putRes = await fetch(apiUrl, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'JejuVTS-Vercel/3.0',
    },
    body: JSON.stringify({
      message,
      content: encodedContent,
      branch,
      ...(sha ? { sha } : {}),
    }),
    signal: AbortSignal.timeout(12000),
  });

  if (!putRes.ok) {
    const errText = await putRes.text();
    throw new Error(`data-live 저장 실패 (HTTP ${putRes.status}): ${errText.slice(0, 140)}`);
  }
  return { persisted: true, branch, filePath };
}

// ============================================================================
// Pre-Merge Validation Guard & 1-Generation Backup (Section 5)
// ============================================================================
export function validateMergedSnapshot(prevSnapshot, candidateSnapshot) {
  const checkedAt = new Date().toISOString();
  const prevVoyages = Array.isArray(prevSnapshot?.voyages) ? prevSnapshot.voyages : [];
  const nextVoyages = Array.isArray(candidateSnapshot?.voyages) ? candidateSnapshot.voyages : null;

  if (
    !candidateSnapshot ||
    !Array.isArray(nextVoyages) ||
    !candidateSnapshot.metadata ||
    !Array.isArray(candidateSnapshot.harborMonthly) ||
    !candidateSnapshot.portMisUpdatedAt
  ) {
    return {
      ok: false,
      status: 'aborted',
      checkedAt,
      prevCount: prevVoyages.length,
      candidateCount: Array.isArray(nextVoyages) ? nextVoyages.length : 0,
      reason: '필수 필드 누락(voyages/metadata/harborMonthly/portMisUpdatedAt)으로 병합 중단',
      criteria: MERGE_GUARD_CRITERIA,
    };
  }

  if (nextVoyages.length === 0) {
    return {
      ok: false,
      status: 'aborted',
      checkedAt,
      prevCount: prevVoyages.length,
      candidateCount: 0,
      reason: '병합 후보 항차가 0건으로 확인되어 기존 데이터를 유지하고 병합을 중단했습니다',
      criteria: MERGE_GUARD_CRITERIA,
    };
  }

  if (prevVoyages.length >= 50 && nextVoyages.length < Math.floor(prevVoyages.length * 0.8)) {
    return {
      ok: false,
      status: 'aborted',
      checkedAt,
      prevCount: prevVoyages.length,
      candidateCount: nextVoyages.length,
      reason: `항차 건수 급감 감지(기존 ${prevVoyages.length}건 → 후보 ${nextVoyages.length}건, 20% 초과 감소) — 병합 중단 및 기존 데이터 유지`,
      criteria: MERGE_GUARD_CRITERIA,
    };
  }

  const malformed = nextVoyages.filter((v) => !v?.vsslNm || !v?.aprtfEtryptDt).length;
  if (nextVoyages.length > 0 && malformed / nextVoyages.length > 0.3) {
    return {
      ok: false,
      status: 'aborted',
      checkedAt,
      prevCount: prevVoyages.length,
      candidateCount: nextVoyages.length,
      reason: `항차 필수 속성(선명·입항일시) 누락 비율 초과(${malformed}/${nextVoyages.length}건, 30% 초과) — 병합 중단`,
      criteria: MERGE_GUARD_CRITERIA,
    };
  }

  const prevTotalRt = prevVoyages.reduce((s, v) => s + Number(v.cargoVolume || 0), 0);
  const nextTotalRt = nextVoyages.reduce((s, v) => s + Number(v.cargoVolume || 0), 0);
  if (prevTotalRt >= 100000 && nextTotalRt < prevTotalRt * 0.7) {
    return {
      ok: false,
      status: 'aborted',
      checkedAt,
      prevCount: prevVoyages.length,
      candidateCount: nextVoyages.length,
      reason: `누적 물동량 급감 감지(기존 ${Math.round(prevTotalRt).toLocaleString()} → 후보 ${Math.round(nextTotalRt).toLocaleString()} R/T, 30% 초과 감소) — 병합 중단`,
      criteria: MERGE_GUARD_CRITERIA,
    };
  }

  return {
    ok: true,
    status: 'ok',
    checkedAt,
    prevCount: prevVoyages.length,
    candidateCount: nextVoyages.length,
    reason: `병합 검증 통과 (기존 ${prevVoyages.length}건 → 병합 ${nextVoyages.length}건)`,
    criteria: MERGE_GUARD_CRITERIA,
  };
}

export function createBackupPayload(snapshot, reason = '병합 직전 자동 1세대 백업') {
  const createdAt = new Date().toISOString();
  return {
    backupPayload: {
      ...snapshot,
      backupCreatedAt: createdAt,
      backupReason: reason,
    },
    backupMeta: {
      exists: true,
      createdAt,
      voyageCount: Array.isArray(snapshot.voyages) ? snapshot.voyages.length : 0,
      portMisUpdatedAt: snapshot.portMisUpdatedAt || '',
      reason,
    },
  };
}

// ============================================================================
// Sync Logs, Daily Observation Logs, & Prediction Accuracy Records
// ============================================================================
export function appendSyncLog(snapshot, entry) {
  const prev = Array.isArray(snapshot.syncLogs) ? snapshot.syncLogs : [];
  return [{ ...entry, time: entry.time || new Date().toISOString() }, ...prev].slice(
    0,
    MAX_SYNC_LOGS,
  );
}

function isHazmatKind(vsslKndNm) {
  const u = String(vsslKndNm || '').toUpperCase();
  return (
    u.includes('LPG') ||
    u.includes('LNG') ||
    u.includes('가스') ||
    u.includes('케미칼') ||
    u.includes('화학') ||
    u.includes('원유') ||
    u.includes('석유') ||
    u.includes('유조') ||
    u.includes('탱커')
  );
}

export function computeServerDailyAlertCounts(voyages, dateStr, thresholds = DEFAULT_ALERT_THRESHOLDS) {
  const th = { ...DEFAULT_ALERT_THRESHOLDS, ...(thresholds || {}) };
  const dayStart = new Date(`${dateStr}T00:00:00+09:00`).getTime();
  const dayEnd = new Date(`${dateStr}T23:59:59+09:00`).getTime();

  const active = [];
  const arrivals = [];
  let nightHazmat = 0;
  let anomaly = 0;

  for (const v of voyages || []) {
    const aMs = v.aprtfEtryptDt ? new Date(v.aprtfEtryptDt).getTime() : NaN;
    const dMs = v.tkoffDt ? new Date(v.tkoffDt).getTime() : NaN;
    const aDate = String(v.aprtfEtryptDt || '').slice(0, 10);
    const isDayActive =
      aDate === dateStr || (!Number.isNaN(aMs) && !Number.isNaN(dMs) && aMs <= dayEnd && dMs >= dayStart);
    if (!isDayActive) continue;

    const hz = isHazmatKind(v.vsslKndNm);
    if (
      !Number.isNaN(aMs) &&
      !Number.isNaN(dMs) &&
      dMs > aMs &&
      v.berth &&
      !String(v.berth).includes('정박지')
    ) {
      active.push({ v, aMs, dMs });
    }
    if (aDate === dateStr && !Number.isNaN(aMs)) {
      arrivals.push({ v, aMs, hz });
    }
    if (hz) {
      const ah = Number(String(v.aprtfEtryptDt || '').slice(11, 13));
      const dh = Number(String(v.tkoffDt || '').slice(11, 13));
      if (
        (aDate === dateStr && (ah >= th.nightStartHour || ah < th.nightEndHour)) ||
        (String(v.tkoffDt || '').slice(0, 10) === dateStr &&
          (dh >= th.nightStartHour || dh < th.nightEndHour))
      ) {
        nightHazmat++;
      }
    }
    const stayH =
      !Number.isNaN(aMs) && !Number.isNaN(dMs) && dMs > aMs ? (dMs - aMs) / 3600000 : null;
    if ((stayH !== null && stayH >= th.longStayHours) || Number(v.cargoVolume || 0) >= th.largeCargoRt) {
      anomaly++;
    }
  }

  let berthOverlap = 0;
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i];
      const b = active[j];
      if (a.v.prtAgNm !== b.v.prtAgNm || a.v.berth !== b.v.berth) continue;
      if (a.v.clsgn && a.v.clsgn === b.v.clsgn) continue;
      const ovMin = Math.round((Math.min(a.dMs, b.dMs) - Math.max(a.aMs, b.aMs)) / 60000);
      if (ovMin >= th.berthOverlapMin) berthOverlap++;
    }
  }

  let simultaneousEntry = 0;
  const byPort = new Map();
  for (const ar of arrivals) {
    const p = ar.v.prtAgNm || '제주';
    if (!byPort.has(p)) byPort.set(p, []);
    byPort.get(p).push(ar);
  }
  for (const list of byPort.values()) {
    list.sort((a, b) => a.aMs - b.aMs);
    let i = 0;
    while (i < list.length) {
      let j = i;
      while (j + 1 < list.length && (list[j + 1].aMs - list[i].aMs) / 60000 <= th.simWindowMin) j++;
      const cluster = list.slice(i, j + 1);
      const hzCount = cluster.filter((c) => c.hz).length;
      if (
        cluster.length >= th.simMinVessels ||
        (cluster.length >= th.simMinWithHazmat && hzCount >= 1)
      ) {
        simultaneousEntry++;
        i = j + 1;
      } else {
        i++;
      }
    }
  }

  return { berthOverlap, simultaneousEntry, nightHazmat, anomaly };
}

export function updateDailyObservationLogs(
  snapshot,
  { target, ok, ferryDisruptedCount, voyagesForAlerts, feedbackDelta },
) {
  const todayKst = getKstDateString(0);
  const nowIso = new Date().toISOString();
  const prevList = Array.isArray(snapshot.dailyObservationLogs)
    ? snapshot.dailyObservationLogs.map((row) => ({
        ...row,
        byTarget: { ...(row.byTarget || {}) },
      }))
    : [];

  let entry = prevList.find((r) => r.date === todayKst);
  if (!entry) {
    entry = {
      date: todayKst,
      syncSuccess: 0,
      syncFail: 0,
      byTarget: {
        portmis: { ok: 0, fail: 0 },
        kma_warning: { ok: 0, fail: 0 },
        komsa_ferry: { ok: 0, fail: 0 },
        khoa_tide_current: { ok: 0, fail: 0 },
        weather: { ok: 0, fail: 0 },
      },
      alertCounts: computeServerDailyAlertCounts(
        voyagesForAlerts || snapshot.voyages,
        todayKst,
        snapshot.approvedThresholds,
      ),
      ferryDisruptedCount: 0,
      feedbackUseful: 0,
      feedbackFalsePositive: 0,
      updatedAt: nowIso,
    };
    prevList.unshift(entry);
  }

  if (target) {
    if (!entry.byTarget[target]) entry.byTarget[target] = { ok: 0, fail: 0 };
    if (ok) {
      entry.syncSuccess += 1;
      entry.byTarget[target].ok += 1;
    } else {
      entry.syncFail += 1;
      entry.byTarget[target].fail += 1;
    }
  }
  if (typeof ferryDisruptedCount === 'number') {
    entry.ferryDisruptedCount = ferryDisruptedCount;
  }
  if (voyagesForAlerts) {
    entry.alertCounts = computeServerDailyAlertCounts(
      voyagesForAlerts,
      todayKst,
      snapshot.approvedThresholds,
    );
  }
  if (feedbackDelta) {
    entry.feedbackUseful = Math.max(0, (entry.feedbackUseful || 0) + (feedbackDelta.useful || 0));
    entry.feedbackFalsePositive = Math.max(
      0,
      (entry.feedbackFalsePositive || 0) + (feedbackDelta.falsePositive || 0),
    );
  }
  entry.updatedAt = nowIso;

  return prevList
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, MAX_DAILY_OBSERVATIONS);
}

// ============================================================================
// Prediction Accuracy Recording & Verification (Section 7)
// ============================================================================
export function updatePredictionRecords(snapshot) {
  const todayKst = getKstDateString(0);
  const nowIso = new Date().toISOString();
  const voyages = Array.isArray(snapshot.voyages) ? snapshot.voyages : [];
  const records = Array.isArray(snapshot.predictionRecords)
    ? snapshot.predictionRecords.map((r) => ({ ...r }))
    : [];

  // 1) Verify past pending predictions against actual Port-MIS arrivals
  const byDate = new Map();
  for (const v of voyages) {
    const dt = String(v.aprtfEtryptDt || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) continue;
    if (!byDate.has(dt)) byDate.set(dt, []);
    byDate.get(dt).push(v);
  }

  for (const rec of records) {
    if (rec.status === 'verified') continue;
    if (rec.targetDate >= todayKst) continue;
    const actualList = byDate.get(rec.targetDate) || [];
    if (actualList.length === 0) continue;

    const actualCalls = actualList.length;
    const hourCounts = Array(24).fill(0);
    for (const v of actualList) {
      const h = Number(String(v.aprtfEtryptDt || '').slice(11, 13));
      if (Number.isFinite(h) && h >= 0 && h < 24) hourCounts[h] += 1;
    }
    let actualPeakHour = 0;
    for (let h = 1; h < 24; h++) {
      if (hourCounts[h] > hourCounts[actualPeakHour]) actualPeakHour = h;
    }

    let hit = false;
    if (rec.type === 'post_storm_surge') {
      const low = Number(rec.predictedMin || 1);
      const high = Number(rec.predictedMax || low + 3);
      hit = actualCalls >= low && actualCalls <= high + 2;
    } else if (rec.type === 'congestion_peak') {
      const diff = Math.abs(actualPeakHour - Number(rec.predictedPeakHour ?? -99));
      hit = diff <= 2 || diff >= 22;
    }

    rec.status = 'verified';
    rec.actualCalls = actualCalls;
    rec.actualPeakHour = actualPeakHour;
    rec.hit = hit;
    rec.verifiedAt = nowIso;
  }

  // 2) Record today's weekday×hour congestion peak prediction once per date
  const congId = `pred-cong-${todayKst}`;
  if (!records.some((r) => r.id === congId) && voyages.length >= 20) {
    const todayDow = new Date(`${todayKst}T12:00:00+09:00`).getDay();
    const hourCounts = Array(24).fill(0);
    let dowSampleDays = new Set();
    for (const v of voyages) {
      const dt = String(v.aprtfEtryptDt || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dt) || dt >= todayKst) continue;
      const d = new Date(`${dt}T12:00:00+09:00`).getDay();
      if (d !== todayDow) continue;
      dowSampleDays.add(dt);
      const h = Number(String(v.aprtfEtryptDt || '').slice(11, 13));
      if (Number.isFinite(h) && h >= 0 && h < 24) hourCounts[h] += 1;
    }
    let peakH = 0;
    for (let h = 1; h < 24; h++) {
      if (hourCounts[h] > hourCounts[peakH]) peakH = h;
    }
    if (dowSampleDays.size >= 2 && hourCounts[peakH] > 0) {
      const avgCalls = Math.max(
        1,
        Math.round(
          (voyages.filter((v) => String(v.aprtfEtryptDt || '').slice(0, 10) < todayKst).length /
            Math.max(1, byDate.size)) *
            10,
        ) / 10,
      );
      records.unshift({
        id: congId,
        createdAt: nowIso,
        targetDate: todayKst,
        type: 'congestion_peak',
        predictedSummary: `${String(peakH).padStart(2, '0')}시 전후(±2시간) 혼잡 피크 예상 (평시 일평균 ${avgCalls}척)`,
        predictedMin: Math.max(1, Math.floor(avgCalls)),
        predictedMax: Math.ceil(avgCalls * 1.3),
        predictedPeakHour: peakH,
        basis: `과거 동일 요일 ${dowSampleDays.size}일 실데이터 집계 (${String(peakH).padStart(2, '0')}시 누적 ${hourCounts[peakH]}척)`,
        status: 'pending',
        actualCalls: null,
        actualPeakHour: null,
        hit: null,
        verifiedAt: '',
      });
    }
  }

  // 3) Record post-storm surge prediction if KMA warning is active/preliminary OR live sea wave >= 2.0m
  const kmaState = snapshot.kmaWarningStatus?.state;
  const maxLiveWave = (snapshot.liveSeaConditions || []).reduce(
    (m, z) => Math.max(m, Number(z.waveHeight || 0)),
    0,
  );
  const surgeTriggered =
    kmaState === '발효' || kmaState === '예비특보' || maxLiveWave >= 2.0;

  if (surgeTriggered && voyages.length >= 20) {
    const tomorrowKst = getKstDateString(1);
    const surgeId = `pred-surge-${tomorrowKst}`;
    if (!records.some((r) => r.id === surgeId)) {
      const avgDaily = voyages.length / Math.max(1, byDate.size);
      const estLow = Math.max(2, Math.floor(avgDaily * 1.15));
      const estHigh = Math.max(estLow + 2, Math.ceil(avgDaily * 1.55));
      records.unshift({
        id: surgeId,
        createdAt: nowIso,
        targetDate: tomorrowKst,
        type: 'post_storm_surge',
        predictedSummary: `악기상·특보 해제 직후 ${tomorrowKst} 일 ${estLow}~${estHigh}척 집중 입항 추정`,
        predictedMin: estLow,
        predictedMax: estHigh,
        predictedPeakHour: null,
        basis: `기상특보(${kmaState || '미연동'}) · 실시간 최대파고 ${maxLiveWave}m · 과거 일평균 ${avgDaily.toFixed(1)}척 기준`,
        status: 'pending',
        actualCalls: null,
        actualPeakHour: null,
        hit: null,
        verifiedAt: '',
      });
    }
  }

  return records
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, MAX_PREDICTION_RECORDS);
}

// ============================================================================
// Anonymous Anti-Inflation Feedback & Manual Admin Threshold Approval
// ============================================================================
export function applyAnonymousFeedback(snapshot, { clientId, alertId, dutyDate, category, verdict, headline }) {
  if (!clientId || !alertId || !dutyDate || !category) {
    throw new Error('피드백 필수 항목이 누락되었습니다.');
  }
  if (verdict !== 'useful' && verdict !== 'false_positive') {
    throw new Error('피드백 유형은 useful 또는 false_positive여야 합니다.');
  }

  const voteHash = crypto
    .createHash('sha256')
    .update(`${String(clientId)}::${String(dutyDate)}::${String(alertId)}`)
    .digest('hex')
    .slice(0, 24);

  const records = Array.isArray(snapshot.alertFeedbackRecords)
    ? snapshot.alertFeedbackRecords.map((r) => ({ ...r }))
    : [];

  const existingIdx = records.findIndex((r) => r.voteHash === voteHash);
  let deltaUseful = 0;
  let deltaFp = 0;
  let action = 'created';

  if (existingIdx >= 0) {
    const prev = records[existingIdx];
    if (prev.verdict === verdict) {
      action = 'unchanged';
    } else {
      if (prev.verdict === 'useful') deltaUseful -= 1;
      else deltaFp -= 1;
      if (verdict === 'useful') deltaUseful += 1;
      else deltaFp += 1;
      records[existingIdx] = {
        ...prev,
        verdict,
        headline: String(headline || prev.headline || '').slice(0, 240),
        updatedAt: new Date().toISOString(),
      };
      action = 'updated';
    }
  } else {
    if (verdict === 'useful') deltaUseful += 1;
    else deltaFp += 1;
    records.unshift({
      voteHash,
      alertId: String(alertId).slice(0, 140),
      dutyDate: String(dutyDate).slice(0, 16),
      category: String(category).slice(0, 40),
      verdict,
      headline: String(headline || '').slice(0, 240),
      updatedAt: new Date().toISOString(),
    });
  }

  const dailyObservationLogs =
    deltaUseful !== 0 || deltaFp !== 0
      ? updateDailyObservationLogs(snapshot, {
          feedbackDelta: { useful: deltaUseful, falsePositive: deltaFp },
        })
      : snapshot.dailyObservationLogs;

  return {
    action,
    snapshot: {
      ...snapshot,
      alertFeedbackRecords: records.slice(0, 500),
      dailyObservationLogs,
      updatedAt: new Date().toISOString(),
    },
  };
}

export function approveThresholdChange(snapshot, { key, newValue, reason, approverNote }) {
  if (!(key in DEFAULT_ALERT_THRESHOLDS)) {
    throw new Error(`허용되지 않은 임계값 항목입니다: ${key}`);
  }
  const numVal = Number(newValue);
  if (!Number.isFinite(numVal) || numVal <= 0) {
    throw new Error('임계값은 0보다 큰 숫자여야 합니다.');
  }

  const prevThresholds = {
    ...DEFAULT_ALERT_THRESHOLDS,
    ...(snapshot.approvedThresholds || {}),
  };
  const oldValue = prevThresholds[key];
  const approvedThresholds = { ...prevThresholds, [key]: numVal };
  const nowIso = new Date().toISOString();

  const historyEntry = {
    id: `th-${Date.now()}`,
    approvedAt: nowIso,
    key,
    oldValue,
    newValue: numVal,
    reason: String(reason || '관리자 수동 승인 적용').slice(0, 240),
    approverNote: String(approverNote || '관리자 승인').slice(0, 120),
  };

  return {
    ...snapshot,
    approvedThresholds,
    thresholdHistory: [historyEntry, ...(snapshot.thresholdHistory || [])].slice(0, 30),
    updatedAt: nowIso,
  };
}

// ============================================================================
// Voyage Normalization & Deduplication
// ============================================================================
function compactVoyage(v) {
  return {
    prtAgCd: v.prtAgCd || '',
    prtAgNm: v.prtAgNm || '',
    etryptYear: v.etryptYear || '',
    etryptCo: v.etryptCo || '',
    clsgn: v.clsgn || '',
    vsslKndCd: v.vsslKndCd || '',
    vsslKndNm: v.vsslKndNm || '',
    vsslNm: v.vsslNm || '',
    vsslGrtg: Number(v.vsslGrtg) || 0,
    vsslNltyNm: v.vsslNltyNm || '',
    aprtfEtryptDt: v.aprtfEtryptDt || '',
    tkoffDt: v.tkoffDt || '',
    harborEntrpsNm: v.harborEntrpsNm || '',
    berth: v.berth || '',
    cargoVolume: Number(v.cargoVolume) || 0,
    primaryCargoItem: v.primaryCargoItem || '',
    counterPort: v.counterPort || '',
    cargoRecords: Array.isArray(v.cargoRecords)
      ? v.cargoRecords.slice(0, 6).map((c) => ({
          tkinTkoutNm: c.tkinTkoutNm || '',
          frghtPrdlstNm: c.frghtPrdlstNm || '',
          lduldPrtNm: c.lduldPrtNm || '',
          cychgTon: Number(c.cychgTon) || 0,
        }))
      : [],
  };
}

function buildVoyageDedupeKey(v) {
  if (v.etryptYear && v.etryptCo && v.clsgn) {
    return `${v.prtAgCd || '900'}-${v.etryptYear}-${v.etryptCo}-${v.clsgn}`;
  }
  return `${v.prtAgCd || '900'}-${(v.aprtfEtryptDt || '').slice(0, 16)}-${v.clsgn || v.vsslNm}`;
}

export function mergeVoyagesDeduplicated(existingVoyages, fetchedVoyages) {
  const mergedMap = new Map();
  for (const v of existingVoyages) {
    mergedMap.set(buildVoyageDedupeKey(v), v);
  }
  let addedOrUpdated = 0;
  for (const fresh of fetchedVoyages) {
    const key = buildVoyageDedupeKey(fresh);
    const prev = mergedMap.get(key);
    if (prev) {
      mergedMap.set(key, {
        ...prev,
        ...fresh,
        berth: fresh.berth || prev.berth || '',
        tkoffDt: fresh.tkoffDt || prev.tkoffDt || '',
        cargoVolume: fresh.cargoVolume > 0 ? fresh.cargoVolume : prev.cargoVolume || 0,
        primaryCargoItem: fresh.primaryCargoItem || prev.primaryCargoItem || '',
        counterPort: fresh.counterPort || prev.counterPort || '',
        cargoRecords:
          Array.isArray(fresh.cargoRecords) && fresh.cargoRecords.length > 0
            ? fresh.cargoRecords
            : prev.cargoRecords || [],
      });
    } else {
      mergedMap.set(key, fresh);
    }
    addedOrUpdated++;
  }
  const merged = Array.from(mergedMap.values())
    .map(compactVoyage)
    .sort((a, b) => (b.aprtfEtryptDt || '').localeCompare(a.aprtfEtryptDt || ''));
  return { merged, addedOrUpdated };
}

export function mergePreReportedDeclarations(existingVoyages, declVoyages, tomorrowKst) {
  const mergedMap = new Map();
  const futureVesselTimeToKey = new Map();
  for (const v of existingVoyages) {
    const key = buildVoyageDedupeKey(v);
    const vDate = String(v.aprtfEtryptDt || '').slice(0, 10);
    if (tomorrowKst && vDate >= tomorrowKst && (v.clsgn || v.vsslNm)) {
      const vtKey = `${v.prtAgCd || '900'}-${v.clsgn || v.vsslNm}-${String(v.aprtfEtryptDt || '').slice(0, 16)}`;
      const prevKey = futureVesselTimeToKey.get(vtKey);
      if (prevKey && prevKey !== key) {
        const prevObj = mergedMap.get(prevKey);
        if (String(v.etryptCo || '') >= String(prevObj?.etryptCo || '')) {
          mergedMap.delete(prevKey);
        } else {
          continue;
        }
      }
      futureVesselTimeToKey.set(vtKey, key);
    }
    mergedMap.set(key, v);
  }
  let addedOrUpdated = 0;
  for (const decl of declVoyages) {
    if (!decl?.vsslNm || !decl?.aprtfEtryptDt) continue;
    const key = buildVoyageDedupeKey(decl);
    const declDate = String(decl.aprtfEtryptDt || '').slice(0, 10);
    if (tomorrowKst && declDate >= tomorrowKst && (decl.clsgn || decl.vsslNm)) {
      const vtKey = `${decl.prtAgCd || '900'}-${decl.clsgn || decl.vsslNm}-${String(decl.aprtfEtryptDt || '').slice(0, 16)}`;
      const existingVtKey = futureVesselTimeToKey.get(vtKey);
      if (existingVtKey && existingVtKey !== key) {
        const prevObj = mergedMap.get(existingVtKey);
        if (String(decl.etryptCo || '') >= String(prevObj?.etryptCo || '')) {
          mergedMap.delete(existingVtKey);
          futureVesselTimeToKey.set(vtKey, key);
        } else {
          continue;
        }
      } else {
        futureVesselTimeToKey.set(vtKey, key);
      }
    }
    const prev = mergedMap.get(key);
    if (!prev) {
      mergedMap.set(key, decl);
      addedOrUpdated++;
    } else if (tomorrowKst && declDate >= tomorrowKst) {
      // Future pre-report: keep fresher ETA/berth while preserving non-empty cargo/berth info
      mergedMap.set(key, {
        ...prev,
        ...decl,
        berth: decl.berth || prev.berth || '',
        tkoffDt: decl.tkoffDt || prev.tkoffDt || '',
        harborEntrpsNm:
          decl.harborEntrpsNm && decl.harborEntrpsNm !== '미기재'
            ? decl.harborEntrpsNm
            : prev.harborEntrpsNm || '미기재',
        cargoVolume: prev.cargoVolume > 0 ? prev.cargoVolume : decl.cargoVolume || 0,
        primaryCargoItem: prev.primaryCargoItem || decl.primaryCargoItem || '',
        counterPort: prev.counterPort || decl.counterPort || '',
        cargoRecords:
          Array.isArray(prev.cargoRecords) && prev.cargoRecords.length > 0
            ? prev.cargoRecords
            : decl.cargoRecords || [],
      });
      addedOrUpdated++;
    } else {
      // Already in CntlVssl2 (today/past): only backfill empty fields, never overwrite actual control times
      const patched = {
        ...prev,
        berth: prev.berth || decl.berth || '',
        tkoffDt: prev.tkoffDt || decl.tkoffDt || '',
        cargoVolume: prev.cargoVolume > 0 ? prev.cargoVolume : decl.cargoVolume || 0,
        counterPort: prev.counterPort || decl.counterPort || '',
      };
      if (
        patched.berth !== prev.berth ||
        patched.tkoffDt !== prev.tkoffDt ||
        patched.cargoVolume !== prev.cargoVolume ||
        patched.counterPort !== prev.counterPort
      ) {
        mergedMap.set(key, patched);
        addedOrUpdated++;
      }
    }
  }
  const merged = Array.from(mergedMap.values())
    .map(compactVoyage)
    .sort((a, b) => (b.aprtfEtryptDt || '').localeCompare(a.aprtfEtryptDt || ''));
  return { merged, addedOrUpdated };
}

// ============================================================================
// Official External API Fetchers
// ============================================================================
export async function fetchLiveJejuSea() {
  const settled = await Promise.allSettled(
    JEJU_ZONES.map(async (z) => {
      const [mRes, wRes] = await Promise.all([
        fetch(
          `https://marine-api.open-meteo.com/v1/marine?latitude=${z.lat}&longitude=${z.lon}&current=wave_height&daily=wave_height_max&timezone=Asia%2FSeoul&forecast_days=3`,
          { signal: AbortSignal.timeout(15000) },
        ),
        fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${z.lat}&longitude=${z.lon}&current=wind_speed_10m,wind_gusts_10m&daily=wind_speed_10m_max,wind_gusts_10m_max&wind_speed_unit=ms&timezone=Asia%2FSeoul&forecast_days=3`,
          { signal: AbortSignal.timeout(15000) },
        ),
      ]);
      const m = mRes.ok ? await mRes.json() : {};
      const w = wRes.ok ? await wRes.json() : {};

      const dailyTimes = Array.isArray(m?.daily?.time)
        ? m.daily.time
        : Array.isArray(w?.daily?.time)
          ? w.daily.time
          : [];
      const dailyForecasts = dailyTimes.map((date, idx) => ({
        date,
        zoneId: z.code,
        zoneName: z.name,
        waveHeightMax: Number((m?.daily?.wave_height_max?.[idx] ?? 0).toFixed(2)),
        windSpeedMax: Number((w?.daily?.wind_speed_10m_max?.[idx] ?? 0).toFixed(1)),
        windGustsMax: Number((w?.daily?.wind_gusts_10m_max?.[idx] ?? 0).toFixed(1)),
      }));

      return {
        current: {
          zoneId: z.code,
          zoneName: z.name,
          time: m?.current?.time || w?.current?.time || new Date().toISOString(),
          waveHeight: Number((m?.current?.wave_height ?? 0).toFixed(2)),
          windSpeed: Number((w?.current?.wind_speed_10m ?? 0).toFixed(1)),
          windGusts: Number((w?.current?.wind_gusts_10m ?? 0).toFixed(1)),
        },
        dailyForecasts,
      };
    }),
  );
  const okResults = settled.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  if (okResults.length === 0) {
    throw new Error('제주 5개 해역 Open-Meteo 응답 시간 초과');
  }
  return {
    liveSeaConditions: okResults.map((r) => r.current),
    weatherForecastDaily: okResults.flatMap((r) => r.dailyForecasts),
  };
}

export async function fetchPortMisLiveRange(serviceKey, prtAgCd, startDate, endDate, maxEnrich = 25) {
  const encodedKey = encodeServiceKey(serviceKey);
  const sde = startDate.replaceAll('-', '');
  const ede = endDate.replaceAll('-', '');
  const all = [];
  let page = 1;

  while (page <= 6) {
    const url = `https://apis.data.go.kr/1192000/CntlVssl2/Info?serviceKey=${encodedKey}&pageNo=${page}&numOfRows=50&prtAgCd=${prtAgCd}&sde=${sde}&ede=${ede}`;
    const res = await fetchWithRetry(
      url,
      { headers: { 'User-Agent': 'JejuVTS-Server/3.0' } },
      { timeoutMs: 20000, retries: 2 },
    );
    if (!res.ok) throw new Error(`Port-MIS API 응답 오류 (HTTP ${res.status})`);
    const parsed = xmlParser.parse(await res.text());
    const header = parsed?.response?.header;
    if (header?.resultCode && String(header.resultCode) !== '00') {
      throw new Error(`Port-MIS 오류 (${header.resultCode}): ${header.resultMsg || ''}`);
    }
    const body = parsed?.response?.body;
    const totalCount = Number(body?.totalCount || 0);
    const items = asArray(body?.items?.item);

    for (const it of items) {
      const details = asArray(it?.details?.detail);
      const firstBerth = details.find((d) => d?.fcltyNm)?.fcltyNm || '';
      all.push({
        prtAgCd: String(it.prtAgCd || prtAgCd).trim(),
        prtAgNm: String(it.prtAgNm || '').trim(),
        etryptYear: String(it.etryptYear || '').trim(),
        etryptCo: String(it.etryptCo || '').trim(),
        clsgn: String(it.clsgn || '').trim(),
        vsslKndCd: String(it.vsslKndCd || '').trim(),
        vsslKndNm: String(it.vsslKndNm || '미기재').trim(),
        vsslNm: String(it.vsslNm || it.clsgn || '미상선박').trim(),
        vsslGrtg: Number(it.vsslGrtg || 0),
        vsslNltyNm: String(it.vsslNltyNm || '미기재').trim(),
        aprtfEtryptDt: String(it.aprtfEtryptDt || '').trim(),
        tkoffDt: String(it.tkoffDt || '').trim(),
        harborEntrpsNm: String(it.harborEntrpsNm || '미기재').trim(),
        berth: String(firstBerth).trim(),
        cargoVolume: 0,
        primaryCargoItem: '',
        counterPort: '',
        cargoRecords: [],
      });
    }
    if (all.length >= totalCount || items.length === 0) break;
    page++;
  }

  const limit = Math.min(all.length, maxEnrich);
  for (let i = 0; i < limit; i++) {
    const v = all[i];
    if (!v.clsgn || !v.etryptYear || !v.etryptCo) continue;
    try {
      const q = new URLSearchParams({
        pageNo: '1',
        numOfRows: '20',
        prtAgCd: v.prtAgCd,
        etryptYear: v.etryptYear,
        etryptCo: v.etryptCo,
        clsgn: v.clsgn,
      });
      const cUrl = `https://apis.data.go.kr/1192000/CargFrghtIn2/Info?serviceKey=${encodedKey}&${q.toString()}`;
      const cRes = await fetchWithRetry(cUrl, {}, { timeoutMs: 12000, retries: 1 });
      if (!cRes.ok) continue;
      const cParsed = xmlParser.parse(await cRes.text());
      const cItems = asArray(cParsed?.response?.body?.items?.item);
      if (cItems.length > 0) {
        const recs = cItems.map((ci) => ({
          tkinTkoutNm: String(ci.tkinTkoutNm || '').trim(),
          frghtPrdlstNm: String(ci.frghtClNm || ci.frghtPrdlstKorNm || '').trim(),
          lduldPrtNm: String(ci.lduldPrtNm || '').trim(),
          cychgTon: Number(ci.cychgTon || ci.wtTon || 0),
        }));
        v.cargoRecords = recs;
        v.cargoVolume = Math.round(recs.reduce((s, r) => s + r.cychgTon, 0) * 10) / 10;
        const top = recs.reduce((a, b) => (b.cychgTon > a.cychgTon ? b : a), recs[0]);
        v.primaryCargoItem = top.frghtPrdlstNm;
        v.counterPort = top.lduldPrtNm;
      }
    } catch {
      // skip individual cargo enrichment failure
    }
  }

  return all;
}

function normalizePortMisDateTime(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(s)) {
    const clean = s.slice(0, 16).replace(' ', 'T');
    return `${clean}:00+09:00`;
  }
  const digits = s.replace(/\D/g, '');
  if (digits.length >= 12) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}T${digits.slice(8, 10)}:${digits.slice(10, 12)}:00+09:00`;
  }
  if (digits.length === 8) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}T00:00:00+09:00`;
  }
  return s;
}

// ============================================================================
// 2-2. Port-MIS Vessel Arrival/Departure Declaration (15006353: VsslEtrynd5/Info5)
//      Provides pre-reported arrival schedules (ETA) for today & tomorrow (+1d)
// ============================================================================
export async function fetchVsslEtrynd5Range(serviceKey, prtAgCd, startDate, endDate) {
  const encodedKey = encodeServiceKey(serviceKey);
  const sde = startDate.replaceAll('-', '');
  const ede = endDate.replaceAll('-', '');
  const all = [];
  let page = 1;

  while (page <= 6) {
    const url = `https://apis.data.go.kr/1192000/VsslEtrynd5/Info5?serviceKey=${encodedKey}&pageNo=${page}&numOfRows=50&prtAgCd=${prtAgCd}&sde=${sde}&ede=${ede}&deGb=I`;
    const res = await fetchWithRetry(
      url,
      { headers: { 'User-Agent': 'JejuVTS-Server/3.0' } },
      { timeoutMs: 20000, retries: 2 },
    );
    const text = await res.text();
    if (res.status === 403 || text.includes('SERVICE_KEY_IS_NOT_REGISTERED_ERROR')) {
      throw new Error('공공데이터포털 15006353(해양수산부_선박운항정보) 활용신청 반영 대기 중');
    }
    if (!res.ok) throw new Error(`선박운항정보 API 응답 오류 (HTTP ${res.status})`);
    const parsed = xmlParser.parse(text);
    const header = parsed?.response?.header;
    if (header?.resultCode && String(header.resultCode) !== '00' && String(header.resultCode) !== '03') {
      throw new Error(`선박운항정보 오류 (${header.resultCode}): ${header.resultMsg || ''}`);
    }
    const body = parsed?.response?.body;
    const totalCount = Number(body?.totalCount || 0);
    const items = asArray(body?.items?.item);

    for (const it of items) {
      const details = asArray(it?.details?.detail);
      const d0 = details[0] || {};
      const pick = (k) => {
        const val = it[k] !== undefined && it[k] !== '' ? it[k] : d0[k];
        return val !== undefined && val !== null ? String(val).trim() : '';
      };
      const pickNum = (k) => Number(pick(k) || 0);

      const arrivalIso = normalizePortMisDateTime(pick('etryptDt') || pick('aprtfEtryptDt'));
      const depIso = normalizePortMisDateTime(pick('tkoffDt'));
      const vsslNm = pick('vsslNm') || pick('clsgn');
      if (!arrivalIso || !vsslNm) continue;
      const berth =
        details.find((d) => d?.laidupFcltyNm)?.laidupFcltyNm ||
        pick('laidupFcltyNm') ||
        '';
      const cargoVol =
        pickNum('ldadngTon') || pickNum('landngFrghtTon') + pickNum('ldFrghtTon') || 0;
      const counterPort = pick('prvsDpmprtPrtNm') || pick('nxlnptPrtNm') || pick('dstnPrtNm') || '';
      const rawCargoCode = pick('ldadngFrghtClCd');
      const primaryCargoItem = rawCargoCode && !/^\d+$/.test(rawCargoCode) ? rawCargoCode : '';

      all.push({
        prtAgCd: pick('prtAgCd') || prtAgCd,
        prtAgNm: pick('prtAgNm') || (prtAgCd === '901' ? '서귀포' : '제주'),
        etryptYear: pick('etryptYear'),
        etryptCo: pick('etryptCo'),
        clsgn: pick('clsgn'),
        vsslKndCd: pick('vsslKndCd'),
        vsslKndNm: pick('vsslKndNm') || '미기재',
        vsslNm,
        vsslGrtg: pickNum('grtg') || pickNum('vsslGrtg') || pickNum('intrlGrtg'),
        vsslNltyNm: pick('vsslNltyNm') || '미기재',
        aprtfEtryptDt: arrivalIso,
        tkoffDt: depIso,
        harborEntrpsNm: pick('satmntEntrpsNm') || '미기재',
        berth: String(berth).trim(),
        cargoVolume: Math.round(cargoVol * 10) / 10,
        primaryCargoItem,
        counterPort,
        cargoRecords: [],
      });
    }
    if (all.length >= totalCount || items.length === 0) break;
    page++;
  }

  return all;
}

function extractJejuLines(text) {
  if (!text) return [];
  return String(text)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && (line.includes('제주') || line.includes('남해서부서쪽먼바다')));
}

function formatKmaTimestamp(raw) {
  const s = String(raw || '').replace(/\D/g, '');
  if (s.length < 12) return '미확인';
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)} ${s.slice(8, 10)}:${s.slice(10, 12)}`;
}

function extractExpectedReleaseText(rawText) {
  if (!rawText) return '미확인';
  const match = String(rawText).match(/해제\s*예고[^\r\n]*/);
  if (match) return match[0].trim();
  const match2 = String(rawText).match(/\d{1,2}월\s*\d{1,2}일[^\r\n]*(?:해제|예상)/);
  if (match2) return match2[0].trim();
  return '미확인';
}

export async function fetchKmaJejuWarnings(apiKey) {
  const encodedKey = encodeServiceKey(apiKey);
  const todayCompact = getKstDateString(0).replaceAll('-', '');
  const sixDaysAgo = getKstDateString(-5).replaceAll('-', '');

  const [statusRes, pwnRes, listRes] = await Promise.all([
    fetchWithRetry(
      `https://apis.data.go.kr/1360000/WthrWrnInfoService/getPwnStatus?serviceKey=${encodedKey}&pageNo=1&numOfRows=5&dataType=JSON`,
      {},
      { timeoutMs: 20000, retries: 2 },
    ),
    fetchWithRetry(
      `https://apis.data.go.kr/1360000/WthrWrnInfoService/getWthrPwn?serviceKey=${encodedKey}&pageNo=1&numOfRows=5&dataType=JSON&stnId=184`,
      {},
      { timeoutMs: 20000, retries: 2 },
    ),
    fetchWithRetry(
      `https://apis.data.go.kr/1360000/WthrWrnInfoService/getWthrWrnList?serviceKey=${encodedKey}&pageNo=1&numOfRows=10&dataType=JSON&stnId=184&fromTmFc=${sixDaysAgo}&toTmFc=${todayCompact}`,
      {},
      { timeoutMs: 20000, retries: 2 },
    ),
  ]);

  if (!statusRes.ok) throw new Error(`기상특보 현황 조회 실패 (HTTP ${statusRes.status})`);

  const statusJson = await statusRes.json();
  const statusCode = statusJson?.response?.header?.resultCode;
  if (statusCode && statusCode !== '00' && statusCode !== '03') {
    throw new Error(`기상특보 API 오류(${statusCode}): ${statusJson?.response?.header?.resultMsg || ''}`);
  }

  const statusItem = asArray(statusJson?.response?.body?.items?.item)[0] || {};
  const activeWarnings = extractJejuLines(statusItem.t6);
  const prelimFromStatus = extractJejuLines(statusItem.t7);

  let prelimFromJeju = [];
  let pwnTmFc = '';
  if (pwnRes.ok) {
    try {
      const pwnJson = await pwnRes.json();
      const pwnItem = asArray(pwnJson?.response?.body?.items?.item)[0];
      if (pwnItem?.pwn) {
        prelimFromJeju = String(pwnItem.pwn)
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l.length > 0 && !l.startsWith('o 없음'));
        pwnTmFc = formatKmaTimestamp(pwnItem.tmFc);
      }
    } catch {
      // optional
    }
  }

  const preliminaryWarnings = prelimFromJeju.length > 0 ? prelimFromJeju : prelimFromStatus;

  let latestReleaseTitle = '';
  let latestWrnMsgText = '';
  if (listRes.ok) {
    try {
      const listJson = await listRes.json();
      const listItems = asArray(listJson?.response?.body?.items?.item);
      const release = listItems.find((it) => String(it?.title || '').includes('해제'));
      if (release?.title) latestReleaseTitle = String(release.title).trim();

      if (activeWarnings.length > 0 && listItems[0]) {
        const msgRes = await fetchWithRetry(
          `https://apis.data.go.kr/1360000/WthrWrnInfoService/getWthrWrnMsg?serviceKey=${encodedKey}&pageNo=1&numOfRows=3&dataType=JSON&stnId=184`,
          {},
          { timeoutMs: 15000, retries: 1 },
        );
        if (msgRes.ok) {
          const msgJson = await msgRes.json();
          const msgItem = asArray(msgJson?.response?.body?.items?.item)[0];
          latestWrnMsgText = `${msgItem?.t6 || ''} ${msgItem?.other || ''}`;
        }
      }
    } catch {
      // optional
    }
  }

  const state =
    activeWarnings.length > 0
      ? '발효'
      : preliminaryWarnings.length > 0
        ? '예비특보'
        : latestReleaseTitle
          ? '해제'
          : '특보 없음';

  const effectiveTimeText =
    formatKmaTimestamp(statusItem.tmEf || statusItem.tmFc) !== '미확인'
      ? formatKmaTimestamp(statusItem.tmEf || statusItem.tmFc)
      : pwnTmFc || '미확인';

  const expectedReleaseText = extractExpectedReleaseText(
    `${latestWrnMsgText} ${statusItem.other || ''} ${statusItem.t7 || ''}`,
  );

  const rawSummary =
    state === '발효'
      ? activeWarnings.slice(0, 2).join(' / ')
      : state === '예비특보'
        ? preliminaryWarnings.slice(0, 3).join(' / ')
        : latestReleaseTitle || '제주 해역 발효 중인 기상특보 없음';

  return {
    configured: true,
    linked: true,
    updatedAt: new Date().toISOString(),
    errorMessage: '',
    state,
    activeWarnings,
    preliminaryWarnings,
    latestReleaseTitle,
    effectiveTimeText,
    expectedReleaseText,
    rawSummary,
  };
}

export async function fetchKomsaJejuFerries(apiKey, dateStr) {
  const encodedKey = encodeServiceKey(apiKey);
  const rlvtYmd = dateStr.replaceAll('-', '');
  const url = `https://apis.data.go.kr/B554035/ferry-route-info-v4/get-ferry-route-info-v4?serviceKey=${encodedKey}&pageNo=1&numOfRows=500&dataType=JSON&rlvtYmd=${rlvtYmd}`;
  const res = await fetchWithRetry(url, {}, { timeoutMs: 20000, retries: 2 });
  const text = await res.text();
  if (res.status === 403 || text.includes('SERVICE_KEY_IS_NOT_REGISTERED_ERROR')) {
    throw new Error('공공데이터포털 15142304(한국해양교통안전공단_여객선 운항상태 정보) 활용신청 미등록');
  }
  if (!res.ok) throw new Error(`여객선 운항상태 API 오류 (HTTP ${res.status})`);

  let json;
  try {
    json = JSON.parse(text);
  } catch {
    const parsed = xmlParser.parse(text);
    json = parsed?.response || parsed;
  }

  const root = json?.response || json;
  const resultCode = String(root?.header?.resultCode || '00');
  if (resultCode !== '00' && resultCode !== '03' && resultCode !== '200') {
    throw new Error(`여객선 API 응답 오류(${resultCode}): ${root?.header?.resultMsg || ''}`);
  }

  const rawItems = asArray(root?.body?.items?.item || root?.body?.items);
  const dedupeMap = new Map();
  for (let i = 0; i < rawItems.length; i++) {
    const it = rawItems[i];
    const combined = `${it.lcns_seawy_nm || ''} ${it.nvg_seawy_nm || ''} ${it.portcl_nm || ''}`;
    if (!JEJU_FERRY_KEYWORDS.some((kw) => combined.includes(kw))) continue;

    const rawTm = String(it.sail_tm || '').replace(/\D/g, '');
    const sailTime =
      rawTm.length >= 4 ? `${rawTm.slice(0, 2)}:${rawTm.slice(2, 4)}` : String(it.sail_tm || '미확인');
    const statusName = String(it.nvg_stts_nm || '미확인').trim();
    const isDisrupted = /결항|통제|지연|휴항|중단|불가/.test(statusName);
    const portName = combined.includes('서귀포')
      ? '서귀포'
      : combined.includes('제주')
        ? '제주'
        : String(it.portcl_nm || '제주').trim();
    const vesselName = String(it.psnshp_nm || '미확인 여객선').trim();
    const direction = String(it.nvg_drc_nm || '').trim();
    const dedupeKey = `${it.psnshp_cd || vesselName}-${rawTm || i}-${direction}`;

    // Keep latest status entry per sailing (KOMSA returns chronological status transitions)
    dedupeMap.set(dedupeKey, {
      id: `ferry-${rlvtYmd}-${dedupeKey}`,
      date: dateStr,
      vesselName,
      sailTime,
      routeName: String(it.nvg_seawy_nm || it.lcns_seawy_nm || '항로 미확인').trim(),
      portName,
      direction,
      statusName,
      isDisrupted,
    });
  }

  return Array.from(dedupeMap.values()).sort((a, b) => a.sailTime.localeCompare(b.sailTime));
}

export async function fetchKhoaTideAndCurrent(apiKey, dateStr) {
  const encodedKey = encodeServiceKey(apiKey);
  const reqDate = dateStr.replaceAll('-', '');

  const tideStations = [
    { port: '제주', obsCode: 'DT_0004' },
    { port: '서귀포', obsCode: 'DT_0010' },
  ];
  const currentStations = [
    { port: '제주', obsCode: '02JJ-1' },
    { port: '서귀포', obsCode: '08JJ07' },
  ];

  const tides = [];
  const currents = [];

  for (const st of tideStations) {
    const url = `https://apis.data.go.kr/1192136/tideFcstHghLw/GetTideFcstHghLwApiService?serviceKey=${encodedKey}&type=json&obsCode=${st.obsCode}&reqDate=${reqDate}&numOfRows=20`;
    const res = await fetchWithRetry(url, {}, { timeoutMs: 20000, retries: 2 });
    const text = await res.text();
    if (res.status === 403 || text.includes('SERVICE_KEY_IS_NOT_REGISTERED_ERROR')) {
      throw new Error('공공데이터포털 15156018·15156024(국립해양조사원 조석·조류예보) 활용신청 미등록');
    }
    if (!res.ok) throw new Error(`조석예보 API 오류 (HTTP ${res.status})`);
    const json = JSON.parse(text);
    const items = asArray(json?.body?.items?.item || json?.response?.body?.items?.item);
    for (const it of items) {
      const extrSe = String(it.extrSe || '');
      const extremeType = extrSe === '1' || extrSe === '3' || extrSe.includes('고') ? '고조' : '저조';
      tides.push({
        port: st.port,
        obsCode: st.obsCode,
        time: String(it.predcDt || '').slice(0, 16),
        levelCm: Number(it.predcTdlvVl || 0),
        extremeType,
      });
    }
  }

  for (const st of currentStations) {
    const url = `https://apis.data.go.kr/1192136/crntFcstTime/GetCrntFcstTimeApiService?serviceKey=${encodedKey}&type=json&obsCode=${st.obsCode}&reqDate=${reqDate}&min=60&numOfRows=30`;
    const res = await fetchWithRetry(url, {}, { timeoutMs: 20000, retries: 2 });
    const text = await res.text();
    if (res.status === 403 || text.includes('SERVICE_KEY_IS_NOT_REGISTERED_ERROR')) {
      throw new Error('공공데이터포털 15156024(국립해양조사원 조류예보 시계열) 활용신청 미등록');
    }
    if (!res.ok) continue;
    const json = JSON.parse(text);
    const items = asArray(json?.body?.items?.item || json?.response?.body?.items?.item);
    for (const it of items) {
      const speedCm = Number(it.crsp || 0);
      currents.push({
        port: st.port,
        obsCode: st.obsCode,
        time: String(it.predcDt || '').slice(0, 16),
        direction: String(it.crdir || '미확인').trim(),
        speedCmPerSec: speedCm,
        speedKnots: Math.round(speedCm * 0.0194384 * 100) / 100,
      });
    }
  }

  return { tides, currents };
}

// ============================================================================
// Sequential Race-Free Auto-Sync Cycle (Used by GitHub Actions & Vercel API)
// ============================================================================
export async function runAutoSyncCycle({
  snapshot,
  force = false,
  targets = ['weather', 'portmis', 'kma_warning', 'komsa_ferry', 'khoa_tide_current'],
  env = process.env,
}) {
  const keys = resolveApiKeys(env);
  let state = ensureSnapshotDefaults(snapshot, env);
  let backupPayload = null;
  let changed = false;
  const targetSet = new Set(targets);

  // 1) Open-Meteo Live Sea Weather + 3-Day Marine/Wind Forecast (3h cycle)
  if (targetSet.has('weather')) {
    const lastMs = new Date(state.weatherUpdatedAt || 0).getTime();
    const shouldRun =
      force ||
      Date.now() - lastMs >= AUTO_WEATHER_INTERVAL_MS ||
      state.liveSeaConditions.length === 0 ||
      state.weatherForecastDaily.length === 0;
    if (shouldRun) {
      const nowIso = new Date().toISOString();
      try {
        const { liveSeaConditions, weatherForecastDaily } = await fetchLiveJejuSea();
        state = {
          ...state,
          liveSeaConditions,
          weatherForecastDaily,
          weatherUpdatedAt: nowIso,
          syncLogs: appendSyncLog(state, {
            time: nowIso,
            target: 'weather',
            ok: true,
            fetchedCount: liveSeaConditions.length,
            message: `제주 ${liveSeaConditions.length}개 해역 실시간·3일 해상예보 갱신 완료`,
          }),
          dailyObservationLogs: updateDailyObservationLogs(state, {
            target: 'weather',
            ok: true,
          }),
          updatedAt: nowIso,
        };
        changed = true;
      } catch (err) {
        state = {
          ...state,
          syncLogs: appendSyncLog(state, {
            time: nowIso,
            target: 'weather',
            ok: false,
            fetchedCount: 0,
            message: `해양기상 갱신 실패(기존 데이터 유지): ${err?.message || '네트워크 오류'}`,
          }),
          dailyObservationLogs: updateDailyObservationLogs(state, {
            target: 'weather',
            ok: false,
          }),
          updatedAt: nowIso,
        };
        changed = true;
      }
    }
  }

  // 2) Port-MIS CntlVssl2 + CargFrghtIn2 (30m cycle, yesterday through tomorrow +1d)
  if (targetSet.has('portmis') && keys.dataGoKr) {
    const lastAttemptMs = new Date(state.portMisAutoSync?.lastAttemptAt || 0).getTime();
    const shouldRun = force || Date.now() - lastAttemptMs >= PORTMIS_AUTO_SYNC_INTERVAL_MS;
    if (shouldRun) {
      const nowIso = new Date().toISOString();
      const startDate = getKstDateString(-1);
      const endDate = getKstDateString(1); // Include tomorrow (+1d) pre-reported arrivals!
      try {
        const fetched = [];
        for (const code of ['900', '901']) {
          const batch = await fetchPortMisLiveRange(keys.dataGoKr, code, startDate, endDate, 15);
          fetched.push(...batch);
        }
        const { merged, addedOrUpdated } = mergeVoyagesDeduplicated(state.voyages, fetched);
        const dates = merged
          .map((v) => (v.aprtfEtryptDt || '').slice(0, 10))
          .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
          .sort();

        const candidate = {
          ...state,
          voyages: merged,
          portMisUpdatedAt: nowIso,
          metadata: {
            ...state.metadata,
            fetchedAt: nowIso,
            voyagePeriod: dates.length
              ? { start: dates[0], end: dates[dates.length - 1] }
              : state.metadata?.voyagePeriod,
          },
        };

        const guard = validateMergedSnapshot(state, candidate);
        if (!guard.ok) {
          state = {
            ...state,
            mergeGuardStatus: guard,
            portMisAutoSync: {
              ...state.portMisAutoSync,
              configured: true,
              lastAttemptAt: nowIso,
              lastOk: false,
              lastError: guard.reason,
            },
            syncLogs: appendSyncLog(state, {
              time: nowIso,
              target: 'portmis',
              ok: false,
              fetchedCount: fetched.length,
              message: `병합 보호 중단(기존 데이터 유지): ${guard.reason}`,
            }),
            dailyObservationLogs: updateDailyObservationLogs(state, {
              target: 'portmis',
              ok: false,
            }),
            updatedAt: nowIso,
          };
          changed = true;
        } else {
          const bk = createBackupPayload(
            state,
            `Port-MIS 자동 병합 직전 1세대 백업 (${startDate}~${endDate})`,
          );
          backupPayload = bk.backupPayload;
          state = {
            ...candidate,
            backupMeta: bk.backupMeta,
            mergeGuardStatus: guard,
            portMisAutoSync: {
              configured: true,
              intervalMinutes: Math.round(PORTMIS_AUTO_SYNC_INTERVAL_MS / 60000),
              lastAttemptAt: nowIso,
              lastSuccessAt: nowIso,
              lastOk: true,
              lastFetchedCount: fetched.length,
              lastError: '',
            },
            syncLogs: appendSyncLog(state, {
              time: nowIso,
              target: 'portmis',
              ok: true,
              fetchedCount: fetched.length,
              updatedCount: addedOrUpdated,
              message: `Port-MIS 자동 동기화 성공 (${startDate}~${endDate}, ${fetched.length}건 수집 · 중복 대조 반영)`,
            }),
            dailyObservationLogs: updateDailyObservationLogs(state, {
              target: 'portmis',
              ok: true,
              voyagesForAlerts: merged,
            }),
            updatedAt: nowIso,
          };
          changed = true;
        }
      } catch (err) {
        const errMsg = err?.message || 'Port-MIS 자동 동기화 실패';
        state = {
          ...state,
          portMisAutoSync: {
            ...state.portMisAutoSync,
            configured: true,
            lastAttemptAt: nowIso,
            lastOk: false,
            lastError: errMsg,
          },
          syncLogs: appendSyncLog(state, {
            time: nowIso,
            target: 'portmis',
            ok: false,
            fetchedCount: 0,
            message: `Port-MIS 자동 동기화 실패(기존 데이터 유지): ${errMsg}`,
          }),
          dailyObservationLogs: updateDailyObservationLogs(state, {
            target: 'portmis',
            ok: false,
          }),
          updatedAt: nowIso,
        };
        changed = true;
      }
    }
  }

  // 2-2) Port-MIS VsslEtrynd5/Info5 (15006353, 30m cycle, today~tomorrow +1d pre-reported arrivals)
  if ((targetSet.has('portmis') || targetSet.has('vssl_etrynd')) && keys.dataGoKr) {
    const lastMs = new Date(state.vsslEtryndStatus?.updatedAt || 0).getTime();
    const shouldRun =
      force || Date.now() - lastMs >= PORTMIS_AUTO_SYNC_INTERVAL_MS || !state.vsslEtryndStatus?.linked;
    if (shouldRun) {
      const nowIso = new Date().toISOString();
      const todayKst = getKstDateString(0);
      const tomorrowKst = getKstDateString(1);
      try {
        const fetchedDecl = [];
        for (const code of ['900', '901']) {
          const batch = await fetchVsslEtrynd5Range(keys.dataGoKr, code, todayKst, tomorrowKst);
          fetchedDecl.push(...batch);
        }
        const tomorrowFetchedCount = fetchedDecl.filter((v) =>
          String(v.aprtfEtryptDt || '').startsWith(tomorrowKst),
        ).length;

        const { merged, addedOrUpdated } = mergePreReportedDeclarations(
          state.voyages,
          fetchedDecl,
          tomorrowKst,
        );
        const dates = merged
          .map((v) => (v.aprtfEtryptDt || '').slice(0, 10))
          .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
          .sort();

        const candidate = {
          ...state,
          voyages: merged,
          portMisUpdatedAt: nowIso,
          metadata: {
            ...state.metadata,
            fetchedAt: nowIso,
            voyagePeriod: dates.length
              ? { start: dates[0], end: dates[dates.length - 1] }
              : state.metadata?.voyagePeriod,
          },
        };

        const guard = validateMergedSnapshot(state, candidate);
        if (!guard.ok) {
          state = {
            ...state,
            vsslEtryndStatus: {
              ...state.vsslEtryndStatus,
              configured: true,
              linked: Boolean(state.vsslEtryndStatus?.lastSuccessAt),
              updatedAt: nowIso,
              errorMessage: guard.reason,
            },
            syncLogs: appendSyncLog(state, {
              time: nowIso,
              target: 'portmis',
              ok: false,
              fetchedCount: fetchedDecl.length,
              message: `선박운항정보(VsslEtrynd5) 병합 보호 중단(기존 데이터 유지): ${guard.reason}`,
            }),
            updatedAt: nowIso,
          };
          changed = true;
        } else {
          const tomorrowTotalCount = merged.filter((v) =>
            String(v.aprtfEtryptDt || '').startsWith(tomorrowKst),
          ).length;
          state = {
            ...candidate,
            vsslEtryndStatus: {
              configured: true,
              linked: true,
              updatedAt: nowIso,
              lastSuccessAt: nowIso,
              fetchedCount: fetchedDecl.length,
              tomorrowCount: tomorrowTotalCount,
              errorMessage: '',
            },
            syncLogs: appendSyncLog(state, {
              time: nowIso,
              target: 'portmis',
              ok: true,
              fetchedCount: fetchedDecl.length,
              updatedCount: addedOrUpdated,
              message: `선박운항정보(15006353) 사전 입항신고 ${fetchedDecl.length}건 수집 (내일 ${tomorrowKst} ${tomorrowTotalCount}척 · 반영 ${addedOrUpdated}건)`,
            }),
            updatedAt: nowIso,
          };
          changed = true;
        }
      } catch (err) {
        const errMsg = err?.message || '선박운항정보(15006353) 조회 실패';
        state = {
          ...state,
          vsslEtryndStatus: {
            ...state.vsslEtryndStatus,
            configured: true,
            linked: Boolean(state.vsslEtryndStatus?.lastSuccessAt),
            updatedAt: nowIso,
            errorMessage: errMsg,
          },
          syncLogs: appendSyncLog(state, {
            time: nowIso,
            target: 'portmis',
            ok: false,
            fetchedCount: 0,
            message: `선박운항정보(15006353) 조회 대기/실패(기존 CntlVssl2 유지): ${errMsg}`,
          }),
          updatedAt: nowIso,
        };
        changed = true;
      }
    }
  }

  // 3) KMA Weather Warning (15000415, 30m cycle)
  if (targetSet.has('kma_warning') && keys.kma) {
    const lastMs = new Date(state.kmaWarningStatus?.updatedAt || 0).getTime();
    const shouldRun =
      force || Date.now() - lastMs >= KMA_SYNC_INTERVAL_MS || !state.kmaWarningStatus?.linked;
    if (shouldRun) {
      const nowIso = new Date().toISOString();
      try {
        const kmaWarningStatus = {
          ...(await fetchKmaJejuWarnings(keys.kma)),
          lastSuccessAt: nowIso,
        };
        state = {
          ...state,
          kmaWarningStatus,
          syncLogs: appendSyncLog(state, {
            time: nowIso,
            target: 'kma_warning',
            ok: true,
            fetchedCount:
              kmaWarningStatus.activeWarnings.length + kmaWarningStatus.preliminaryWarnings.length,
            message: `기상청 기상특보 연동 성공 (상태: ${kmaWarningStatus.state})`,
          }),
          dailyObservationLogs: updateDailyObservationLogs(state, {
            target: 'kma_warning',
            ok: true,
          }),
          updatedAt: nowIso,
        };
        changed = true;
      } catch (err) {
        const errMsg = err?.message || '기상청 특보 조회 실패';
        state = {
          ...state,
          kmaWarningStatus: {
            ...state.kmaWarningStatus,
            configured: true,
            updatedAt: nowIso,
            errorMessage: errMsg,
          },
          syncLogs: appendSyncLog(state, {
            time: nowIso,
            target: 'kma_warning',
            ok: false,
            fetchedCount: 0,
            message: `기상청 기상특보 조회 실패(기존 데이터 유지): ${errMsg}`,
          }),
          dailyObservationLogs: updateDailyObservationLogs(state, {
            target: 'kma_warning',
            ok: false,
          }),
          updatedAt: nowIso,
        };
        changed = true;
      }
    }
  }

  // 4) KOMSA Ferry Status (15142304, today 30m + tomorrow 3h -> ~56 calls/day < 100 limit)
  if (targetSet.has('komsa_ferry') && keys.komsa) {
    const lastMs = new Date(state.ferryStatus?.updatedAt || 0).getTime();
    const shouldRun =
      force || Date.now() - lastMs >= KOMSA_FERRY_SYNC_INTERVAL_MS || !state.ferryStatus?.updatedAt;
    if (shouldRun) {
      const nowIso = new Date().toISOString();
      const todayKst = getKstDateString(0);
      const tomorrowKst = getKstDateString(1);
      try {
        const todayItems = await fetchKomsaJejuFerries(keys.komsa, todayKst);
        const prevTomorrowItems = (state.ferryStatus?.items || []).filter(
          (f) => f.date === tomorrowKst,
        );
        const lastTomorrowMs = new Date(state.ferryStatus?.tomorrowUpdatedAt || 0).getTime();
        let tomorrowItems = prevTomorrowItems;
        let tomorrowUpdatedAt = state.ferryStatus?.tomorrowUpdatedAt || '';
        if (force || Date.now() - lastTomorrowMs >= 3 * 60 * 60 * 1000 || !tomorrowUpdatedAt) {
          try {
            tomorrowItems = await fetchKomsaJejuFerries(keys.komsa, tomorrowKst);
            tomorrowUpdatedAt = nowIso;
          } catch {
            // Keep existing tomorrow cache if tomorrow schedule not published yet
          }
        }
        const items = [...todayItems, ...tomorrowItems];
        const disruptedCount = todayItems.filter((f) => f.isDisrupted).length;
        state = {
          ...state,
          ferryStatus: {
            configured: true,
            linked: true,
            updatedAt: nowIso,
            lastSuccessAt: nowIso,
            tomorrowUpdatedAt,
            errorMessage: '',
            items,
          },
          syncLogs: appendSyncLog(state, {
            time: nowIso,
            target: 'komsa_ferry',
            ok: true,
            fetchedCount: items.length,
            message: `제주권 여객선 운항상태 오늘 ${todayItems.length}편·내일 ${tomorrowItems.length}편 조회 완료${disruptedCount > 0 ? ` (결항·통제 ${disruptedCount}편)` : ''}`,
          }),
          dailyObservationLogs: updateDailyObservationLogs(state, {
            target: 'komsa_ferry',
            ok: true,
            ferryDisruptedCount: disruptedCount,
          }),
          updatedAt: nowIso,
        };
        changed = true;
      } catch (err) {
        const errMsg = err?.message || '여객선 운항상태 조회 실패';
        state = {
          ...state,
          ferryStatus: {
            ...state.ferryStatus,
            configured: true,
            linked: Boolean(state.ferryStatus?.lastSuccessAt),
            updatedAt: nowIso,
            errorMessage: errMsg,
          },
          syncLogs: appendSyncLog(state, {
            time: nowIso,
            target: 'komsa_ferry',
            ok: false,
            fetchedCount: 0,
            message: `여객선 운항상태 조회 실패(기존 데이터 유지): ${errMsg}`,
          }),
          dailyObservationLogs: updateDailyObservationLogs(state, {
            target: 'komsa_ferry',
            ok: false,
          }),
          updatedAt: nowIso,
        };
        changed = true;
      }
    }
  }

  // 5) KHOA Tide & Current (15156018 + 15156024, 6h cycle, today + tomorrow 2-day official forecasts)
  if (targetSet.has('khoa_tide_current') && keys.khoa) {
    const lastMs = new Date(state.tideCurrentStatus?.updatedAt || 0).getTime();
    const tomorrowKst = getKstDateString(1);
    const hasTomorrowTide = (state.tideCurrentStatus?.tides || []).some((t) =>
      String(t.time || '').startsWith(tomorrowKst),
    );
    const shouldRun =
      force ||
      Date.now() - lastMs >= KHOA_TIDE_CURRENT_SYNC_INTERVAL_MS ||
      !state.tideCurrentStatus?.updatedAt ||
      !hasTomorrowTide;
    if (shouldRun) {
      const nowIso = new Date().toISOString();
      const todayKst = getKstDateString(0);
      try {
        const todayTc = await fetchKhoaTideAndCurrent(keys.khoa, todayKst);
        let tomorrowTc = { tides: [], currents: [] };
        try {
          tomorrowTc = await fetchKhoaTideAndCurrent(keys.khoa, tomorrowKst);
        } catch {
          // non-fatal if tomorrow station temporarily unavailable
        }
        const tides = [...todayTc.tides, ...tomorrowTc.tides];
        const currents = [...todayTc.currents, ...tomorrowTc.currents];
        state = {
          ...state,
          tideCurrentStatus: {
            configured: true,
            linked: true,
            updatedAt: nowIso,
            lastSuccessAt: nowIso,
            errorMessage: '',
            tides,
            currents,
          },
          syncLogs: appendSyncLog(state, {
            time: nowIso,
            target: 'khoa_tide_current',
            ok: true,
            fetchedCount: tides.length + currents.length,
            message: `제주·서귀포 오늘·내일 조석(${tides.length}건)·조류(${currents.length}건) 예보 갱신 완료`,
          }),
          dailyObservationLogs: updateDailyObservationLogs(state, {
            target: 'khoa_tide_current',
            ok: true,
          }),
          updatedAt: nowIso,
        };
        changed = true;
      } catch (err) {
        const errMsg = err?.message || '조석·조류 예보 조회 실패';
        state = {
          ...state,
          tideCurrentStatus: {
            ...state.tideCurrentStatus,
            configured: true,
            linked: Boolean(state.tideCurrentStatus?.lastSuccessAt),
            updatedAt: nowIso,
            errorMessage: errMsg,
          },
          syncLogs: appendSyncLog(state, {
            time: nowIso,
            target: 'khoa_tide_current',
            ok: false,
            fetchedCount: 0,
            message: `조석·조류 예보 조회 실패(기존 데이터 유지): ${errMsg}`,
          }),
          dailyObservationLogs: updateDailyObservationLogs(state, {
            target: 'khoa_tide_current',
            ok: false,
          }),
          updatedAt: nowIso,
        };
        changed = true;
      }
    }
  }

  // Update prediction accuracy log & verify past predictions
  const nextPredictions = updatePredictionRecords(state);
  if (nextPredictions.length !== (state.predictionRecords || []).length) {
    changed = true;
  }
  state = { ...state, predictionRecords: nextPredictions };

  return { snapshot: state, backupPayload, changed };
}

export async function runManualPortMisSync({
  snapshot,
  serviceKey,
  startDate,
  endDate,
  ports = ['900', '901'],
  env = process.env,
}) {
  const keys = resolveApiKeys(env);
  const effectiveKey = (typeof serviceKey === 'string' && serviceKey.trim()) || keys.dataGoKr;
  if (!effectiveKey) {
    throw new Error('공공데이터포털 인증키(Service Key)를 입력하거나 서버 환경변수 DATA_GO_KR_API_KEY를 설정해 주세요.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate || '') || !/^\d{4}-\d{2}-\d{2}$/.test(endDate || '')) {
    throw new Error('조회 시작일과 종료일(YYYY-MM-DD)을 정확히 입력해 주세요.');
  }

  const state = ensureSnapshotDefaults(snapshot, env);
  const allowedPorts = ports.filter((p) => p === '900' || p === '901');
  const fetched = [];
  for (const code of allowedPorts.length ? allowedPorts : ['900', '901']) {
    const batch = await fetchPortMisLiveRange(effectiveKey, code, startDate, endDate, 40);
    fetched.push(...batch);
  }

  const { merged, addedOrUpdated } = mergeVoyagesDeduplicated(state.voyages, fetched);
  const nowIso = new Date().toISOString();
  const dates = merged
    .map((v) => (v.aprtfEtryptDt || '').slice(0, 10))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();

  const candidate = {
    ...state,
    voyages: merged,
    portMisUpdatedAt: nowIso,
    metadata: {
      ...state.metadata,
      fetchedAt: nowIso,
      voyagePeriod: dates.length
        ? { start: dates[0], end: dates[dates.length - 1] }
        : state.metadata?.voyagePeriod,
    },
  };

  const guard = validateMergedSnapshot(state, candidate);
  if (!guard.ok) {
    return {
      ok: false,
      aborted: true,
      guard,
      snapshot: {
        ...state,
        mergeGuardStatus: guard,
        syncLogs: appendSyncLog(state, {
          time: nowIso,
          target: 'portmis',
          ok: false,
          fetchedCount: fetched.length,
          message: `비상 수동 병합 중단(기존 데이터 유지): ${guard.reason}`,
        }),
        updatedAt: nowIso,
      },
      backupPayload: null,
    };
  }

  const bk = createBackupPayload(
    state,
    `비상 수동 Port-MIS 병합 직전 1세대 백업 (${startDate}~${endDate})`,
  );
  const updatedSnapshot = {
    ...candidate,
    backupMeta: bk.backupMeta,
    mergeGuardStatus: guard,
    syncLogs: appendSyncLog(state, {
      time: nowIso,
      target: 'portmis',
      ok: true,
      fetchedCount: fetched.length,
      updatedCount: addedOrUpdated,
      message: `비상 수동 동기화 성공 (${startDate}~${endDate}, ${fetched.length}건 수집)`,
    }),
    dailyObservationLogs: updateDailyObservationLogs(state, {
      target: 'portmis',
      ok: true,
      voyagesForAlerts: merged,
    }),
    updatedAt: nowIso,
  };

  return {
    ok: true,
    aborted: false,
    fetchedCount: fetched.length,
    totalVoyages: merged.length,
    portMisUpdatedAt: nowIso,
    guard,
    snapshot: updatedSnapshot,
    backupPayload: bk.backupPayload,
  };
}

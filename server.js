import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import {
  appendSyncLog,
  applyAnonymousFeedback,
  approveThresholdChange,
  createBackupPayload,
  ensureSnapshotDefaults,
  getLiveSnapshotRawUrl,
  loadLatestSnapshot,
  resolveApiKeys,
  runAutoSyncCycle,
  runManualPortMisSync,
  validateMergedSnapshot,
} from './lib/vtsSyncCore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const LOCAL_LIVE_PATH = path.join(__dirname, 'data', 'liveSnapshot.json');
const LOCAL_BACKUP_PATH = path.join(__dirname, 'data', 'backup_prev.json');

let memSnapshot = null;
let memBackup = null;

async function getSnapshot() {
  if (memSnapshot) return memSnapshot;
  const { snapshot } = await loadLatestSnapshot({
    ...process.env,
    LOCAL_LIVE_SNAPSHOT_PATH: LOCAL_LIVE_PATH,
  });
  memSnapshot = snapshot;
  if (fs.existsSync(LOCAL_BACKUP_PATH)) {
    try {
      memBackup = JSON.parse(fs.readFileSync(LOCAL_BACKUP_PATH, 'utf8'));
    } catch {
      memBackup = null;
    }
  }
  return memSnapshot;
}

function saveLocalState(snapshot, backupPayload = null) {
  memSnapshot = snapshot;
  if (backupPayload) {
    memBackup = backupPayload;
    fs.writeFileSync(LOCAL_BACKUP_PATH, JSON.stringify(backupPayload));
  }
  fs.writeFileSync(LOCAL_LIVE_PATH, JSON.stringify(snapshot));
}

const app = express();
app.use(express.json({ limit: '4mb' }));

app.get('/api/health', (_req, res) => {
  const keys = resolveApiKeys(process.env);
  res.json({
    ok: true,
    service: 'jeju-vts-local',
    runtime: 'express-dev',
    liveDataUrl: getLiveSnapshotRawUrl(process.env),
    portMisAutoConfigured: Boolean(keys.dataGoKr),
    kmaConfigured: Boolean(keys.kma),
    komsaConfigured: Boolean(keys.komsa),
    khoaConfigured: Boolean(keys.khoa),
    serverPersistenceConfigured: true,
    adminSecretConfigured: Boolean((process.env.ADMIN_ACTION_SECRET || '').trim()),
  });
});

app.get('/api/snapshot', async (_req, res) => {
  try {
    const snap = await getSnapshot();
    const { snapshot: updated, backupPayload, changed } = await runAutoSyncCycle({
      snapshot: snap,
      force: false,
      env: process.env,
    });
    if (changed) saveLocalState(updated, backupPayload);
    res.json({
      ...updated,
      _dataSource: 'local-express',
      _serverPersistenceConfigured: true,
      _adminSecretConfigured: Boolean((process.env.ADMIN_ACTION_SECRET || '').trim()),
    });
  } catch (err) {
    res.status(500).json({ error: err?.message || '스냅샷 로드 실패' });
  }
});

app.get('/api/sync/logs', async (_req, res) => {
  try {
    const snap = await getSnapshot();
    res.json({
      syncLogs: snap.syncLogs || [],
      dailyObservationLogs: snap.dailyObservationLogs || [],
      portMisAutoSync: snap.portMisAutoSync,
      kmaWarningStatus: snap.kmaWarningStatus,
      ferryStatus: snap.ferryStatus,
      tideCurrentStatus: snap.tideCurrentStatus,
      backupMeta: snap.backupMeta,
      mergeGuardStatus: snap.mergeGuardStatus,
      weatherUpdatedAt: snap.weatherUpdatedAt,
      portMisUpdatedAt: snap.portMisUpdatedAt,
    });
  } catch (err) {
    res.status(500).json({ error: err?.message || '동기화 로그 조회 실패' });
  }
});

app.post('/api/sync/auto', async (_req, res) => {
  try {
    const snap = await getSnapshot();
    const { snapshot: updated, backupPayload } = await runAutoSyncCycle({
      snapshot: snap,
      force: true,
      env: process.env,
    });
    saveLocalState(updated, backupPayload);
    res.json({ ok: true, persisted: true, snapshot: updated });
  } catch (err) {
    res.status(500).json({ error: err?.message || '자동 동기화 실행 실패' });
  }
});

app.post('/api/sync/weather', async (_req, res) => {
  try {
    const snap = await getSnapshot();
    const { snapshot: updated } = await runAutoSyncCycle({
      snapshot: snap,
      force: true,
      targets: ['weather'],
      env: process.env,
    });
    saveLocalState(updated);
    res.json({
      ok: true,
      weatherUpdatedAt: updated.weatherUpdatedAt,
      liveSeaConditions: updated.liveSeaConditions,
      syncLogs: updated.syncLogs,
      dailyObservationLogs: updated.dailyObservationLogs,
    });
  } catch (err) {
    res.status(500).json({ error: err?.message || '해양기상 갱신 실패' });
  }
});

app.post('/api/sync/portmis', async (req, res) => {
  try {
    const snap = await getSnapshot();
    const { serviceKey, startDate, endDate, ports = ['900', '901'] } = req.body || {};
    const result = await runManualPortMisSync({
      snapshot: snap,
      serviceKey,
      startDate,
      endDate,
      ports,
      env: process.env,
    });
    if (result.aborted) {
      saveLocalState(result.snapshot);
      res.status(409).json({
        ok: false,
        aborted: true,
        error: result.guard.reason,
        guard: result.guard,
        snapshot: result.snapshot,
      });
      return;
    }
    saveLocalState(result.snapshot, result.backupPayload);
    res.json({
      ok: true,
      persisted: true,
      fetchedCount: result.fetchedCount,
      totalVoyages: result.totalVoyages,
      portMisUpdatedAt: result.portMisUpdatedAt,
      snapshot: result.snapshot,
    });
  } catch (err) {
    res.status(502).json({ error: err?.message || 'Port-MIS 동기화 실패' });
  }
});

app.post('/api/feedback', async (req, res) => {
  try {
    const snap = await getSnapshot();
    const { action, snapshot: updated } = applyAnonymousFeedback(snap, req.body || {});
    if (action !== 'unchanged') saveLocalState(updated);
    res.json({
      ok: true,
      action,
      persisted: 'server',
      alertFeedbackRecords: updated.alertFeedbackRecords,
      dailyObservationLogs: updated.dailyObservationLogs,
    });
  } catch (err) {
    res.status(400).json({ error: err?.message || '피드백 처리 실패' });
  }
});

app.post('/api/admin/actions', async (req, res) => {
  try {
    const body = req.body || {};
    const snap = await getSnapshot();
    const configuredSecret = (process.env.ADMIN_ACTION_SECRET || '').trim();

    if (body.action === 'save-report') {
      const nowIso = new Date().toISOString();
      const savedReports = {
        ...(snap.savedReports || {}),
        [String(body.periodKey).slice(0, 20)]: {
          periodKey: String(body.periodKey).slice(0, 20),
          periodType: body.periodType === 'quarterly' ? 'quarterly' : 'monthly',
          autoText: String(body.autoText || '').slice(0, 12000),
          editedText: String(body.editedText || '').slice(0, 12000),
          updatedAt: nowIso,
        },
      };
      const updated = { ...snap, savedReports, updatedAt: nowIso };
      saveLocalState(updated);
      res.json({ ok: true, persisted: 'server', savedReports });
      return;
    }

    if (configuredSecret) {
      const provided = String(req.headers['x-admin-secret'] || body.adminSecret || '').trim();
      if (provided !== configuredSecret) {
        res.status(403).json({ error: '관리자 승인 암호가 일치하지 않습니다.' });
        return;
      }
    }

    if (body.action === 'approve-threshold') {
      const updated = approveThresholdChange(snap, body);
      saveLocalState(updated);
      res.json({
        ok: true,
        persisted: 'server',
        approvedThresholds: updated.approvedThresholds,
        thresholdHistory: updated.thresholdHistory,
      });
      return;
    }

    if (body.action === 'restore-backup') {
      if (!memBackup) {
        res.status(404).json({ error: '복구할 1세대 백업(backup_prev.json)이 아직 존재하지 않습니다.' });
        return;
      }
      const restoredBase = ensureSnapshotDefaults(memBackup, process.env);
      const guard = validateMergedSnapshot(snap, restoredBase);
      if (!guard.ok) {
        res.status(409).json({ error: `백업 검증 실패: ${guard.reason}` });
        return;
      }
      const nowIso = new Date().toISOString();
      const prevBk = createBackupPayload(snap, '관리자 복구 직전 스냅샷 자동 보관');
      const restored = {
        ...restoredBase,
        backupMeta: prevBk.backupMeta,
        mergeGuardStatus: {
          ...guard,
          reason: `관리자 1세대 백업 복구 완료 (${nowIso.slice(0, 16).replace('T', ' ')} UTC)`,
        },
        syncLogs: appendSyncLog(snap, {
          time: nowIso,
          target: 'portmis',
          ok: true,
          fetchedCount: restoredBase.voyages.length,
          message: `관리자 복구 완료: backup_prev(${restoredBase.voyages.length}항차)로 되돌림`,
        }),
        updatedAt: nowIso,
      };
      saveLocalState(restored, prevBk.backupPayload);
      res.json({ ok: true, persisted: 'server', snapshot: restored });
      return;
    }

    res.status(400).json({ error: `지원하지 않는 action입니다: ${body.action}` });
  } catch (err) {
    res.status(400).json({ error: err?.message || '관리자 작업 실패' });
  }
});

const distDir = path.join(__dirname, 'dist');
app.use(express.static(distDir));
app.get('/{*splat}', (_req, res) => {
  res.sendFile(path.join(distDir, 'index.html'));
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`Jeju VTS local verification server listening at http://localhost:${PORT}`);
});

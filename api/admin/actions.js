import {
  appendSyncLog,
  approveThresholdChange,
  commitFileToDataBranch,
  createBackupPayload,
  ensureSnapshotDefaults,
  loadBackupSnapshot,
  loadLatestSnapshot,
  validateMergedSnapshot,
} from '../../lib/vtsSyncCore.js';

function checkAdminSecret(req) {
  const configuredSecret = (process.env.ADMIN_ACTION_SECRET || '').trim();
  if (!configuredSecret) return true;
  const provided = String(req.headers['x-admin-secret'] || req.body?.adminSecret || '').trim();
  return provided === configuredSecret;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'POST 메서드만 허용됩니다.' });
    return;
  }
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const { action } = body;

    // 1) Save edited monthly/quarterly report draft (operator action, separated from auto text)
    if (action === 'save-report') {
      const { periodKey, periodType, autoText, editedText } = body;
      if (!periodKey || typeof editedText !== 'string') {
        res.status(400).json({ error: '기간 키와 수정된 보고서 본문이 필요합니다.' });
        return;
      }
      const { snapshot } = await loadLatestSnapshot(process.env);
      const nowIso = new Date().toISOString();
      const savedReports = {
        ...(snapshot.savedReports || {}),
        [String(periodKey).slice(0, 20)]: {
          periodKey: String(periodKey).slice(0, 20),
          periodType: periodType === 'quarterly' ? 'quarterly' : 'monthly',
          autoText: String(autoText || '').slice(0, 12000),
          editedText: String(editedText).slice(0, 12000),
          updatedAt: nowIso,
        },
      };
      const updated = { ...snapshot, savedReports, updatedAt: nowIso };
      let persisted = false;
      if ((process.env.GITHUB_DATA_TOKEN || '').trim()) {
        try {
          await commitFileToDataBranch({
            filePath: 'liveSnapshot.json',
            contentObj: updated,
            message: `chore(data): save edited period report (${periodKey})`,
            env: process.env,
          });
          persisted = true;
        } catch {
          persisted = false;
        }
      }
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({
        ok: true,
        persisted: persisted ? 'server' : 'local',
        savedReports,
      });
      return;
    }

    // Admin-protected actions below
    if (!checkAdminSecret(req)) {
      res.status(403).json({ error: '관리자 승인 암호(ADMIN_ACTION_SECRET)가 일치하지 않습니다.' });
      return;
    }

    // 2) Manual admin approval for warning threshold change
    if (action === 'approve-threshold') {
      const { key, newValue, reason, approverNote } = body;
      const { snapshot } = await loadLatestSnapshot(process.env);
      const updated = approveThresholdChange(snapshot, { key, newValue, reason, approverNote });
      let persisted = false;
      if ((process.env.GITHUB_DATA_TOKEN || '').trim()) {
        try {
          await commitFileToDataBranch({
            filePath: 'liveSnapshot.json',
            contentObj: updated,
            message: `chore(data): admin approved threshold ${key}=${newValue}`,
            env: process.env,
          });
          persisted = true;
        } catch {
          persisted = false;
        }
      }
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({
        ok: true,
        persisted: persisted ? 'server' : 'local',
        approvedThresholds: updated.approvedThresholds,
        thresholdHistory: updated.thresholdHistory,
      });
      return;
    }

    // 3) Admin restore from 1-generation backup_prev
    if (action === 'restore-backup') {
      const { snapshot: current } = await loadLatestSnapshot(process.env);
      const backupRaw = await loadBackupSnapshot(process.env);
      if (!backupRaw) {
        res.status(404).json({ error: '복구할 1세대 백업(backup_prev.json)이 아직 존재하지 않습니다.' });
        return;
      }

      const restoredBase = ensureSnapshotDefaults(backupRaw, process.env);
      const guard = validateMergedSnapshot(current, restoredBase);
      if (!guard.ok) {
        res.status(409).json({
          error: `백업 파일 무결성 검증 실패로 복구를 중단했습니다: ${guard.reason}`,
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const prevBk = createBackupPayload(current, '관리자 복구 직전 스냅샷 자동 보관');
      const restored = {
        ...restoredBase,
        backupMeta: prevBk.backupMeta,
        mergeGuardStatus: {
          ...guard,
          reason: `관리자 1세대 백업 복구 완료 (${nowIso.slice(0, 16).replace('T', ' ')} UTC)`,
        },
        syncLogs: appendSyncLog(current, {
          time: nowIso,
          target: 'portmis',
          ok: true,
          fetchedCount: restoredBase.voyages.length,
          message: `관리자 복구 완료: backup_prev(${restoredBase.voyages.length}항차)로 되돌림`,
        }),
        updatedAt: nowIso,
      };

      let persisted = false;
      if ((process.env.GITHUB_DATA_TOKEN || '').trim()) {
        await commitFileToDataBranch({
          filePath: 'backup_prev.json',
          contentObj: prevBk.backupPayload,
          message: `chore(data): swap backup_prev before admin restore`,
          env: process.env,
        });
        await commitFileToDataBranch({
          filePath: 'liveSnapshot.json',
          contentObj: restored,
          message: `chore(data): admin restore from backup_prev`,
          env: process.env,
        });
        persisted = true;
      }

      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({
        ok: true,
        persisted: persisted ? 'server' : 'local',
        snapshot: restored,
      });
      return;
    }

    res.status(400).json({ error: `지원하지 않는 action입니다: ${action}` });
  } catch (err) {
    res.status(400).json({ error: err?.message || '관리자 작업 처리 실패' });
  }
}

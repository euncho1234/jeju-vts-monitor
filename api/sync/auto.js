import {
  commitFileToDataBranch,
  loadLatestSnapshot,
  runAutoSyncCycle,
} from '../../lib/vtsSyncCore.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'POST 메서드만 허용됩니다.' });
    return;
  }
  try {
    const { snapshot } = await loadLatestSnapshot(process.env);
    const { snapshot: updated, backupPayload } = await runAutoSyncCycle({
      snapshot,
      force: true,
      env: process.env,
    });

    let persisted = false;
    if ((process.env.GITHUB_DATA_TOKEN || '').trim()) {
      try {
        if (backupPayload) {
          await commitFileToDataBranch({
            filePath: 'backup_prev.json',
            contentObj: backupPayload,
            message: `chore(data): pre-merge backup_prev (${new Date().toISOString()})`,
            env: process.env,
          });
        }
        await commitFileToDataBranch({
          filePath: 'liveSnapshot.json',
          contentObj: updated,
          message: `chore(data): manual force auto-sync (${new Date().toISOString()})`,
          env: process.env,
        });
        persisted = true;
      } catch {
        persisted = false;
      }
    }

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ ok: true, persisted, snapshot: updated });
  } catch (err) {
    res.status(500).json({ error: err?.message || '자동 동기화 실행 실패' });
  }
}

import {
  commitFileToDataBranch,
  loadLatestSnapshot,
  runAutoSyncCycle,
} from '../lib/vtsSyncCore.js';

export default async function handler(_req, res) {
  try {
    const { snapshot, source } = await loadLatestSnapshot(process.env);
    const { snapshot: freshSnapshot, backupPayload, changed } = await runAutoSyncCycle({
      snapshot,
      force: false,
      env: process.env,
    });

    if (changed && (process.env.GITHUB_DATA_TOKEN || '').trim()) {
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
          contentObj: freshSnapshot,
          message: `chore(data): auto-sync snapshot (${new Date().toISOString()})`,
          env: process.env,
        });
      } catch {
        // Non-fatal: still return updated snapshot cleanly
      }
    }

    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=1800');
    res.status(200).json({
      ...freshSnapshot,
      _dataSource: source,
      _serverPersistenceConfigured: Boolean((process.env.GITHUB_DATA_TOKEN || '').trim()),
      _adminSecretConfigured: Boolean((process.env.ADMIN_ACTION_SECRET || '').trim()),
    });
  } catch (err) {
    res.status(500).json({ error: err?.message || '스냅샷 데이터를 불러오지 못했습니다.' });
  }
}

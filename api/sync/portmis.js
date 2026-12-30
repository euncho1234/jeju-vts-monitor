import {
  commitFileToDataBranch,
  loadLatestSnapshot,
  runManualPortMisSync,
} from '../../lib/vtsSyncCore.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'POST 메서드만 허용됩니다.' });
    return;
  }
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const { serviceKey, startDate, endDate, ports = ['900', '901'] } = body;
    const { snapshot } = await loadLatestSnapshot(process.env);
    const result = await runManualPortMisSync({
      snapshot,
      serviceKey,
      startDate,
      endDate,
      ports,
      env: process.env,
    });

    if (result.aborted) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(409).json({
        ok: false,
        aborted: true,
        error: result.guard.reason,
        guard: result.guard,
        snapshot: result.snapshot,
      });
      return;
    }

    let persisted = false;
    if ((process.env.GITHUB_DATA_TOKEN || '').trim()) {
      try {
        if (result.backupPayload) {
          await commitFileToDataBranch({
            filePath: 'backup_prev.json',
            contentObj: result.backupPayload,
            message: `chore(data): pre-merge backup_prev before manual Port-MIS sync`,
            env: process.env,
          });
        }
        await commitFileToDataBranch({
          filePath: 'liveSnapshot.json',
          contentObj: result.snapshot,
          message: `chore(data): manual Port-MIS sync (${startDate}~${endDate})`,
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
      persisted,
      fetchedCount: result.fetchedCount,
      totalVoyages: result.totalVoyages,
      portMisUpdatedAt: result.portMisUpdatedAt,
      snapshot: result.snapshot,
    });
  } catch (err) {
    res.status(502).json({ error: err?.message || 'Port-MIS API 동기화에 실패했습니다.' });
  }
}

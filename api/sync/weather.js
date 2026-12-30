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
    const { snapshot: updated } = await runAutoSyncCycle({
      snapshot,
      force: true,
      targets: ['weather'],
      env: process.env,
    });

    if ((process.env.GITHUB_DATA_TOKEN || '').trim()) {
      try {
        await commitFileToDataBranch({
          filePath: 'liveSnapshot.json',
          contentObj: updated,
          message: `chore(data): weather sync (${new Date().toISOString()})`,
          env: process.env,
        });
      } catch {
        // non-fatal
      }
    }

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      ok: true,
      weatherUpdatedAt: updated.weatherUpdatedAt,
      liveSeaConditions: updated.liveSeaConditions,
      syncLogs: updated.syncLogs,
      dailyObservationLogs: updated.dailyObservationLogs,
    });
  } catch (err) {
    res.status(500).json({ error: err?.message || '해양기상 갱신 실패' });
  }
}

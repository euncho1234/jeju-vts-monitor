import {
  applyAnonymousFeedback,
  commitFileToDataBranch,
  loadLatestSnapshot,
} from '../lib/vtsSyncCore.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'POST 메서드만 허용됩니다.' });
    return;
  }
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const { clientId, alertId, dutyDate, category, verdict, headline } = body;
    const { snapshot } = await loadLatestSnapshot(process.env);
    const { action, snapshot: updated } = applyAnonymousFeedback(snapshot, {
      clientId,
      alertId,
      dutyDate,
      category,
      verdict,
      headline,
    });

    let persisted = false;
    if (action !== 'unchanged' && (process.env.GITHUB_DATA_TOKEN || '').trim()) {
      try {
        await commitFileToDataBranch({
          filePath: 'liveSnapshot.json',
          contentObj: updated,
          message: `chore(data): anonymous alert feedback (${category}:${verdict})`,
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
      action,
      persisted: persisted ? 'server' : 'local',
      alertFeedbackRecords: updated.alertFeedbackRecords,
      dailyObservationLogs: updated.dailyObservationLogs,
    });
  } catch (err) {
    res.status(400).json({ error: err?.message || '피드백 처리 실패' });
  }
}

import { loadLatestSnapshot } from '../../lib/vtsSyncCore.js';

export default async function handler(_req, res) {
  try {
    const { snapshot, source } = await loadLatestSnapshot(process.env);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      source,
      syncLogs: snapshot.syncLogs || [],
      dailyObservationLogs: snapshot.dailyObservationLogs || [],
      portMisAutoSync: snapshot.portMisAutoSync,
      kmaWarningStatus: snapshot.kmaWarningStatus,
      ferryStatus: snapshot.ferryStatus,
      tideCurrentStatus: snapshot.tideCurrentStatus,
      backupMeta: snapshot.backupMeta,
      mergeGuardStatus: snapshot.mergeGuardStatus,
      weatherUpdatedAt: snapshot.weatherUpdatedAt,
      portMisUpdatedAt: snapshot.portMisUpdatedAt,
    });
  } catch (err) {
    res.status(500).json({ error: err?.message || '동기화 로그 조회 실패' });
  }
}

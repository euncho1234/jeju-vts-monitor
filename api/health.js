import { buildHealthReport, loadLatestSnapshot } from '../lib/vtsSyncCore.js';

export default async function handler(_req, res) {
  try {
    const { snapshot, source } = await loadLatestSnapshot(process.env);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(buildHealthReport(snapshot, source, process.env));
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(500).json({ ok: false, error: err?.message || '상태 확인 실패' });
  }
}

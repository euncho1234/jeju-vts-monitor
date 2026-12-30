import { loadLatestSnapshot } from '../lib/vtsSyncCore.js';

export default async function handler(_req, res) {
  try {
    // Always return the latest data-live snapshot immediately (< 0.3s) without blocking
    // on slow upstream government APIs. 30-min unattended refresh runs via GitHub Actions,
    // and on-demand manual refresh runs via POST /api/sync/auto.
    const { snapshot, source } = await loadLatestSnapshot(process.env);

    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
    res.status(200).json({
      ...snapshot,
      _dataSource: source,
      _serverPersistenceConfigured: Boolean((process.env.GITHUB_DATA_TOKEN || '').trim()),
      _adminSecretConfigured: Boolean((process.env.ADMIN_ACTION_SECRET || '').trim()),
    });
  } catch (err) {
    res.status(500).json({ error: err?.message || '스냅샷 데이터를 불러오지 못했습니다.' });
  }
}

import { getLiveSnapshotRawUrl, resolveApiKeys } from '../lib/vtsSyncCore.js';

export default async function handler(_req, res) {
  const keys = resolveApiKeys(process.env);
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    ok: true,
    service: 'jeju-vts-vercel',
    runtime: 'vercel-serverless',
    liveDataUrl: getLiveSnapshotRawUrl(process.env),
    portMisAutoConfigured: Boolean(keys.dataGoKr),
    kmaConfigured: Boolean(keys.kma),
    komsaConfigured: Boolean(keys.komsa),
    khoaConfigured: Boolean(keys.khoa),
    serverPersistenceConfigured: Boolean((process.env.GITHUB_DATA_TOKEN || '').trim()),
    adminSecretConfigured: Boolean((process.env.ADMIN_ACTION_SECRET || '').trim()),
  });
}

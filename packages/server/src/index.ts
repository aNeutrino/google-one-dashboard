import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import {
  ULTRA_SERVICE_CATALOG,
  type AppSettings,
  type BackupBundle,
  type CloudCreditGrant,
  type DashboardStateResponse,
  type MemberRole,
  type QuotaMetric
} from '@g1/shared';
import {
  createOrUpdateMember,
  deleteCreditGrant,
  deleteMember,
  exportBackup,
  getSettings,
  importBackup,
  listCreditGrants,
  listMembers,
  listQuotas,
  listStandups,
  saveSettings,
  seedInitialDefaultsIfEmpty,
  upsertCreditGrant,
  upsertQuotaMetric
} from './db.js';
import {
  buildGoogleAuthUrl,
  handleGoogleOAuthCallback,
  isGoogleOAuthConfigured,
  syncDriveStorageQuota
} from './oauth.js';
import { launchInteractiveWebLogin, syncWebQuotasHeadless } from './playwrightSync.js';
import { generateGitStandup, isGeminiStandupConfigured } from './standup.js';

seedInitialDefaultsIfEmpty();

const app = Fastify({ logger: true });
await app.register(cors, { origin: true });

app.get('/api/state', async (): Promise<DashboardStateResponse> => {
  const settings = getSettings();
  const services = ULTRA_SERVICE_CATALOG.filter(
    (s) => s.id !== 'standalone_anthropic' || settings.enableStandaloneAnthropicCard
  );

  return {
    settings,
    members: listMembers(),
    services,
    quotas: listQuotas(),
    creditGrants: listCreditGrants(),
    recentStandups: listStandups(15),
    oauthConfigured: isGoogleOAuthConfigured(),
    geminiKeyConfigured: isGeminiStandupConfigured()
  };
});

app.put('/api/settings', async (req) => {
  const body = req.body as Partial<AppSettings>;
  return saveSettings(body);
});

app.post('/api/members', async (req) => {
  const body = req.body as {
    id?: string;
    name: string;
    email: string;
    role: MemberRole;
    badgeColor: string;
    browserLabel?: string;
  };
  return createOrUpdateMember(body);
});

app.delete('/api/members/:id', async (req) => {
  const { id } = req.params as { id: string };
  deleteMember(id);
  return { ok: true };
});

app.post('/api/quotas', async (req) => {
  const body = req.body as {
    serviceId: string;
    memberId: string | null;
    metricKey: string;
    label: string;
    usedValue: number;
    limitValue: number;
    unit: QuotaMetric['unit'];
    resetAt?: string | null;
    source?: QuotaMetric['source'];
  };
  return upsertQuotaMetric({
    ...body,
    source: body.source || 'manual'
  });
});

app.post('/api/credits/grants', async (req) => {
  const body = req.body as Omit<CloudCreditGrant, 'id'> & { id?: string };
  return upsertCreditGrant(body);
});

app.delete('/api/credits/grants/:id', async (req) => {
  const { id } = req.params as { id: string };
  deleteCreditGrant(id);
  return { ok: true };
});

// Persistent Google OAuth 2.0 /login flow
app.get('/api/auth/google/start', async (req, reply) => {
  const { memberId } = req.query as { memberId: string };
  if (!memberId) return reply.status(400).send({ error: 'memberId is required' });
  const url = buildGoogleAuthUrl(memberId);
  return reply.redirect(url);
});

app.get('/api/auth/google/callback', async (req, reply) => {
  const { code, state } = req.query as { code?: string; state?: string };
  if (!code || !state) {
    return reply.status(400).send({ error: 'Missing OAuth code or state' });
  }
  await handleGoogleOAuthCallback(code, state);
  const uiBase = process.env.PUBLIC_BASE_URL || 'http://localhost:5173';
  return reply.redirect(`${uiBase}?oauth=connected&memberId=${encodeURIComponent(state)}`);
});

app.post('/api/sync/drive/:memberId', async (req) => {
  const { memberId } = req.params as { memberId: string };
  return syncDriveStorageQuota(memberId);
});

// Persistent Playwright browser session login & sync
app.post('/api/sessions/:memberId/login', async (req) => {
  const { memberId } = req.params as { memberId: string };
  return launchInteractiveWebLogin(memberId);
});

app.post('/api/sessions/:memberId/sync', async (req) => {
  const { memberId } = req.params as { memberId: string };
  return syncWebQuotasHeadless(memberId);
});

// CLI hook / Browser bookmarklet telemetry ingestion
app.post('/api/telemetry/ingest', async (req) => {
  const body = req.body as {
    metrics: Array<{
      serviceId: string;
      memberId: string | null;
      metricKey: string;
      label: string;
      usedValue: number;
      limitValue: number;
      unit: QuotaMetric['unit'];
      resetAt?: string | null;
      source?: QuotaMetric['source'];
    }>;
  };
  const updated = (body.metrics || []).map((m) =>
    upsertQuotaMetric({ ...m, source: m.source || 'cli_hook' })
  );
  return { count: updated.length, updated };
});

// Daily Standup Generator (consumes monthly Cloud Gen AI / AI Studio credits)
app.post('/api/standup/generate', async (req) => {
  const body = req.body as {
    memberId: string;
    repoPath: string;
    sinceHours?: number;
    authorFilter?: string;
    includeDiagram?: boolean;
  };
  return generateGitStandup({
    memberId: body.memberId,
    repoPath: body.repoPath,
    sinceHours: body.sinceHours || 24,
    authorFilter: body.authorFilter,
    includeDiagram: body.includeDiagram ?? true
  });
});

// Backup Export / Import
app.get('/api/backup/export', async (req, reply) => {
  const { includeSecrets } = req.query as { includeSecrets?: string };
  const bundle = exportBackup(includeSecrets === 'true');
  reply.header('Content-Disposition', `attachment; filename="google-one-dashboard-backup-${Date.now()}.json"`);
  return bundle;
});

app.post('/api/backup/import', async (req) => {
  const bundle = req.body as BackupBundle;
  if (!bundle || bundle.schemaVersion !== 1) {
    throw new Error('Unsupported backup bundle format');
  }
  importBackup(bundle);
  return { ok: true };
});

// Serve production Vite build when available
const webDistPath = path.resolve(process.cwd(), '../web/dist');
if (fs.existsSync(webDistPath)) {
  await app.register(fastifyStatic, { root: webDistPath });
  app.setNotFoundHandler((_req, reply) => reply.sendFile('index.html'));
}

const port = Number(process.env.PORT || 3080);
const host = process.env.HOST || '127.0.0.1';
await app.listen({ port, host });
console.log(`Google One Dashboard API listening on http://${host}:${port}`);

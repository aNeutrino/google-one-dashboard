import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  AppSettings,
  BackupBundle,
  CloudCreditGrant,
  FamilyMember,
  MemberRole,
  QuotaMetric,
  StandupReport
} from '@g1/shared';

const DATA_DIR = path.resolve(process.cwd(), '../../data');
const ALT_DATA_DIR = path.resolve(process.cwd(), 'data');
export const RESOLVED_DATA_DIR = fs.existsSync(path.resolve(process.cwd(), 'packages'))
  ? ALT_DATA_DIR
  : DATA_DIR;

fs.mkdirSync(RESOLVED_DATA_DIR, { recursive: true, mode: 0o700 });
fs.mkdirSync(path.join(RESOLVED_DATA_DIR, 'browser-profiles'), { recursive: true, mode: 0o700 });

const DB_PATH = path.join(RESOLVED_DATA_DIR, 'dashboard.sqlite');
export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS members (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL CHECK(role IN ('manager', 'adult', 'child')),
    badge_color TEXT NOT NULL DEFAULT '#f59e0b',
    browser_label TEXT,
    web_session_synced_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS oauth_credentials (
    member_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    encrypted_payload TEXT NOT NULL,
    scopes TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    PRIMARY KEY (member_id, provider),
    FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS quota_metrics (
    id TEXT PRIMARY KEY,
    service_id TEXT NOT NULL,
    member_id TEXT,
    metric_key TEXT NOT NULL,
    label TEXT NOT NULL,
    used_value REAL NOT NULL,
    limit_value REAL NOT NULL,
    unit TEXT NOT NULL,
    reset_at TEXT,
    source TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_quota_unique
    ON quota_metrics(service_id, COALESCE(member_id, '__SHARED__'), metric_key);

  CREATE TABLE IF NOT EXISTS cloud_credit_grants (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    credit_id TEXT,
    currency TEXT NOT NULL DEFAULT 'PLN',
    original_amount REAL NOT NULL,
    remaining_amount REAL NOT NULL,
    granted_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    billing_account_id TEXT,
    always_use_account INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS standup_reports (
    id TEXT PRIMARY KEY,
    member_id TEXT NOT NULL,
    repo_path TEXT NOT NULL,
    branch TEXT NOT NULL,
    since_hours INTEGER NOT NULL,
    commit_count INTEGER NOT NULL,
    markdown TEXT NOT NULL,
    svg_diagram TEXT,
    model_used TEXT NOT NULL,
    provider_mode TEXT NOT NULL,
    prompt_tokens INTEGER NOT NULL,
    output_tokens INTEGER NOT NULL,
    estimated_cost_usd REAL NOT NULL,
    created_at TEXT NOT NULL
  );
`);

const DEFAULT_SETTINGS: AppSettings = {
  planTier: 'ultra_5x_20tb',
  planPricePln: 469.99,
  enableStandaloneAnthropicCard: true,
  gcpBillingAccountId: '',
  gcpProjectName: '',
  geminiProviderMode: (process.env.GEMINI_PROVIDER_MODE as 'aistudio' | 'vertex') || 'aistudio'
};

export function getSettings(): AppSettings {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get('app_settings') as { value: string } | undefined;
  if (!row) {
    saveSettings(DEFAULT_SETTINGS);
    return DEFAULT_SETTINGS;
  }
  return { ...DEFAULT_SETTINGS, ...JSON.parse(row.value) };
}

export function saveSettings(next: Partial<AppSettings>): AppSettings {
  const current = (() => {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get('app_settings') as { value: string } | undefined;
    return row ? { ...DEFAULT_SETTINGS, ...JSON.parse(row.value) } : DEFAULT_SETTINGS;
  })();
  const merged: AppSettings = { ...current, ...next };
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run('app_settings', JSON.stringify(merged));
  return merged;
}

export function seedInitialDefaultsIfEmpty(): void {
  const count = (db.prepare('SELECT COUNT(*) as c FROM members').get() as { c: number }).c;
  if (count > 0) return;

  const now = new Date().toISOString();
  const managerId = crypto.randomUUID();
  const memberId = crypto.randomUUID();

  const insertMember = db.prepare(`
    INSERT INTO members (id, name, email, role, badge_color, browser_label, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  insertMember.run(managerId, 'Family Manager', 'manager@example.com', 'manager', '#f59e0b', 'Mango Browser', now);
  insertMember.run(memberId, 'Family Member', 'member@example.com', 'adult', '#92400e', 'Brown Browser', now);

  // Seed default shared & per-user quota placeholders so UI bars render immediately
  upsertQuotaMetric({
    serviceId: 'google_one_storage',
    memberId: null,
    metricKey: 'storage_bytes',
    label: 'Shared 20 TB Storage Pool',
    usedValue: 0,
    limitValue: 20 * 1024 ** 4,
    unit: 'bytes',
    source: 'manual'
  });

  upsertQuotaMetric({
    serviceId: 'google_flow_credits',
    memberId: null,
    metricKey: 'monthly_ai_credits',
    label: 'Shared Monthly AI / Flow Credits',
    usedValue: 0,
    limitValue: 10000,
    unit: 'credits',
    source: 'manual'
  });

  for (const mId of [managerId, memberId]) {
    upsertQuotaMetric({
      serviceId: 'gemini_web',
      memberId: mId,
      metricKey: 'current_5h_pct',
      label: 'Current Usage (5h Refresh Window)',
      usedValue: 0,
      limitValue: 100,
      unit: 'pct',
      source: 'manual'
    });
    upsertQuotaMetric({
      serviceId: 'gemini_web',
      memberId: mId,
      metricKey: 'weekly_pct',
      label: 'Weekly Compute Cap (7d)',
      usedValue: 0,
      limitValue: 100,
      unit: 'pct',
      source: 'manual'
    });
    upsertQuotaMetric({
      serviceId: 'antigravity_ide',
      memberId: mId,
      metricKey: 'gemini_5h_pct',
      label: 'Antigravity Gemini 4 (5h Window)',
      usedValue: 0,
      limitValue: 100,
      unit: 'pct',
      source: 'manual'
    });
    upsertQuotaMetric({
      serviceId: 'antigravity_ide',
      memberId: mId,
      metricKey: 'claude_5h_pct',
      label: 'Antigravity Claude Sonnet/Opus (5h Window)',
      usedValue: 0,
      limitValue: 100,
      unit: 'pct',
      source: 'manual'
    });
  }

  upsertQuotaMetric({
    serviceId: 'standalone_anthropic',
    memberId: null,
    metricKey: 'claude_cli_weekly_pct',
    label: 'Shared Anthropic CLI Weekly Cap',
    usedValue: 0,
    limitValue: 100,
    unit: 'pct',
    source: 'manual'
  });
}

export function listMembers(): FamilyMember[] {
  const rows = db.prepare(`
    SELECT m.*,
           c.scopes AS oauth_scopes
    FROM members m
    LEFT JOIN oauth_credentials c
      ON c.member_id = m.id AND c.provider = 'google'
    ORDER BY CASE m.role WHEN 'manager' THEN 0 WHEN 'adult' THEN 1 ELSE 2 END, m.created_at ASC
  `).all() as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    email: String(r.email),
    role: r.role as MemberRole,
    badgeColor: String(r.badge_color),
    browserLabel: r.browser_label ? String(r.browser_label) : undefined,
    oauthConnected: Boolean(r.oauth_scopes !== null && r.oauth_scopes !== undefined),
    oauthScopes: r.oauth_scopes ? String(r.oauth_scopes).split(' ').filter(Boolean) : [],
    webSessionSyncedAt: r.web_session_synced_at ? String(r.web_session_synced_at) : null,
    createdAt: String(r.created_at)
  }));
}

export function createOrUpdateMember(input: {
  id?: string;
  name: string;
  email: string;
  role: MemberRole;
  badgeColor: string;
  browserLabel?: string;
}): FamilyMember {
  const now = new Date().toISOString();
  const id = input.id || crypto.randomUUID();
  const existing = db.prepare('SELECT id FROM members WHERE id = ?').get(id);
  if (existing) {
    db.prepare(`
      UPDATE members
      SET name = ?, email = ?, role = ?, badge_color = ?, browser_label = ?
      WHERE id = ?
    `).run(input.name.trim(), input.email.trim().toLowerCase(), input.role, input.badgeColor, input.browserLabel || null, id);
  } else {
    db.prepare(`
      INSERT INTO members (id, name, email, role, badge_color, browser_label, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, input.name.trim(), input.email.trim().toLowerCase(), input.role, input.badgeColor, input.browserLabel || null, now);
  }
  const found = listMembers().find((m) => m.id === id);
  if (!found) throw new Error('Member save failed');
  return found;
}

export function deleteMember(id: string): void {
  db.prepare('DELETE FROM quota_metrics WHERE member_id = ?').run(id);
  db.prepare('DELETE FROM members WHERE id = ?').run(id);
}

export function listQuotas(): QuotaMetric[] {
  const rows = db.prepare('SELECT * FROM quota_metrics ORDER BY service_id, metric_key').all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    serviceId: String(r.service_id),
    memberId: r.member_id ? String(r.member_id) : null,
    metricKey: String(r.metric_key),
    label: String(r.label),
    usedValue: Number(r.used_value),
    limitValue: Number(r.limit_value),
    unit: r.unit as QuotaMetric['unit'],
    resetAt: r.reset_at ? String(r.reset_at) : null,
    source: r.source as QuotaMetric['source'],
    updatedAt: String(r.updated_at)
  }));
}

export function upsertQuotaMetric(input: {
  serviceId: string;
  memberId: string | null;
  metricKey: string;
  label: string;
  usedValue: number;
  limitValue: number;
  unit: QuotaMetric['unit'];
  resetAt?: string | null;
  source: QuotaMetric['source'];
}): QuotaMetric {
  const now = new Date().toISOString();
  const existing = db.prepare(`
    SELECT id FROM quota_metrics
    WHERE service_id = ? AND COALESCE(member_id, '__SHARED__') = COALESCE(?, '__SHARED__') AND metric_key = ?
  `).get(input.serviceId, input.memberId, input.metricKey) as { id: string } | undefined;

  const id = existing?.id || crypto.randomUUID();
  if (existing) {
    db.prepare(`
      UPDATE quota_metrics
      SET label = ?, used_value = ?, limit_value = ?, unit = ?, reset_at = ?, source = ?, updated_at = ?
      WHERE id = ?
    `).run(input.label, input.usedValue, input.limitValue, input.unit, input.resetAt || null, input.source, now, id);
  } else {
    db.prepare(`
      INSERT INTO quota_metrics (id, service_id, member_id, metric_key, label, used_value, limit_value, unit, reset_at, source, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, input.serviceId, input.memberId, input.metricKey, input.label, input.usedValue, input.limitValue, input.unit, input.resetAt || null, input.source, now);
  }
  return listQuotas().find((q) => q.id === id)!;
}

export function listCreditGrants(): CloudCreditGrant[] {
  const rows = db.prepare('SELECT * FROM cloud_credit_grants ORDER BY expires_at ASC').all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    label: String(r.label),
    creditId: r.credit_id ? String(r.credit_id) : undefined,
    currency: r.currency as CloudCreditGrant['currency'],
    originalAmount: Number(r.original_amount),
    remainingAmount: Number(r.remaining_amount),
    grantedAt: String(r.granted_at),
    expiresAt: String(r.expires_at),
    billingAccountId: r.billing_account_id ? String(r.billing_account_id) : undefined,
    alwaysUseAccount: Boolean(r.always_use_account)
  }));
}

export function upsertCreditGrant(input: Omit<CloudCreditGrant, 'id'> & { id?: string }): CloudCreditGrant {
  const id = input.id || crypto.randomUUID();
  db.prepare(`
    INSERT INTO cloud_credit_grants (id, label, credit_id, currency, original_amount, remaining_amount, granted_at, expires_at, billing_account_id, always_use_account)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      label = excluded.label,
      credit_id = excluded.credit_id,
      currency = excluded.currency,
      original_amount = excluded.original_amount,
      remaining_amount = excluded.remaining_amount,
      granted_at = excluded.granted_at,
      expires_at = excluded.expires_at,
      billing_account_id = excluded.billing_account_id,
      always_use_account = excluded.always_use_account
  `).run(
    id,
    input.label,
    input.creditId || null,
    input.currency,
    input.originalAmount,
    input.remainingAmount,
    input.grantedAt,
    input.expiresAt,
    input.billingAccountId || null,
    input.alwaysUseAccount ? 1 : 0
  );
  return listCreditGrants().find((g) => g.id === id)!;
}

export function deleteCreditGrant(id: string): void {
  db.prepare('DELETE FROM cloud_credit_grants WHERE id = ?').run(id);
}

export function saveOAuthCredential(memberId: string, provider: string, encryptedPayload: string, scopes: string): void {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO oauth_credentials (member_id, provider, encrypted_payload, scopes, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(member_id, provider) DO UPDATE SET
      encrypted_payload = excluded.encrypted_payload,
      scopes = excluded.scopes,
      updated_at = excluded.updated_at
  `).run(memberId, provider, encryptedPayload, scopes, now);
}

export function getOAuthCredential(memberId: string, provider: string): { encryptedPayload: string; scopes: string } | null {
  const row = db.prepare('SELECT encrypted_payload, scopes FROM oauth_credentials WHERE member_id = ? AND provider = ?')
    .get(memberId, provider) as { encrypted_payload: string; scopes: string } | undefined;
  return row ? { encryptedPayload: row.encrypted_payload, scopes: row.scopes } : null;
}

export function listStandups(limit = 20): StandupReport[] {
  const rows = db.prepare('SELECT * FROM standup_reports ORDER BY created_at DESC LIMIT ?').all(limit) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    memberId: String(r.member_id),
    repoPath: String(r.repo_path),
    branch: String(r.branch),
    sinceHours: Number(r.since_hours),
    commitCount: Number(r.commit_count),
    markdown: String(r.markdown),
    svgDiagram: r.svg_diagram ? String(r.svg_diagram) : null,
    modelUsed: String(r.model_used),
    providerMode: r.provider_mode as 'aistudio' | 'vertex',
    promptTokens: Number(r.prompt_tokens),
    outputTokens: Number(r.output_tokens),
    estimatedCostUsd: Number(r.estimated_cost_usd),
    createdAt: String(r.created_at)
  }));
}

export function insertStandup(report: Omit<StandupReport, 'id' | 'createdAt'>): StandupReport {
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  db.prepare(`
    INSERT INTO standup_reports (
      id, member_id, repo_path, branch, since_hours, commit_count, markdown, svg_diagram,
      model_used, provider_mode, prompt_tokens, output_tokens, estimated_cost_usd, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    report.memberId,
    report.repoPath,
    report.branch,
    report.sinceHours,
    report.commitCount,
    report.markdown,
    report.svgDiagram || null,
    report.modelUsed,
    report.providerMode,
    report.promptTokens,
    report.outputTokens,
    report.estimatedCostUsd,
    createdAt
  );
  return listStandups(1)[0];
}

export function exportBackup(includeSecrets: boolean): BackupBundle {
  const members = listMembers().map(({ oauthConnected: _oc, oauthScopes: _os, ...rest }) => rest);
  const bundle: BackupBundle = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    includesSecrets: includeSecrets,
    settings: getSettings(),
    members,
    quotas: listQuotas(),
    creditGrants: listCreditGrants(),
    standups: listStandups(100)
  };
  if (includeSecrets) {
    const creds = db.prepare('SELECT member_id, provider, encrypted_payload, scopes, updated_at FROM oauth_credentials').all() as Array<Record<string, string>>;
    bundle.encryptedCredentials = creds.map((c) => ({
      memberId: c.member_id,
      provider: c.provider,
      encryptedPayload: c.encrypted_payload,
      scopes: c.scopes,
      updatedAt: c.updated_at
    }));
  }
  return bundle;
}

export function importBackup(bundle: BackupBundle): void {
  const tx = db.transaction(() => {
    saveSettings(bundle.settings);

    db.prepare('DELETE FROM quota_metrics').run();
    db.prepare('DELETE FROM cloud_credit_grants').run();
    db.prepare('DELETE FROM standup_reports').run();
    db.prepare('DELETE FROM members').run();

    for (const m of bundle.members) {
      db.prepare(`
        INSERT INTO members (id, name, email, role, badge_color, browser_label, web_session_synced_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(m.id, m.name, m.email, m.role, m.badgeColor, m.browserLabel || null, m.webSessionSyncedAt || null, m.createdAt);
    }

    for (const q of bundle.quotas) {
      db.prepare(`
        INSERT INTO quota_metrics (id, service_id, member_id, metric_key, label, used_value, limit_value, unit, reset_at, source, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(q.id, q.serviceId, q.memberId, q.metricKey, q.label, q.usedValue, q.limitValue, q.unit, q.resetAt || null, q.source, q.updatedAt);
    }

    for (const g of bundle.creditGrants) {
      upsertCreditGrant(g);
    }

    for (const s of bundle.standups) {
      db.prepare(`
        INSERT INTO standup_reports (
          id, member_id, repo_path, branch, since_hours, commit_count, markdown, svg_diagram,
          model_used, provider_mode, prompt_tokens, output_tokens, estimated_cost_usd, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        s.id, s.memberId, s.repoPath, s.branch, s.sinceHours, s.commitCount, s.markdown,
        s.svgDiagram || null, s.modelUsed, s.providerMode, s.promptTokens, s.outputTokens,
        s.estimatedCostUsd, s.createdAt
      );
    }

    if (bundle.includesSecrets && bundle.encryptedCredentials) {
      for (const c of bundle.encryptedCredentials) {
        saveOAuthCredential(c.memberId, c.provider, c.encryptedPayload, c.scopes);
      }
    }
  });
  tx();
}

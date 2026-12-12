import { decryptSecret, encryptSecret } from './crypto.js';
import { getOAuthCredential, saveOAuthCredential, upsertQuotaMetric } from './db.js';

interface StoredGoogleTokens {
  refresh_token: string;
  access_token?: string;
  expiry_date?: number;
  email?: string;
}

const GOOGLE_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/drive.metadata.readonly'
].join(' ');

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(process.env.GOOGLE_OAUTH_CLIENT_ID && process.env.GOOGLE_OAUTH_CLIENT_SECRET);
}

export function buildGoogleAuthUrl(memberId: string): string {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const redirectUri = process.env.GOOGLE_OAUTH_REDIRECT_URI || 'http://localhost:3080/api/auth/google/callback';
  if (!clientId) {
    throw new Error('GOOGLE_OAUTH_CLIENT_ID is not set in .env');
  }

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: GOOGLE_SCOPES,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state: memberId
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function handleGoogleOAuthCallback(code: string, memberId: string): Promise<void> {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID!;
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET!;
  const redirectUri = process.env.GOOGLE_OAUTH_REDIRECT_URI || 'http://localhost:3080/api/auth/google/callback';

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code'
    })
  });

  if (!tokenRes.ok) {
    const body = await tokenRes.text();
    throw new Error(`OAuth token exchange failed: ${body}`);
  }

  const data = (await tokenRes.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
    scope: string;
  };

  // Preserve previous refresh_token if Google omitted it on re-consent
  const existing = getOAuthCredential(memberId, 'google');
  const prevRefresh = existing
    ? (JSON.parse(decryptSecret(existing.encryptedPayload)) as StoredGoogleTokens).refresh_token
    : undefined;

  const refreshToken = data.refresh_token || prevRefresh;
  if (!refreshToken) {
    throw new Error('No refresh_token returned by Google. Ensure prompt=consent and access_type=offline.');
  }

  const payload: StoredGoogleTokens = {
    refresh_token: refreshToken,
    access_token: data.access_token,
    expiry_date: Date.now() + data.expires_in * 1000
  };

  saveOAuthCredential(memberId, 'google', encryptSecret(JSON.stringify(payload)), data.scope || GOOGLE_SCOPES);
  await syncDriveStorageQuota(memberId);
}

export async function getValidGoogleAccessToken(memberId: string): Promise<string> {
  const cred = getOAuthCredential(memberId, 'google');
  if (!cred) {
    throw new Error('No stored Google OAuth token for this member. Click "/login via Google SSO" once first.');
  }
  const tokens = JSON.parse(decryptSecret(cred.encryptedPayload)) as StoredGoogleTokens;

  if (tokens.access_token && tokens.expiry_date && tokens.expiry_date > Date.now() + 60_000) {
    return tokens.access_token;
  }

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_OAUTH_CLIENT_ID!,
      client_secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET!,
      refresh_token: tokens.refresh_token,
      grant_type: 'refresh_token'
    })
  });

  if (!res.ok) {
    throw new Error(`Silent token refresh failed: ${await res.text()}`);
  }

  const refreshed = (await res.json()) as { access_token: string; expires_in: number };
  const next: StoredGoogleTokens = {
    ...tokens,
    access_token: refreshed.access_token,
    expiry_date: Date.now() + refreshed.expires_in * 1000
  };
  saveOAuthCredential(memberId, 'google', encryptSecret(JSON.stringify(next)), cred.scopes);
  return refreshed.access_token;
}

export async function syncDriveStorageQuota(memberId: string): Promise<{ usedBytes: number; limitBytes: number; memberDriveBytes: number }> {
  const accessToken = await getValidGoogleAccessToken(memberId);
  const res = await fetch('https://www.googleapis.com/drive/v3/about?fields=storageQuota,user', {
    headers: { Authorization: `Bearer ${accessToken}` }
  });

  if (!res.ok) {
    throw new Error(`Drive storageQuota fetch failed: ${await res.text()}`);
  }

  const body = (await res.json()) as {
    storageQuota: { limit?: string; usage?: string; usageInDrive?: string };
  };

  const usedBytes = Number(body.storageQuota.usage || 0);
  const limitBytes = Number(body.storageQuota.limit || 20 * 1024 ** 4);
  const memberDriveBytes = Number(body.storageQuota.usageInDrive || 0);

  upsertQuotaMetric({
    serviceId: 'google_one_storage',
    memberId: null,
    metricKey: 'storage_bytes',
    label: 'Shared Google One Storage Pool',
    usedValue: usedBytes,
    limitValue: limitBytes,
    unit: 'bytes',
    source: 'google_api'
  });

  upsertQuotaMetric({
    serviceId: 'google_one_storage',
    memberId,
    metricKey: 'member_drive_bytes',
    label: 'Member Drive Usage',
    usedValue: memberDriveBytes,
    limitValue: limitBytes,
    unit: 'bytes',
    source: 'google_api'
  });

  return { usedBytes, limitBytes, memberDriveBytes };
}

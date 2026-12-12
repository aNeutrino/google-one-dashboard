export type MemberRole = 'manager' | 'adult' | 'child';

export interface FamilyMember {
  id: string;
  name: string;
  email: string;
  role: MemberRole;
  badgeColor: string; // e.g., '#f59e0b' (mango) or '#78350f' (brown)
  browserLabel?: string;
  oauthConnected: boolean;
  oauthScopes?: string[];
  webSessionSyncedAt?: string | null;
  createdAt: string;
}

export type SharingScope = 'shared_pool' | 'per_user' | 'manager_only';

export interface ServiceCatalogItem {
  id: string;
  name: string;
  category: 'storage' | 'ai_core' | 'coding' | 'workspace' | 'media_health' | 'cloud_credits';
  url: string;
  usageUrl?: string;
  sharingScope: SharingScope;
  requiresAdult18: boolean;
  includedInUltra: boolean;
  summary: string;
  limitDescription: string;
}

export interface QuotaMetric {
  id: string;
  serviceId: string;
  memberId: string | null; // null = shared household pool
  metricKey: string;       // e.g. 'storage_bytes', 'gemini_5h_pct', 'gemini_weekly_pct', 'flow_credits', 'antigravity_claude_5h_pct'
  label: string;
  usedValue: number;
  limitValue: number;
  unit: 'pct' | 'bytes' | 'credits' | 'currency_pln' | 'currency_usd' | 'count';
  resetAt?: string | null;
  source: 'google_api' | 'playwright_session' | 'cli_hook' | 'bookmarklet' | 'manual';
  updatedAt: string;
}

export interface CloudCreditGrant {
  id: string;
  label: string;          // e.g. "July '26 Monthly Gen AI & Cloud Credit"
  creditId?: string;
  currency: 'PLN' | 'USD' | 'EUR';
  originalAmount: number;
  remainingAmount: number;
  grantedAt: string;
  expiresAt: string;
  billingAccountId?: string;
  alwaysUseAccount: boolean;
}

export interface StandupReport {
  id: string;
  memberId: string;
  repoPath: string;
  branch: string;
  sinceHours: number;
  commitCount: number;
  markdown: string;
  svgDiagram?: string | null;
  modelUsed: string;
  providerMode: 'aistudio' | 'vertex';
  promptTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  createdAt: string;
}

export interface AppSettings {
  planTier: 'ultra_5x_20tb' | 'ultra_20x_30tb' | 'pro_2tb';
  planPricePln: number;
  enableStandaloneAnthropicCard: boolean;
  gcpBillingAccountId: string;
  gcpProjectName: string;
  geminiProviderMode: 'aistudio' | 'vertex';
}

export interface DashboardStateResponse {
  settings: AppSettings;
  members: FamilyMember[];
  services: ServiceCatalogItem[];
  quotas: QuotaMetric[];
  creditGrants: CloudCreditGrant[];
  recentStandups: StandupReport[];
  oauthConfigured: boolean;
  geminiKeyConfigured: boolean;
}

export interface BackupBundle {
  schemaVersion: 1;
  exportedAt: string;
  includesSecrets: boolean;
  settings: AppSettings;
  members: Array<Omit<FamilyMember, 'oauthConnected'>>;
  quotas: QuotaMetric[];
  creditGrants: CloudCreditGrant[];
  standups: StandupReport[];
  encryptedCredentials?: Array<{
    memberId: string;
    provider: string;
    encryptedPayload: string;
    scopes: string;
    updatedAt: string;
  }>;
}

export const ULTRA_SERVICE_CATALOG: ServiceCatalogItem[] = [
  {
    id: 'google_one_storage',
    name: 'Google One Storage (Drive, Gmail, Photos)',
    category: 'storage',
    url: 'https://one.google.com/storage',
    usageUrl: 'https://drive.google.com/settings/storage',
    sharingScope: 'shared_pool',
    requiresAdult18: false,
    includedInUltra: true,
    summary: 'Pooled cloud storage across up to 6 household members; individual files stay private.',
    limitDescription: '20 TB shared pool (Ultra 5x) / 30 TB (Ultra 20x)'
  },
  {
    id: 'gemini_web',
    name: 'Gemini Web App (Gemini 4 Carbon & Deep Research)',
    category: 'ai_core',
    url: 'https://gemini.google.com',
    usageUrl: 'https://gemini.google.com/usage',
    sharingScope: 'per_user',
    requiresAdult18: true,
    includedInUltra: true,
    summary: '5x higher compute than AI Pro, 1M+ context window, Veo video & Nano Banana 3 image generation.',
    limitDescription: 'Dynamic 5-hour refreshing compute window + 7-day weekly ceiling per 18+ member'
  },
  {
    id: 'google_flow_credits',
    name: 'Google Flow & Google One AI Credits',
    category: 'ai_core',
    url: 'https://flow.google',
    usageUrl: 'https://one.google.com/ai/credits',
    sharingScope: 'shared_pool',
    requiresAdult18: true,
    includedInUltra: true,
    summary: 'Creative multimodal canvas (Veo/images/audio) backed by the household AI Credit pool, also usable for Gemini & Antigravity overages.',
    limitDescription: '10,000 monthly AI/Flow credits (Ultra 5x) shared across 18+ family group'
  },
  {
    id: 'antigravity_ide',
    name: 'Google Antigravity (Gemini + Partner Claude Quotas)',
    category: 'coding',
    url: 'https://idx.google.com',
    usageUrl: 'https://one.google.com/ai/credits',
    sharingScope: 'per_user',
    requiresAdult18: true,
    includedInUltra: true,
    summary: 'Agentic coding IDE & CLI with separate 5-hour and weekly meters for Gemini 4 and Anthropic Claude (Sonnet/Opus) models.',
    limitDescription: 'Per-user 5h + weekly baseline per model family; optional failover to shared AI Credits'
  },
  {
    id: 'notebooklm',
    name: 'Gemini Notebook (NotebookLM Plus/Ultra)',
    category: 'ai_core',
    url: 'https://notebooklm.google.com',
    sharingScope: 'per_user',
    requiresAdult18: true,
    includedInUltra: true,
    summary: '5x higher Audio/Video Overviews, notebooks, sources per notebook, and shared notebook engagement analytics.',
    limitDescription: '5x higher per-user daily queries & Audio/Video Overviews'
  },
  {
    id: 'google_vids_workspace',
    name: 'Gemini in Vids, Docs, Slides, Gmail & Meet',
    category: 'workspace',
    url: 'https://vids.google.com',
    usageUrl: 'https://docs.google.com',
    sharingScope: 'per_user',
    requiresAdult18: true,
    includedInUltra: true,
    summary: 'Prompt-to-video first drafts & AI voiceovers in Google Vids, writing in Docs/Gmail, image creation in Slides, studio video in Meet.',
    limitDescription: 'Included per-user across personal Workspace apps (18+)'
  },
  {
    id: 'gcp_monthly_credits',
    name: 'Google Developer Program Monthly Gen AI & Cloud Credits',
    category: 'cloud_credits',
    url: 'https://me.developers.google.com/benefits',
    usageUrl: 'https://console.cloud.google.com/billing',
    sharingScope: 'manager_only',
    requiresAdult18: true,
    includedInUltra: true,
    summary: 'Monthly Google Cloud & Gemini API / Vertex AI credit grants ($40/mo ~ PLN 158/mo on Ultra 5x). Ideal for automated scripts & Standup Studio.',
    limitDescription: '$40/mo (~PLN 158.17/mo) granted to primary subscriber; 12-month rolling expiry per grant'
  },
  {
    id: 'coding_agents_pilot',
    name: '3rd-Party Coding Agents Pilot (OpenCode, Pi, Amp, etc.)',
    category: 'coding',
    url: 'https://blog.google/innovation-and-ai/technology/developers-tools/google-ai-ultra-eligible-coding-agents/',
    sharingScope: 'manager_only',
    requiresAdult18: true,
    includedInUltra: true,
    summary: '30-day promotional OAuth quota for Gemini 4 Carbon/Hydrogen inside eligible open-source coding agents without touching Antigravity limits.',
    limitDescription: 'Primary paying Ultra subscriber only (Dec 9, 2026 - Jan 9, 2027 window)'
  },
  {
    id: 'youtube_premium_family',
    name: 'YouTube Premium & YouTube Music (Family)',
    category: 'media_health',
    url: 'https://www.youtube.com/paid_memberships',
    sharingScope: 'shared_pool',
    requiresAdult18: false,
    includedInUltra: true,
    summary: 'Ad-free YouTube and YouTube Music, background play, and offline downloads for up to 6 household members.',
    limitDescription: 'Up to 6 accounts in the same household (requires Family Manager as Ultra subscriber)'
  },
  {
    id: 'google_health_colab',
    name: 'Google Health Premium & Google Colab CCUs',
    category: 'media_health',
    url: 'https://colab.research.google.com',
    sharingScope: 'per_user',
    requiresAdult18: true,
    includedInUltra: true,
    summary: 'Fitness/sleep recovery coaching in Google Health app plus Colab compute units (1,000-2,000 CCUs for Family Manager).',
    limitDescription: 'Health Premium per user; Colab elevated CCUs on primary/manager account'
  },
  {
    id: 'standalone_anthropic',
    name: 'Standalone Anthropic (Claude Code CLI / claude.ai)',
    category: 'coding',
    url: 'https://claude.ai/settings/usage',
    sharingScope: 'shared_pool',
    requiresAdult18: true,
    includedInUltra: false,
    summary: 'External Anthropic coding subscription (separate from Google One billing, tracked here for unified team coding visibility).',
    limitDescription: 'Shared 5-hour session window + 7-day weekly token cap via CLI /usage sync'
  }
];

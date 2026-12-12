import React, { useEffect, useMemo, useState } from 'react';
import type {
  BackupBundle,
  CloudCreditGrant,
  DashboardStateResponse,
  FamilyMember,
  MemberRole,
  QuotaMetric
} from '@g1/shared';
import {
  CheckCircle2,
  Cloud,
  Download,
  ExternalLink,
  FileText,
  KeyRound,
  Layers,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users
} from 'lucide-react';
import { formatMetricValue } from './format';

type ActiveTab = 'dashboard' | 'credits' | 'standup' | 'settings';

export default function App() {
  const [state, setState] = useState<DashboardStateResponse | null>(null);
  const [activeMemberId, setActiveMemberId] = useState<string>('ALL');
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Member modal state
  const [showMemberModal, setShowMemberModal] = useState(false);
  const [editingMember, setEditingMember] = useState<Partial<FamilyMember> | null>(null);

  // Quota quick-edit modal
  const [editingQuota, setEditingQuota] = useState<QuotaMetric | null>(null);
  const [quotaUsedInput, setQuotaUsedInput] = useState('');
  const [quotaLimitInput, setQuotaLimitInput] = useState('');

  // Credit grant form
  const [grantLabel, setGrantLabel] = useState("Monthly Gen AI & Cloud Credit");
  const [grantCurrency, setGrantCurrency] = useState<'PLN' | 'USD'>('PLN');
  const [grantOriginal, setGrantOriginal] = useState('158.17');
  const [grantRemaining, setGrantRemaining] = useState('158.17');
  const [grantExpires, setGrantExpires] = useState('2027-11-18');

  // Standup form
  const [repoPath, setRepoPath] = useState('');
  const [sinceHours, setSinceHours] = useState(24);
  const [authorFilter, setAuthorFilter] = useState('');
  const [includeDiagram, setIncludeDiagram] = useState(true);

  // Backup toggle
  const [includeSecretsOnExport, setIncludeSecretsOnExport] = useState(false);

  async function reloadState() {
    const res = await fetch('/api/state');
    const data = (await res.json()) as DashboardStateResponse;
    setState(data);
    if (activeMemberId === 'ALL' && data.members.length > 0) {
      setActiveMemberId(data.members[0].id);
    }
  }

  useEffect(() => {
    reloadState();
  }, []);

  const activeMember = useMemo(
    () => state?.members.find((m) => m.id === activeMemberId) || null,
    [state, activeMemberId]
  );

  const isManagerView = activeMemberId === 'ALL' || activeMember?.role === 'manager';

  const totalRemainingCredits = useMemo(() => {
    if (!state) return 0;
    return state.creditGrants.reduce((acc, g) => acc + g.remainingAmount, 0);
  }, [state]);

  async function handleSaveMember(e: React.FormEvent) {
    e.preventDefault();
    if (!editingMember?.name || !editingMember?.email) return;
    setBusy(true);
    try {
      await fetch('/api/members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingMember.id,
          name: editingMember.name,
          email: editingMember.email,
          role: editingMember.role || 'adult',
          badgeColor: editingMember.badgeColor || '#f59e0b',
          browserLabel: editingMember.browserLabel || ''
        })
      });
      setShowMemberModal(false);
      setEditingMember(null);
      await reloadState();
      setStatusMsg('Saved family member.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteMember(id: string) {
    await fetch(`/api/members/${id}`, { method: 'DELETE' });
    if (activeMemberId === id) setActiveMemberId('ALL');
    await reloadState();
  }

  async function handleWebSessionLogin(memberId: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/sessions/${memberId}/login`, { method: 'POST' });
      const data = await res.json();
      setStatusMsg(data.message || 'Browser login launched.');
    } finally {
      setBusy(false);
    }
  }

  async function handleWebSessionSync(memberId: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/sessions/${memberId}/sync`, { method: 'POST' });
      const data = await res.json();
      await reloadState();
      setStatusMsg(
        data.extracted?.length
          ? `Synced web meters: ${data.extracted.join(', ')}`
          : 'Web sync completed (no percentage meters matched — verify login window).'
      );
    } catch (err) {
      setStatusMsg(`Sync error: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleDriveSync(memberId: string) {
    setBusy(true);
    try {
      await fetch(`/api/sync/drive/${memberId}`, { method: 'POST' });
      await reloadState();
      setStatusMsg('Synced live 20 TB storage pool from Google Drive API.');
    } catch (err) {
      setStatusMsg(`Drive API sync failed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveQuota(e: React.FormEvent) {
    e.preventDefault();
    if (!editingQuota) return;
    await fetch('/api/quotas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        serviceId: editingQuota.serviceId,
        memberId: editingQuota.memberId,
        metricKey: editingQuota.metricKey,
        label: editingQuota.label,
        usedValue: Number(quotaUsedInput),
        limitValue: Number(quotaLimitInput),
        unit: editingQuota.unit,
        source: 'manual'
      })
    });
    setEditingQuota(null);
    await reloadState();
  }

  async function handleAddGrant(e: React.FormEvent) {
    e.preventDefault();
    await fetch('/api/credits/grants', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        label: grantLabel,
        currency: grantCurrency,
        originalAmount: Number(grantOriginal),
        remainingAmount: Number(grantRemaining),
        grantedAt: new Date().toISOString().slice(0, 10),
        expiresAt: grantExpires,
        alwaysUseAccount: true
      })
    });
    await reloadState();
    setStatusMsg('Added monthly Cloud Gen AI credit grant.');
  }

  async function handleGenerateStandup(e: React.FormEvent) {
    e.preventDefault();
    if (!repoPath.trim() || !state) return;
    setBusy(true);
    setStatusMsg('Generating daily standup report via paid Cloud Gen AI credits...');
    try {
      const memberForReport = activeMember?.id || state.members[0]?.id;
      const res = await fetch('/api/standup/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          memberId: memberForReport,
          repoPath: repoPath.trim(),
          sinceHours,
          authorFilter,
          includeDiagram
        })
      });
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(errText);
      }
      await reloadState();
      setStatusMsg('Standup report generated without touching Antigravity or Anthropic quotas.');
    } catch (err) {
      setStatusMsg(`Standup error: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleImportBackup(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = JSON.parse(text) as BackupBundle;
    await fetch('/api/backup/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parsed)
    });
    await reloadState();
    setStatusMsg(`Imported backup from ${parsed.exportedAt}.`);
  }

  if (!state) {
    return (
      <div className="min-h-screen flex items-center justify-center text-slate-400">
        Loading Google One AI Ultra Dashboard...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Navigation & Profile Switcher */}
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center font-bold text-slate-950">
              G1
            </div>
            <div>
              <h1 className="font-semibold text-base leading-tight">Google One AI Ultra Hub</h1>
              <p className="text-xs text-slate-400">
                5x Pro Compute · 20 TB Family Pool · PLN {state.settings.planPricePln}/mo
              </p>
            </div>
          </div>

          {/* Profile Switcher Pills */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setActiveMemberId('ALL')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                activeMemberId === 'ALL'
                  ? 'bg-slate-100 text-slate-950 border-slate-100'
                  : 'bg-slate-800/70 text-slate-300 border-slate-700 hover:border-slate-500'
              }`}
            >
              <Users className="inline h-3.5 w-3.5 mr-1" />
              Household View ({state.members.length}/6)
            </button>

            {state.members.map((m) => {
              const selected = activeMemberId === m.id;
              return (
                <button
                  key={m.id}
                  onClick={() => setActiveMemberId(m.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-2 transition ${
                    selected
                      ? 'bg-slate-800 border-amber-400 text-white ring-1 ring-amber-400/50'
                      : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full inline-block"
                    style={{ backgroundColor: m.badgeColor }}
                  />
                  <span>{m.name}</span>
                  <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                    {m.role}
                  </span>
                </button>
              );
            })}

            <button
              onClick={() => {
                setEditingMember({ role: 'adult', badgeColor: '#3b82f6' });
                setShowMemberModal(true);
              }}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 flex items-center gap-1"
              title="Add family group member"
            >
              <Plus className="h-3.5 w-3.5" /> Add Member
            </button>
          </div>
        </div>

        {/* Sub-navigation tabs */}
        <div className="max-w-7xl mx-auto px-4 flex gap-6 text-sm border-t border-slate-800/70">
          {[
            { id: 'dashboard', label: 'Services & Quotas', icon: Layers },
            ...(isManagerView
              ? [{ id: 'credits', label: `Cloud Credits (${totalRemainingCredits.toFixed(2)})`, icon: Cloud }]
              : []),
            { id: 'standup', label: 'Daily Standup Studio', icon: Sparkles },
            { id: 'settings', label: 'SSO Vault & Backup', icon: Settings }
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as ActiveTab)}
                className={`py-2.5 border-b-2 flex items-center gap-1.5 font-medium transition ${
                  active
                    ? 'border-amber-400 text-amber-300'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="h-4 w-4" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Status Toast */}
      {statusMsg && (
        <div className="max-w-7xl mx-auto px-4 mt-4">
          <div className="bg-slate-900 border border-amber-500/40 text-amber-200 text-xs px-4 py-2.5 rounded-lg flex items-center justify-between">
            <span>{statusMsg}</span>
            <button onClick={() => setStatusMsg(null)} className="text-slate-400 hover:text-white ml-4">
              Dismiss
            </button>
          </div>
        </div>
      )}

      <main className="max-w-7xl mx-auto px-4 py-6 space-y-6">
        {/* Active Profile Strip */}
        {activeMember && (
          <section className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div
                className="h-10 w-10 rounded-full flex items-center justify-center font-bold text-white"
                style={{ backgroundColor: activeMember.badgeColor }}
              >
                {activeMember.name.slice(0, 2).toUpperCase()}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{activeMember.name}</span>
                  <span className="text-xs text-slate-400">{activeMember.email}</span>
                  {activeMember.browserLabel && (
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                      {activeMember.browserLabel}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  OAuth Token:{' '}
                  <strong className={activeMember.oauthConnected ? 'text-emerald-400' : 'text-amber-400'}>
                    {activeMember.oauthConnected ? 'Stored persistently in SQLite' : 'Not linked yet'}
                  </strong>{' '}
                  · Web Session Sync:{' '}
                  <strong>
                    {activeMember.webSessionSyncedAt
                      ? new Date(activeMember.webSessionSyncedAt).toLocaleString()
                      : 'Never'}
                  </strong>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {state.oauthConfigured && (
                <a
                  href={`/api/auth/google/start?memberId=${activeMember.id}`}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 flex items-center gap-1.5"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  {activeMember.oauthConnected ? 'Reconnect Google SSO' : '/login Google SSO (Offline Token)'}
                </a>
              )}
              {activeMember.oauthConnected && (
                <button
                  disabled={busy}
                  onClick={() => handleDriveSync(activeMember.id)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 border border-slate-700 flex items-center gap-1.5"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Sync 20 TB Drive API
                </button>
              )}
              <button
                disabled={busy}
                onClick={() => handleWebSessionLogin(activeMember.id)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 border border-slate-700"
              >
                1. Connect Web Session
              </button>
              <button
                disabled={busy}
                onClick={() => handleWebSessionSync(activeMember.id)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-500 text-slate-950 hover:bg-amber-400 flex items-center gap-1"
              >
                <RefreshCw className="h-3.5 w-3.5" /> 2. Sync Web Meters
              </button>
              <button
                onClick={() => {
                  setEditingMember(activeMember);
                  setShowMemberModal(true);
                }}
                className="px-2.5 py-1.5 rounded-lg text-xs text-slate-400 hover:text-white border border-slate-800"
              >
                Edit
              </button>
            </div>
          </section>
        )}

        {/* TAB 1: SERVICES & QUOTAS */}
        {activeTab === 'dashboard' && (
          <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {state.services.map((svc) => {
              const restrictedByRole =
                (svc.sharingScope === 'manager_only' && !isManagerView) ||
                (svc.requiresAdult18 && activeMember?.role === 'child');

              const relevantQuotas = state.quotas.filter((q) => {
                if (q.serviceId !== svc.id) return false;
                if (q.memberId === null) return true;
                if (activeMemberId === 'ALL') return true;
                return q.memberId === activeMemberId;
              });

              return (
                <div
                  key={svc.id}
                  className={`rounded-xl border p-5 flex flex-col justify-between gap-4 ${
                    restrictedByRole
                      ? 'bg-slate-900/30 border-slate-800/60 opacity-60'
                      : 'bg-slate-900 border-slate-800'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-semibold text-sm text-white">{svc.name}</h3>
                          <span
                            className={`text-[10px] uppercase font-semibold px-2 py-0.5 rounded ${
                              svc.sharingScope === 'shared_pool'
                                ? 'bg-blue-500/15 text-blue-300 border border-blue-500/30'
                                : svc.sharingScope === 'manager_only'
                                ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                                : 'bg-purple-500/15 text-purple-300 border border-purple-500/30'
                            }`}
                          >
                            {svc.sharingScope === 'shared_pool'
                              ? 'Shared Pool'
                              : svc.sharingScope === 'manager_only'
                              ? 'Manager Only'
                              : 'Per-User Quota'}
                          </span>
                          {!svc.includedInUltra && (
                            <span className="text-[10px] uppercase px-2 py-0.5 rounded bg-slate-800 text-slate-400">
                              External Add-on
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-400 mt-1">{svc.summary}</p>
                      </div>
                    </div>

                    <div className="text-[11px] text-slate-300 bg-slate-950/60 border border-slate-800/80 rounded-lg px-3 py-2">
                      <strong>Allowance:</strong> {svc.limitDescription}
                    </div>

                    {restrictedByRole && (
                      <div className="text-xs text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2">
                        {svc.sharingScope === 'manager_only'
                          ? 'Available only on the paying Family Manager Google account.'
                          : 'Restricted by Google policy to personal accounts aged 18+.'}
                      </div>
                    )}

                    {/* Quota Progress Bars */}
                    {!restrictedByRole && relevantQuotas.length > 0 && (
                      <div className="space-y-2.5 pt-2">
                        {relevantQuotas.map((q) => {
                          const owner = q.memberId
                            ? state.members.find((m) => m.id === q.memberId)?.name
                            : 'Household';
                          const pct =
                            q.limitValue > 0 ? Math.min(100, (q.usedValue / q.limitValue) * 100) : 0;

                          return (
                            <div key={q.id} className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="text-slate-300">
                                  {activeMemberId === 'ALL' && q.memberId ? `[${owner}] ` : ''}
                                  {q.label}
                                </span>
                                <button
                                  onClick={() => {
                                    setEditingQuota(q);
                                    setQuotaUsedInput(String(q.usedValue));
                                    setQuotaLimitInput(String(q.limitValue));
                                  }}
                                  className="text-slate-400 hover:text-amber-300 font-mono text-[11px]"
                                  title="Click to adjust value manually"
                                >
                                  {formatMetricValue(q.usedValue, q.unit)} /{' '}
                                  {formatMetricValue(q.limitValue, q.unit)} ({q.source})
                                </button>
                              </div>
                              <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    pct >= 85
                                      ? 'bg-rose-500'
                                      : pct >= 60
                                      ? 'bg-amber-400'
                                      : 'bg-emerald-400'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Direct Launchpad Links */}
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/80">
                    <a
                      href={svc.url}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 flex items-center gap-1.5"
                    >
                      Open Service <ExternalLink className="h-3 w-3" />
                    </a>
                    {svc.usageUrl && (
                      <a
                        href={svc.usageUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-950 hover:bg-slate-800 text-amber-300 border border-slate-800 flex items-center gap-1.5"
                      >
                        Check Live Meter <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {/* TAB 2: MANAGER CLOUD CREDITS LEDGER */}
        {activeTab === 'credits' && isManagerView && (
          <section className="space-y-6">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-semibold text-base">
                    Google Developer Program — Monthly Gen AI & Cloud Credit Grants
                  </h2>
                  <p className="text-xs text-slate-400">
                    Ultra 5x grants ~$40/mo (~PLN 158.17/mo) to the primary subscriber with 12-month rolling expiry.
                    Tip: Using Vertex AI mode bills Cloud Billing directly without requiring an AI Studio Prepay cash deposit.
                  </p>
                </div>
                <div className="text-right">
                  <div className="text-xs text-slate-400">Total Remaining Across Active Grants</div>
                  <div className="text-2xl font-bold text-emerald-400">
                    {state.creditGrants[0]?.currency || 'PLN'} {totalRemainingCredits.toFixed(2)}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <a
                  href="https://me.developers.google.com/benefits"
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 rounded-lg text-xs bg-slate-800 hover:bg-slate-700 flex items-center gap-1.5"
                >
                  Open Builders Hub Benefits <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href="https://console.cloud.google.com/billing"
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 rounded-lg text-xs bg-slate-800 hover:bg-slate-700 flex items-center gap-1.5"
                >
                  Open GCP Billing Credits <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href="https://aistudio.google.com/api-keys"
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 rounded-lg text-xs bg-slate-800 hover:bg-slate-700 flex items-center gap-1.5"
                >
                  Open AI Studio API Keys <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>

            {/* Add Grant Form */}
            <form
              onSubmit={handleAddGrant}
              className="bg-slate-900 border border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end"
            >
              <div className="sm:col-span-2">
                <label className="block text-xs text-slate-400 mb-1">Grant Label</label>
                <input
                  value={grantLabel}
                  onChange={(e) => setGrantLabel(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs"
                  placeholder="Nov '26 Monthly Gen AI Credit"
                  required
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Currency</label>
                <select
                  value={grantCurrency}
                  onChange={(e) => setGrantCurrency(e.target.value as 'PLN' | 'USD')}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs"
                >
                  <option value="PLN">PLN</option>
                  <option value="USD">USD</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Original</label>
                <input
                  type="number"
                  step="0.01"
                  value={grantOriginal}
                  onChange={(e) => setGrantOriginal(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs"
                  required
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Remaining</label>
                <input
                  type="number"
                  step="0.01"
                  value={grantRemaining}
                  onChange={(e) => setGrantRemaining(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs"
                  required
                />
              </div>
              <div className="flex gap-2">
                <div className="flex-1">
                  <label className="block text-xs text-slate-400 mb-1">Expires</label>
                  <input
                    type="date"
                    value={grantExpires}
                    onChange={(e) => setGrantExpires(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs"
                    required
                  />
                </div>
                <button
                  type="submit"
                  className="self-end px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 text-slate-950 hover:bg-amber-400"
                >
                  Add
                </button>
              </div>
            </form>

            {/* Grants Table */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2.5 px-4">Grant</th>
                    <th className="py-2.5 px-4">Remaining</th>
                    <th className="py-2.5 px-4">Original</th>
                    <th className="py-2.5 px-4">Expires</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {state.creditGrants.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-500">
                        No monthly grants recorded yet. Add your active GCP credit tranches above.
                      </td>
                    </tr>
                  ) : (
                    state.creditGrants.map((g) => (
                      <tr key={g.id}>
                        <td className="py-2.5 px-4 font-medium">{g.label}</td>
                        <td className="py-2.5 px-4 text-emerald-400 font-mono">
                          {g.currency} {g.remainingAmount.toFixed(2)}
                        </td>
                        <td className="py-2.5 px-4 text-slate-400 font-mono">
                          {g.currency} {g.originalAmount.toFixed(2)}
                        </td>
                        <td className="py-2.5 px-4">{g.expiresAt}</td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            onClick={async () => {
                              await fetch(`/api/credits/grants/${g.id}`, { method: 'DELETE' });
                              await reloadState();
                            }}
                            className="text-rose-400 hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5 inline" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* TAB 3: DAILY STANDUP STUDIO */}
        {activeTab === 'standup' && (
          <section className="space-y-6">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="font-semibold text-base">
                    Daily Standup Generator (Powered by Monthly Cloud Gen AI Credits)
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Reads local Git history and generates Markdown + SVG visual standup summaries using your Manager
                    AI Studio API key or Vertex AI project — zero Antigravity or Anthropic coding tokens used.
                  </p>
                </div>
                <span
                  className={`text-xs px-2.5 py-1 rounded-full border ${
                    state.geminiKeyConfigured
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                  }`}
                >
                  {state.geminiKeyConfigured
                    ? `Ready (${state.settings.geminiProviderMode.toUpperCase()})`
                    : 'Set GEMINI_API_KEY or GCP_PROJECT_ID in .env'}
                </span>
              </div>

              <form onSubmit={handleGenerateStandup} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                <div className="md:col-span-2">
                  <label className="block text-xs text-slate-400 mb-1">Local Git Repository Path on Host</label>
                  <input
                    value={repoPath}
                    onChange={(e) => setRepoPath(e.target.value)}
                    placeholder="/home/aneutrino/projects/my-repo"
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Author Filter (optional)</label>
                  <input
                    value={authorFilter}
                    onChange={(e) => setAuthorFilter(e.target.value)}
                    placeholder="aNeutrino"
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs"
                  />
                </div>
                <div className="flex gap-2">
                  <div className="w-24">
                    <label className="block text-xs text-slate-400 mb-1">Window (h)</label>
                    <input
                      type="number"
                      min={1}
                      max={168}
                      value={sinceHours}
                      onChange={(e) => setSinceHours(Number(e.target.value))}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy || !state.geminiKeyConfigured}
                    className="flex-1 self-end py-2 px-4 rounded-lg text-xs font-semibold bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-40"
                  >
                    Generate
                  </button>
                </div>
                <label className="md:col-span-4 flex items-center gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={includeDiagram}
                    onChange={(e) => setIncludeDiagram(e.target.checked)}
                  />
                  Include SVG architecture/commit flow visual card for screen-sharing
                </label>
              </form>
            </div>

            {/* Standup Reports List */}
            <div className="space-y-4">
              {state.recentStandups.map((rep) => (
                <article key={rep.id} className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-amber-400" />
                      <span className="font-mono text-xs text-amber-300">{rep.repoPath}</span>
                      <span className="text-xs px-2 py-0.5 rounded bg-slate-800">{rep.branch}</span>
                      <span className="text-xs text-slate-400">{rep.commitCount} commits</span>
                    </div>
                    <div className="text-xs text-slate-400 font-mono">
                      {rep.modelUsed} ({rep.providerMode}) · {rep.promptTokens + rep.outputTokens} tok · ~$
                      {rep.estimatedCostUsd.toFixed(4)} · {new Date(rep.createdAt).toLocaleString()}
                    </div>
                  </div>

                  {rep.svgDiagram && (
                    <div
                      className="overflow-x-auto bg-slate-950 border border-slate-800 rounded-lg p-3"
                      dangerouslySetInnerHTML={{ __html: rep.svgDiagram }}
                    />
                  )}

                  <pre className="whitespace-pre-wrap text-xs text-slate-200 font-sans leading-relaxed">
                    {rep.markdown}
                  </pre>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* TAB 4: SETTINGS, SSO VAULT & BACKUP */}
        {activeTab === 'settings' && (
          <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
              <h2 className="font-semibold text-base flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                Subscription & Provider Settings
              </h2>

              <div className="space-y-3 text-xs">
                <label className="flex items-center justify-between gap-4 py-2 border-b border-slate-800">
                  <span>Show Standalone Anthropic (Claude CLI) Shared Card</span>
                  <input
                    type="checkbox"
                    checked={state.settings.enableStandaloneAnthropicCard}
                    onChange={async (e) => {
                      await fetch('/api/settings', {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ enableStandaloneAnthropicCard: e.target.checked })
                      });
                      await reloadState();
                    }}
                  />
                </label>

                <div>
                  <label className="block text-slate-400 mb-1">Standup Billing Backend</label>
                  <select
                    value={state.settings.geminiProviderMode}
                    onChange={async (e) => {
                      await fetch('/api/settings', {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ geminiProviderMode: e.target.value })
                      });
                      await reloadState();
                    }}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2"
                  >
                    <option value="aistudio">AI Studio API Key (requires positive Prepay balance)</option>
                    <option value="vertex">Vertex AI Project Billing (consumes GCP monthly credits directly)</option>
                  </select>
                </div>
              </div>

              <div className="pt-2">
                <h3 className="text-xs font-semibold text-slate-300 mb-2">Household Members</h3>
                <div className="space-y-2">
                  {state.members.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: m.badgeColor }} />
                        <span className="font-medium">{m.name}</span>
                        <span className="text-slate-400">({m.email})</span>
                      </div>
                      <button
                        onClick={() => handleDeleteMember(m.id)}
                        className="text-rose-400 hover:text-rose-300"
                        title="Remove member"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Backup Export / Import */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
              <h2 className="font-semibold text-base flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-amber-400" />
                SQLite Backup & Cross-Machine Migration
              </h2>
              <p className="text-xs text-slate-400">
                Export all family members, quota snapshots, monthly GCP credit grants, and standup reports to a portable
                JSON bundle, or restore them when moving between Ubuntu/Debian hosts.
              </p>

              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={includeSecretsOnExport}
                  onChange={(e) => setIncludeSecretsOnExport(e.target.checked)}
                />
                Include AES-256-GCM encrypted OAuth refresh tokens (requires identical APP_ENCRYPTION_KEY on target host)
              </label>

              <div className="flex flex-wrap gap-3 pt-2">
                <a
                  href={`/api/backup/export?includeSecrets=${includeSecretsOnExport}`}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-slate-950 hover:bg-amber-400 flex items-center gap-1.5"
                >
                  <Download className="h-3.5 w-3.5" /> Export Backup JSON
                </a>

                <label className="px-4 py-2 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 border border-slate-700 cursor-pointer flex items-center gap-1.5">
                  <Upload className="h-3.5 w-3.5" /> Import Backup JSON
                  <input type="file" accept="application/json" onChange={handleImportBackup} className="hidden" />
                </label>
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Add / Edit Member Modal */}
      {showMemberModal && editingMember && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleSaveMember}
            className="bg-slate-900 border border-slate-700 rounded-xl p-5 w-full max-w-md space-y-4"
          >
            <h3 className="font-semibold text-base">
              {editingMember.id ? 'Edit Family Member' : 'Add Family Group Member'}
            </h3>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Display Name</label>
                <input
                  value={editingMember.name || ''}
                  onChange={(e) => setEditingMember({ ...editingMember, name: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2"
                  required
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Google Account Email</label>
                <input
                  type="email"
                  value={editingMember.email || ''}
                  onChange={(e) => setEditingMember({ ...editingMember, email: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Household Role</label>
                  <select
                    value={editingMember.role || 'adult'}
                    onChange={(e) =>
                      setEditingMember({ ...editingMember, role: e.target.value as MemberRole })
                    }
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2"
                  >
                    <option value="manager">Family Manager (Subscriber)</option>
                    <option value="adult">Adult Member (18+)</option>
                    <option value="child">Child / Teen (&lt;18)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Browser Profile Color</label>
                  <input
                    type="color"
                    value={editingMember.badgeColor || '#f59e0b'}
                    onChange={(e) => setEditingMember({ ...editingMember, badgeColor: e.target.value })}
                    className="w-full h-9 bg-slate-950 border border-slate-800 rounded-lg p-1"
                  />
                </div>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Browser Profile Label (optional)</label>
                <input
                  value={editingMember.browserLabel || ''}
                  onChange={(e) => setEditingMember({ ...editingMember, browserLabel: e.target.value })}
                  placeholder="e.g. Mango Chrome / Brown Chrome"
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowMemberModal(false)}
                className="px-3 py-1.5 rounded-lg text-xs bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 text-slate-950"
              >
                Save Member
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Quick Quota Edit Modal */}
      {editingQuota && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleSaveQuota}
            className="bg-slate-900 border border-slate-700 rounded-xl p-5 w-full max-w-sm space-y-4"
          >
            <h3 className="font-semibold text-sm">Update Meter: {editingQuota.label}</h3>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Used ({editingQuota.unit})</label>
                <input
                  type="number"
                  step="any"
                  value={quotaUsedInput}
                  onChange={(e) => setQuotaUsedInput(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2"
                  required
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Limit ({editingQuota.unit})</label>
                <input
                  type="number"
                  step="any"
                  value={quotaLimitInput}
                  onChange={(e) => setQuotaLimitInput(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2"
                  required
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingQuota(null)}
                className="px-3 py-1.5 rounded-lg text-xs bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 text-slate-950"
              >
                Update
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

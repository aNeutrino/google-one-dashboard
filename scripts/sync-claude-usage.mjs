#!/usr/bin/env node
/**
 * Posts shared standalone Anthropic / Claude Code CLI usage percentage to the dashboard.
 * Usage:
 *   DASHBOARD_URL=http://localhost:3080 node scripts/sync-claude-usage.mjs 42
 */
const pct = Number(process.argv[2] ?? process.env.CLAUDE_WEEKLY_PCT ?? 0);
const baseUrl = process.env.DASHBOARD_URL || 'http://127.0.0.1:3080';

const res = await fetch(`${baseUrl}/api/telemetry/ingest`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    metrics: [
      {
        serviceId: 'standalone_anthropic',
        memberId: null,
        metricKey: 'claude_cli_weekly_pct',
        label: 'Shared Anthropic CLI Weekly Cap',
        usedValue: pct,
        limitValue: 100,
        unit: 'pct',
        source: 'cli_hook'
      }
    ]
  })
});

console.log('Synced Anthropic CLI usage:', await res.json());

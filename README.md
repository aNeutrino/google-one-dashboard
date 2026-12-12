# Google One AI Ultra Family Dashboard (`google-one-dashboard`)

A self-hosted TypeScript (React + Fastify + SQLite + Playwright) dashboard for households sharing a **Google One AI Ultra** subscription.

## What It Solves

1. **Single-Pane Visibility Across Shared vs. Per-User Quotas**
   - **Shared Pools:** 20 TB / 30 TB Google One Storage (live via Google Drive API), Google One AI Credits / Flow pool (`one.google.com/ai/credits`), YouTube Premium Family, and optional standalone Anthropic CLI coding pool.
   - **Per-User Meters:** Gemini Web App (`5h` current compute + `7d` weekly cap), Google Antigravity (`Gemini` and `Claude` 5h/weekly meters), NotebookLM 5x limits, and Workspace AI (Vids, Docs, Slides, Gmail, Meet).
   - **Family Manager Exclusive Ledger:** Monthly Google Developer Program / Cloud Billing Gen AI credit grants (`CREDIT_TYPE_MONTHLY`, e.g., $40/mo or ~PLN 158/mo grants with 12-month rolling expiry), Colab CCUs, and the 3rd-party coding agents pilot.
2. **Persistent Server-Side Login Vault (Like CLI `/login`)**
   - Stores encrypted Google OAuth 2.0 `refresh_token`s in SQLite so API syncs (like 20 TB Drive quota) never ask you to re-authenticate.
   - Manages persistent local Chromium profiles (`./data/browser-profiles/<memberId>`) plus a 1-click browser bookmarklet for web-only Google meters that lack public OAuth APIs.
3. **Daily Standup Studio (Zero Antigravity / Anthropic Token Burn)**
   - Summarizes local `git log` commits and diff stats using your monthly Google Cloud Gen AI credits (supports both **AI Studio API Key** and **Vertex AI** billing modes) and tracks token burn against your grant ledger.
4. **Portable SQLite + 1-Click JSON Backup Export / Import**
   - Export or migrate members, usage history, credit grants, and optionally encrypted credentials from **Settings -> Backup & Migration**.

---

## Quick Start (Ubuntu LTS / Debian Testing)

```bash
# 1. Install dependencies (Node.js 20+ or 22+ recommended)
cp .env.example .env
# Generate encryption key for local token storage:
sed -i "s/replace_with_64_hex_chars_from_openssl_rand_hex_32/$(openssl rand -hex 32)/" .env

npm install
npm run build -w @g1/shared

# 2. Start backend (port 3080) + Vite React UI (port 5173)
npm run dev
```

Open `http://localhost:5173`, click **`+ Add Member`** to add your Family Manager and Family Member accounts, and switch active profiles from the top bar.

---

## Private Tailscale Domain Setup (`https://one.fjfj.pl`)

Pointing `one.fjfj.pl` to your server's `100.x.y.z` Tailscale IP keeps the dashboard unreachable from the public internet while giving every family device on your Tailnet a clean domain with valid Let's Encrypt TLS (via DNS-01):

1. Create a scoped OVH API token at `https://eu.api.ovh.com/createToken/` with `GET`, `POST`, `PUT`, `DELETE` on `/domain/zone/fjfj.pl/*`.
2. Put `OVH_APP_KEY`, `OVH_APP_SECRET`, `OVH_CONSUMER_KEY`, `OVH_DOMAIN=fjfj.pl`, and `OVH_SUBDOMAIN=one` in your local `.env` (never commit `.env`).
3. Run:
   ```bash
   npm run dns:ovh
   ```
   This detects `tailscale ip -4` (and `-6`), creates/updates `one.fjfj.pl`, and refreshes the OVH DNS zone.
4. Use `deploy/Caddyfile.example` with Caddy (`caddy-dns/ovh` module) for automatic DNS-01 HTTPS on your Tailscale interface.

---

## Publishing to GitHub (`github.com/aNeutrino/google-one-dashboard`)

```bash
git init -b main
git add .
git status   # Verify .env and data/ do NOT appear
git commit -m "Initial commit: Google One AI Ultra family dashboard"
gh repo create aNeutrino/google-one-dashboard --public --source=. --remote=origin --push
```

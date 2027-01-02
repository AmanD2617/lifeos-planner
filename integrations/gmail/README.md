# LifeOS Gmail Capture Add-on

A multi-user Google Workspace Gmail add-on that extracts structured job-application details from emails and syncs them directly to **LifeOS** (`POST https://lifeos-planner-aman.vercel.app/api/capture`) using each user's personal Capture Token. It supports **1-click review & add** from any open email as well as an **optional 15-minute automated sync** with `LifeOS/Synced` label deduplication.

## What It Supports

- **1-click Add to LifeOS:** Open any application email, click **Review & add to LifeOS**, adjust any pre-filled field, and click **Add to LifeOS**. On success, the thread is labeled `LifeOS/Synced` (best-effort) so it won't be re-imported by auto-sync.
- **All LifeOS stages & channels:** Detects and lets you edit all 7 stages (`Applied`, `Processing`, `Assessment`, `Interview`, `Offer`, `Closed`, `Verify`) and all 3 channels (`On-campus`, `Off-campus`, `Unknown`), including campus placement tables and corporate ATS confirmations.
- **Manual copy fallback:** Includes a collapsible copy block at the bottom of the review card if you prefer pasting manually into **Connections → Gmail capture**.
- **Optional 15-minute automated sync:** Turn on the time-driven trigger from **Capture settings & auto-sync** (available from the add-on card and the **Universal Actions** menu). Each run processes up to 15 matching inbox threads from the last 7 days excluding `LifeOS/Synced`, skips threads without both a detected company and role, posts structured payloads only, and labels synced threads `LifeOS/Synced`.

## Minimal OAuth Scopes

Declared in [`appsscript.json`](./appsscript.json):

- `https://www.googleapis.com/auth/gmail.addons.execute` — renders the add-on UI cards and universal actions in Gmail.
- `https://www.googleapis.com/auth/gmail.addons.current.message.readonly` — reads the currently open Gmail message when you click **Review & add to LifeOS**.
- `https://www.googleapis.com/auth/script.external_request` — sends structured JSON payloads via `UrlFetchApp` only to the allow-listed LifeOS capture endpoint.
- `https://www.googleapis.com/auth/gmail.modify` — searches matching inbox threads for optional 15-minute auto-sync and applies the `LifeOS/Synced` label so threads are not re-processed.
- `https://www.googleapis.com/auth/script.scriptapp` — creates and removes your optional 15-minute `autoSyncJobEmails` time-driven trigger from the Settings card.

## Privacy & Security Boundaries

- **Per-user token storage:** Every user configures their own `lifeos_cap_...` token, stored strictly in `PropertiesService.getUserProperties()`. No user emails, tokens, or secrets are hardcoded in source code, and saved tokens are never echoed back in full (only `Configured (••••<last4>)`).
- **`urlFetchWhitelist` defense-in-depth:** [`appsscript.json`](./appsscript.json) restricts all outbound `UrlFetchApp` calls to `https://lifeos-planner-aman.vercel.app/api/capture`. Google Apps Script blocks requests to any other URL.
- **No raw body retention or transmission:** `Capture.gs` reads only the subject and first 12,000 characters of plain text in memory to extract structured fields (`company`, `role`, `stage`, `channel`, `applied`, `next`, `note`), then discards the raw message body. Only those 7 structured fields are sent to LifeOS.
- **No dynamic code execution:** Strictly deterministic regex parsing; no `eval` or `new Function`.
- **Bounded auto-sync & deduplication:** Auto-sync queries `in:inbox -label:"LifeOS/Synced" newer_than:7d (...)`, processes at most 15 threads per run, skips threads missing `company` or `role`, stops early on `401`/`403` token errors, and applies `LifeOS/Synced` on HTTP 200.

## Setup

1. **Generate your personal Capture Token in LifeOS:**
   - Sign in to LifeOS and open **Connections → Gmail capture**.
   - Generate a personal Capture Token (`lifeos_cap_...`) and copy it.
2. **Deploy the Apps Script add-on:**
   - Create a new project in [Google Apps Script](https://script.google.com/).
   - Enable **Show "appsscript.json" manifest file in editor** under **Project Settings**.
   - Copy [`appsscript.json`](./appsscript.json) and [`Capture.gs`](./Capture.gs) into the project.
   - Open **Deploy → Test deployments**, select **Google Workspace Add-on**, and click **Install**.
3. **Configure your token in Gmail:**
   - Open Gmail and click the **LifeOS Capture** side-panel icon.
   - Open **Token & auto-sync settings** (or the **⋯ → Capture settings & auto-sync** universal action).
   - Paste your `lifeos_cap_...` token and click **Save token**.
4. **Use 1-click capture (or enable auto-sync):**
   - Open any job application email, click **Review & add to LifeOS**, confirm the pre-filled fields, and click **Add to LifeOS**.
   - Optionally toggle **Turn on 15-min auto-sync** in Settings, or click **Sync matching emails now** to run an immediate batch.

## Revoke & Uninstall

1. **Revoke your LifeOS Capture Token:** In LifeOS, open **Connections → Gmail capture** and revoke/regenerate your token (immediately blocks further syncs).
2. **Disable auto-sync & clear local token:** In the Gmail add-on's **Settings** card, click **Clear saved token** (this also removes the 15-minute `autoSyncJobEmails` trigger).
3. **Uninstall the add-on:** In Google Apps Script, open **Deploy → Test deployments** and click **Uninstall** (or remove it from Gmail add-on settings).
4. **Revoke Google Account access:** In your Google Account, open **Security → Your connections to third-party apps & services**, select **LifeOS Capture**, and click **Remove access**.

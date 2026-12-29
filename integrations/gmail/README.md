# LifeOS Gmail Capture Add-on

A minimal, selected-message-only Google Workspace Gmail add-on that extracts suggested application lines from the email you currently have open so you can review and copy them into **Connections → Gmail capture** in LifeOS.

## Minimal OAuth Scopes

Declared in [`appsscript.json`](./appsscript.json):

- `https://www.googleapis.com/auth/gmail.addons.execute` — runs the add-on UI card when opened in Gmail.
- `https://www.googleapis.com/auth/gmail.addons.current.message.readonly` — reads only the single Gmail message currently open when you click **Review job details**.

## Privacy & Security Boundaries

- **No inbox-wide access:** The add-on cannot list, search, modify, or scan other messages.
- **No raw body retention:** `Capture.gs` reads only the subject and first 12,000 characters of plain text in memory to suggest `Company`, `Role`, and `Stage`, then discards the raw message body.
- **No command execution or outbound calls:** Message text is treated strictly as untrusted text and is never transmitted to LifeOS or any third-party service.
- **Manual review before saving:** Verify extracted values and dates yourself when pasting into **Connections → Gmail capture** in LifeOS.

## Setup

1. Create a new project in [Google Apps Script](https://script.google.com/).
2. Enable **Show "appsscript.json" manifest file in editor** under **Project Settings**.
3. Copy [`appsscript.json`](./appsscript.json) and [`Capture.gs`](./Capture.gs) into the project.
4. Open **Deploy → Test deployments**, select **Google Workspace Add-on**, and click **Install**.
5. In Gmail, open an application confirmation email, open the **LifeOS Capture** side-panel icon, click **Review job details**, and copy the suggested lines into **Connections → Gmail capture** in LifeOS.

## Revoke & Uninstall

1. In Google Apps Script, open **Deploy → Test deployments** and click **Uninstall** (or remove the add-on from Gmail add-on settings).
2. In your Google Account, open **Security → Your connections to third-party apps & services**, select **LifeOS Capture**, and click **Remove access**.

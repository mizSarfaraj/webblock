# WebBlock

**WebBlock** is a lightweight, zero-dependency Manifest V3 Chrome extension built with vanilla HTML, CSS, and JavaScript to block distracting websites for better focus and productivity.

## Features

- **Permanent & Timed Blocklists**
  - Maintain a **Permanent Blocklist** alongside a **Timed Blocklist** for focus sessions (e.g., `80` minutes, with quick presets for `25m`, `45m`, `80m`, and `2h`).
  - Timed blocks persist across browser restarts and service-worker sleep via `chrome.alarms`, automatically unblocking when the timer expires.
- **Website Playlists (Categories)**
  - Organize websites into reusable playlists (pre-seeded with **Social Media**, **Video & Streaming**, and **News & Forums**, plus create, edit, and delete your own).
  - Select one or more playlists at once and apply them to either the **Permanent** or **Timed** blocklist.
- **Exact Host vs. Wildcard Subdomain Control**
  - Target specific hosts like `www.youtube.com` without blocking `music.youtube.com`, or use `*.youtube.com` to block a domain and all of its subdomains.
- **Reliable Blocking Across Modern Sites**
  - Uses Chrome `declarativeNetRequest` dynamic rules plus tab navigation fallback (`chrome.tabs`) so sites using Service Workers, `CacheStorage`, or SPA routing (like YouTube) cannot bypass blocks.
  - Immediately redirects open tabs matching newly blocked sites to a focus screen.
- **Soft-Black Dark Mode (with Light Mode Toggle)**
  - Defaults to a soft-black (`#121215`) dark theme across the popup, settings page, and blocked landing page, with a one-click theme toggle (`☀` / `☾`).
- **Quick-Block & Bulk Tools**
  - Block the active browser tab directly from the popup (`Permanent` or `Timed`).
  - Bulk import domains and copy your active blocklist from the full Settings page.

---

## Domain & Subdomain Matching Rules

| Input Pattern | What Gets Blocked | Example Allowed When Blocked |
| --- | --- | --- |
| `www.youtube.com` | Exact host `www.youtube.com` only | `music.youtube.com`, `studio.youtube.com` |
| `youtube.com` | Apex `youtube.com` + `www.youtube.com` | `music.youtube.com`, `m.youtube.com` |
| `*.youtube.com` | `youtube.com` and **all** subdomains (`www`, `music`, `m`, etc.) | *(none under `youtube.com`)* |
| `music.youtube.com` | Exact host `music.youtube.com` only | `www.youtube.com` |

---

## Installation (Load Unpacked in Chrome)

1. Open `chrome://extensions` in Google Chrome.
2. Enable **Developer mode** (toggle in the top-right corner).
3. Click **Load unpacked** and select this repository folder (`webblock`).
4. Pin **WebBlock** to your Chrome toolbar for quick access.

> If you update the code later, click the **Reload** icon on the **WebBlock** card at `chrome://extensions`.

---

## Usage

### Toolbar Popup
- **Blocklist tab**:
  - Toggle blocking **Active / Paused** or switch between **Dark / Light** theme in the header.
  - Use the current-tab banner to block the site you are currently viewing permanently or for your configured timer.
  - Enter one or more domains (comma or space separated), choose **Timed Focus** or **Permanent**, set minutes (default `80`), and click **Block**.
  - Track active timers under **Timed Blocklist** (with live countdowns) and persistent entries under **Permanent Blocklist**.
- **Playlists tab**:
  - Check one or more playlists and click **Block for N m** or **Add to Permanent**.
  - Quickly create new playlists right from the popup.

### Full Settings (`options.html`)
- Manage **Timed Blocklist** and **Permanent Blocklist** side by side.
- Create/delete playlists and add or remove individual domains inside each playlist.
- Bulk import domains to either the permanent or timed blocklist, or copy your active blocklist to the clipboard.

### Focus Redirect Page (`blocked.html`)
- Navigating to a blocked website redirects to `blocked.html`, displaying the blocked pattern, whether it is permanent or timed (with a live unblock countdown), and which list or playlist matched.

---

## Project Structure

```text
webblock/
├── manifest.json        # Manifest V3 config, permissions (alarms, declarativeNetRequest, storage)
├── background.js        # Service worker: DNR sync, badge status, alarms expiry, tab fallback
├── popup.html           # Toolbar popup markup
├── popup.js             # Toolbar popup logic
├── options.html         # Full settings, playlists, and bulk import/export page
├── options.js           # Settings page logic
├── blocked.html         # Focus redirect landing page
├── blocked.js           # Blocked page details and live timer
├── styles.css           # Shared soft-black dark & light themes
├── shared/
│   ├── blocking.js      # Domain/wildcard parsing, storage CRUD, playlist & DNR rule sync
│   └── ui.js            # Shared DOM builders, theme toggle, duration presets, countdown ticker
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
└── README.md
```

import {
  ALARM_NAME,
  getEffectiveBlockedDomains,
  getSettings,
  hasExpiredEntries,
  matchesBlockedDomain,
  pruneExpiredEntries,
  syncBlockingRules
} from "./shared/blocking.js";

let cachedSettings = null;

async function getActiveSettings() {
  if (!cachedSettings) {
    cachedSettings = (await pruneExpiredEntries()).settings;
    return cachedSettings;
  }

  if (hasExpiredEntries(cachedSettings)) {
    cachedSettings = (await pruneExpiredEntries()).settings;
  }
  return cachedSettings;
}

async function updateBadge(settings) {
  if (!settings.enabled) {
    await chrome.action.setBadgeText({ text: "OFF" });
    await chrome.action.setBadgeBackgroundColor({ color: "#64748b" });
    return;
  }

  const effectiveCount = getEffectiveBlockedDomains(settings).length;
  await chrome.action.setBadgeText({
    text: effectiveCount > 0 ? String(effectiveCount) : ""
  });
  await chrome.action.setBadgeBackgroundColor({ color: "#2563eb" });
}

async function scheduleNextExpiryAlarm(settings) {
  await chrome.alarms.clear(ALARM_NAME);

  const now = Date.now();
  const futureTimestamps = [
    ...settings.timedSites.map((item) => item.expiresAt),
    ...settings.timedPlaylists.map((item) => item.expiresAt)
  ].filter((ts) => ts > now);

  if (futureTimestamps.length === 0) {
    return;
  }

  await chrome.alarms.create(ALARM_NAME, { when: Math.min(...futureTimestamps) });
}

async function redirectTabIfBlocked(tabId, url, settingsOverride) {
  if (!tabId || !url) {
    return false;
  }
  if (!url.startsWith("http://") && !url.startsWith("https://")) {
    return false;
  }

  const settings = settingsOverride || (await getActiveSettings());
  if (!settings.enabled) {
    return false;
  }

  const effectiveDomains = getEffectiveBlockedDomains(settings);
  if (effectiveDomains.length === 0) {
    return false;
  }

  const matchedDomain = matchesBlockedDomain(url, effectiveDomains);
  if (!matchedDomain) {
    return false;
  }

  const blockedUrl = chrome.runtime.getURL(
    `blocked.html?site=${encodeURIComponent(matchedDomain)}`
  );

  try {
    await chrome.tabs.update(tabId, { url: blockedUrl });
    return true;
  } catch {
    return false;
  }
}

async function redirectMatchingOpenTabs(settings) {
  if (!settings.enabled || getEffectiveBlockedDomains(settings).length === 0) {
    return;
  }

  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    await redirectTabIfBlocked(tab.id, tab.pendingUrl || tab.url, settings);
  }
}

async function applySettings(settings) {
  cachedSettings = settings;
  await syncBlockingRules(settings);
  await updateBadge(settings);
  await scheduleNextExpiryAlarm(settings);
}

async function pruneAndApply() {
  const { settings } = await pruneExpiredEntries();
  await applySettings(settings);
  return settings;
}

chrome.runtime.onInstalled.addListener(async () => {
  const settings = await pruneAndApply();
  await redirectMatchingOpenTabs(settings);
});

chrome.runtime.onStartup.addListener(async () => {
  await pruneAndApply();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM_NAME) {
    return;
  }
  await pruneAndApply();
});

// Fallback for sites served via Service Worker / CacheStorage / SPA routing
// (such as youtube.com), which can bypass declarativeNetRequest network rules.
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  const candidateUrl =
    changeInfo.url ||
    (changeInfo.status === "loading" || changeInfo.status === "complete"
      ? tab.pendingUrl || tab.url
      : null);

  if (!candidateUrl) {
    return;
  }
  await redirectTabIfBlocked(tabId, candidateUrl);
});

chrome.tabs.onCreated.addListener(async (tab) => {
  const candidateUrl = tab.pendingUrl || tab.url;
  if (!candidateUrl || !tab.id) {
    return;
  }
  await redirectTabIfBlocked(tab.id, candidateUrl);
});

chrome.tabs.onReplaced.addListener(async (addedTabId) => {
  try {
    const tab = await chrome.tabs.get(addedTabId);
    await redirectTabIfBlocked(tab.id, tab.pendingUrl || tab.url);
  } catch {
    // Tab closed before lookup
  }
});

const WATCHED_KEYS = [
  "enabled",
  "permanentSites",
  "timedSites",
  "playlists",
  "permanentPlaylistIds",
  "timedPlaylists",
  "blockedSites"
];

chrome.storage.onChanged.addListener(async (changes, areaName) => {
  if (areaName !== "local") {
    return;
  }

  if ("theme" in changes && cachedSettings) {
    cachedSettings = { ...cachedSettings, theme: changes.theme.newValue };
  }

  if (!WATCHED_KEYS.some((key) => key in changes)) {
    return;
  }

  const settings = await getSettings();
  await applySettings(settings);

  const newlyEnabled = changes.enabled && changes.enabled.newValue === true;
  const rulesAffected =
    "permanentSites" in changes ||
    "timedSites" in changes ||
    "playlists" in changes ||
    "permanentPlaylistIds" in changes ||
    "timedPlaylists" in changes;

  if (settings.enabled && (newlyEnabled || rulesAffected)) {
    await redirectMatchingOpenTabs(settings);
  }
});

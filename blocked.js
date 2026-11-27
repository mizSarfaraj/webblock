import {
  formatRemainingTime,
  getEffectiveBlockMap,
  getSettings,
  pruneExpiredEntries
} from "./shared/blocking.js";
import { applyTheme, startCountdownTicker } from "./shared/ui.js";

const params = new URLSearchParams(window.location.search);
const blockedSite = params.get("site");
const siteElement = document.getElementById("blocked-site");
const metaElement = document.getElementById("blocked-meta");
const messageElement = document.getElementById("blocked-message");

if (blockedSite) {
  siteElement.textContent = blockedSite;
  document.title = `${blockedSite} is blocked - WebBlock`;
}

let tickerId = null;

async function renderBlockDetails() {
  const settings = await getSettings();
  applyTheme(settings.theme);

  const blockMap = getEffectiveBlockMap(settings);
  const entry = blockedSite ? blockMap.get(blockedSite) : null;

  metaElement.replaceChildren();

  if (!settings.enabled) {
    messageElement.textContent =
      "WebBlock is currently paused. You can return to this site now.";
    return;
  }

  if (!entry) {
    messageElement.textContent =
      "This block has ended or been removed. You can now access the website.";
    if (tickerId) {
      clearInterval(tickerId);
      tickerId = null;
    }
    return;
  }

  if (entry.permanent) {
    const permBadge = document.createElement("span");
    permBadge.className = "badge";
    permBadge.textContent = "Permanent Block";
    metaElement.appendChild(permBadge);
  } else if (entry.expiresAt) {
    const timerBadge = document.createElement("span");
    timerBadge.className = "countdown-pill";
    timerBadge.dataset.expiresAt = String(entry.expiresAt);
    timerBadge.dataset.prefix = "Unblocks in ";
    timerBadge.textContent = `Unblocks in ${formatRemainingTime(entry.expiresAt)}`;
    metaElement.appendChild(timerBadge);
  }

  for (const source of entry.sources) {
    const sourceBadge = document.createElement("span");
    sourceBadge.className = "badge";
    sourceBadge.textContent = source;
    metaElement.appendChild(sourceBadge);
  }
}

document.getElementById("go-back-btn").addEventListener("click", () => {
  if (window.history.length > 1) {
    window.history.back();
    return;
  }

  chrome.tabs.getCurrent((tab) => {
    if (tab?.id) {
      chrome.tabs.update(tab.id, { url: "chrome://newtab" });
    }
  });
});

document.getElementById("manage-btn").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local") {
    renderBlockDetails();
  }
});

await pruneExpiredEntries();
await renderBlockDetails();
tickerId = startCountdownTicker(renderBlockDetails, metaElement);

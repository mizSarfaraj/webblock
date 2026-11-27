import {
  addPermanentSites,
  addPlaylistsToPermanent,
  addPlaylistsToTimed,
  addTimedSites,
  createPlaylist,
  getEffectiveBlockedDomains,
  getSettings,
  normalizeDomain,
  parseDomainList,
  pruneExpiredEntries,
  saveSettings
} from "./shared/blocking.js";
import {
  applyTheme,
  bindThemeToggle,
  buildPermanentListEntries,
  buildTimedListEntries,
  renderDurationPresets,
  renderListItems,
  showStatus,
  startCountdownTicker,
  updateCountdownElements
} from "./shared/ui.js";

const enabledToggle = document.getElementById("enabled-toggle");
const themeToggleBtn = document.getElementById("theme-toggle-btn");
const statusSubtitle = document.getElementById("status-subtitle");
const statusMessage = document.getElementById("status-message");
const countLabel = document.getElementById("count-label");
const openOptionsBtn = document.getElementById("open-options-btn");

const tabButtons = document.querySelectorAll(".tab-btn");
const blocklistSection = document.getElementById("tab-blocklist");
const playlistsSection = document.getElementById("tab-playlists");

const currentSiteBar = document.getElementById("current-site-bar");
const currentSiteLabel = document.getElementById("current-site-label");
const blockCurrentPermBtn = document.getElementById("block-current-perm-btn");
const blockCurrentTimedBtn = document.getElementById("block-current-timed-btn");

const addForm = document.getElementById("add-form");
const domainInput = document.getElementById("domain-input");
const blockModeSelect = document.getElementById("block-mode-select");
const siteDurationGroup = document.getElementById("site-duration-group");
const siteDurationInput = document.getElementById("site-duration-input");
const siteDurationPresets = document.getElementById("site-duration-presets");

const timedList = document.getElementById("timed-list");
const timedCountBadge = document.getElementById("timed-count-badge");
const permanentList = document.getElementById("permanent-list");
const permanentCountBadge = document.getElementById("permanent-count-badge");

const playlistSelectList = document.getElementById("playlist-select-list");
const playlistDurationInput = document.getElementById("playlist-duration-input");
const playlistDurationPresets = document.getElementById("playlist-duration-presets");
const applyPlaylistsTimedBtn = document.getElementById("apply-playlists-timed-btn");
const applyPlaylistsPermBtn = document.getElementById("apply-playlists-perm-btn");
const newPlaylistForm = document.getElementById("new-playlist-form");
const newPlaylistName = document.getElementById("new-playlist-name");
const newPlaylistSites = document.getElementById("new-playlist-sites");

let currentTabDomain = null;
const selectedPlaylistIds = new Set();

for (const btn of tabButtons) {
  btn.addEventListener("click", () => {
    const target = btn.dataset.tab;
    for (const other of tabButtons) {
      other.classList.toggle("active", other === btn);
    }
    blocklistSection.hidden = target !== "blocklist";
    playlistsSection.hidden = target !== "playlists";
  });
}

function updateModeControls() {
  siteDurationGroup.hidden = blockModeSelect.value !== "timed";
}

function updateTimedButtonLabel() {
  const playlistMins = Number(playlistDurationInput.value) || 80;
  applyPlaylistsTimedBtn.textContent = `Block for ${playlistMins}m`;
  blockCurrentTimedBtn.textContent = `${Number(siteDurationInput.value) || 80}m`;
}

blockModeSelect.addEventListener("change", updateModeControls);
siteDurationInput.addEventListener("input", updateTimedButtonLabel);
playlistDurationInput.addEventListener("input", updateTimedButtonLabel);

renderDurationPresets(siteDurationPresets, siteDurationInput, updateTimedButtonLabel);
renderDurationPresets(playlistDurationPresets, playlistDurationInput, updateTimedButtonLabel);

async function detectCurrentTab() {
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const normalized = activeTab?.url ? normalizeDomain(activeTab.url) : { ok: false };
  if (!normalized.ok) {
    currentTabDomain = null;
    currentSiteBar.hidden = true;
    return;
  }

  currentTabDomain = normalized.domain;
  currentSiteBar.hidden = false;
  currentSiteLabel.textContent = currentTabDomain;
}

function renderPlaylistSelector(settings) {
  playlistSelectList.replaceChildren();

  if (settings.playlists.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty-state";
    empty.textContent = "No playlists yet. Create one below.";
    playlistSelectList.appendChild(empty);
    return;
  }

  const permSet = new Set(settings.permanentPlaylistIds);
  const timedMap = new Map(
    settings.timedPlaylists.map((item) => [item.playlistId, item.expiresAt])
  );

  for (const playlist of settings.playlists) {
    const li = document.createElement("li");
    const label = document.createElement("label");
    label.className = "playlist-option";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = selectedPlaylistIds.has(playlist.id);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) {
        selectedPlaylistIds.add(playlist.id);
      } else {
        selectedPlaylistIds.delete(playlist.id);
      }
    });

    const content = document.createElement("div");
    content.className = "item-info";

    const titleRow = document.createElement("div");
    titleRow.className = "item-meta";

    const name = document.createElement("span");
    name.className = "site-domain";
    name.textContent = playlist.name;

    const countBadge = document.createElement("span");
    countBadge.className = "badge";
    countBadge.textContent = `${playlist.sites.length} sites`;
    titleRow.append(name, countBadge);

    if (permSet.has(playlist.id)) {
      const permBadge = document.createElement("span");
      permBadge.className = "badge";
      permBadge.textContent = "Permanent";
      titleRow.appendChild(permBadge);
    }

    if (timedMap.has(playlist.id)) {
      const timerBadge = document.createElement("span");
      timerBadge.className = "countdown-pill";
      timerBadge.dataset.expiresAt = String(timedMap.get(playlist.id));
      titleRow.appendChild(timerBadge);
    }

    const preview = document.createElement("span");
    preview.className = "playlist-sites-preview";
    preview.textContent =
      playlist.sites.length > 0 ? playlist.sites.join(", ") : "Empty playlist";

    content.append(titleRow, preview);
    label.append(checkbox, content);
    li.appendChild(label);
    playlistSelectList.appendChild(li);
  }
}

async function refresh() {
  const settings = await getSettings();

  applyTheme(settings.theme);
  enabledToggle.checked = settings.enabled;
  statusSubtitle.textContent = settings.enabled
    ? "Blocking active"
    : "Blocking paused";

  const totalEffective = getEffectiveBlockedDomains(settings).length;
  countLabel.textContent = `${totalEffective} active ${
    totalEffective === 1 ? "site" : "sites"
  } blocked`;

  const onItemRemoved = async (message) => {
    showStatus(statusMessage, message, "info");
    await refresh();
  };

  const timedEntries = buildTimedListEntries(settings, onItemRemoved);
  timedCountBadge.textContent = String(timedEntries.length);
  renderListItems(
    timedList,
    timedEntries,
    "No timed blocks active. Set a timer above for focused sessions."
  );

  const permanentEntries = buildPermanentListEntries(settings, onItemRemoved);
  permanentCountBadge.textContent = String(permanentEntries.length);
  renderListItems(permanentList, permanentEntries, "No permanent blocks yet.");

  renderPlaylistSelector(settings);
  updateCountdownElements(document);
  updateTimedButtonLabel();
}

enabledToggle.addEventListener("change", async () => {
  await saveSettings({ enabled: enabledToggle.checked });
  showStatus(
    statusMessage,
    enabledToggle.checked ? "Website blocking enabled." : "Website blocking paused.",
    "info"
  );
  await refresh();
});

blockCurrentPermBtn.addEventListener("click", async () => {
  if (!currentTabDomain) return;
  await addPermanentSites([currentTabDomain]);
  showStatus(statusMessage, `Permanently blocked ${currentTabDomain}.`, "success");
  await refresh();
});

blockCurrentTimedBtn.addEventListener("click", async () => {
  if (!currentTabDomain) return;
  try {
    const result = await addTimedSites([currentTabDomain], siteDurationInput.value);
    showStatus(
      statusMessage,
      `Blocked ${currentTabDomain} for ${result.minutes} min.`,
      "success"
    );
    await refresh();
  } catch (err) {
    showStatus(statusMessage, err.message, "error");
  }
});

addForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const { domains, errors } = parseDomainList(domainInput.value);

  if (domains.length === 0) {
    showStatus(
      statusMessage,
      errors[0] || "Enter a website such as www.youtube.com.",
      "error"
    );
    return;
  }

  try {
    if (blockModeSelect.value === "timed") {
      const result = await addTimedSites(domains, siteDurationInput.value);
      domainInput.value = "";
      showStatus(
        statusMessage,
        `Blocked ${domains.join(", ")} for ${result.minutes} min.`,
        "success"
      );
    } else {
      const { addedCount } = await addPermanentSites(domains);
      domainInput.value = "";
      showStatus(
        statusMessage,
        addedCount > 0
          ? `Permanently blocked ${domains.join(", ")}.`
          : "Already in permanent blocklist.",
        addedCount > 0 ? "success" : "info"
      );
    }
    await refresh();
  } catch (err) {
    showStatus(statusMessage, err.message, "error");
  }
});

applyPlaylistsPermBtn.addEventListener("click", async () => {
  if (selectedPlaylistIds.size === 0) {
    showStatus(statusMessage, "Select at least one playlist first.", "error");
    return;
  }
  const { addedCount } = await addPlaylistsToPermanent([...selectedPlaylistIds]);
  selectedPlaylistIds.clear();
  showStatus(
    statusMessage,
    addedCount > 0
      ? `Added ${addedCount} ${addedCount === 1 ? "playlist" : "playlists"} to permanent blocklist.`
      : "Selected playlists are already in your permanent blocklist.",
    addedCount > 0 ? "success" : "info"
  );
  await refresh();
});

applyPlaylistsTimedBtn.addEventListener("click", async () => {
  if (selectedPlaylistIds.size === 0) {
    showStatus(statusMessage, "Select at least one playlist first.", "error");
    return;
  }
  try {
    const ids = [...selectedPlaylistIds];
    const result = await addPlaylistsToTimed(ids, playlistDurationInput.value);
    selectedPlaylistIds.clear();
    showStatus(
      statusMessage,
      `Blocked ${ids.length} ${ids.length === 1 ? "playlist" : "playlists"} for ${result.minutes} min.`,
      "success"
    );
    await refresh();
  } catch (err) {
    showStatus(statusMessage, err.message, "error");
  }
});

newPlaylistForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const { domains, errors } = parseDomainList(newPlaylistSites.value);
  if (errors.length > 0 && domains.length === 0) {
    showStatus(statusMessage, errors[0], "error");
    return;
  }

  try {
    const { playlist } = await createPlaylist(newPlaylistName.value, domains);
    newPlaylistName.value = "";
    newPlaylistSites.value = "";
    selectedPlaylistIds.add(playlist.id);
    showStatus(statusMessage, `Created playlist "${playlist.name}".`, "success");
    await refresh();
  } catch (err) {
    showStatus(statusMessage, err.message, "error");
  }
});

openOptionsBtn.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

updateModeControls();
const initialSettings = (await pruneExpiredEntries()).settings;
bindThemeToggle(themeToggleBtn, initialSettings.theme);
startCountdownTicker(refresh);
await detectCurrentTab();
await refresh();

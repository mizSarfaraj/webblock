import {
  addPermanentSites,
  addPlaylistsToPermanent,
  addPlaylistsToTimed,
  addTimedSites,
  createPlaylist,
  deletePlaylist,
  getEffectiveBlockedDomains,
  getSettings,
  parseDomainList,
  pruneExpiredEntries,
  saveSettings,
  updatePlaylist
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
const toggleText = document.getElementById("toggle-text");
const statusMessage = document.getElementById("status-message");

const timedAddForm = document.getElementById("timed-add-form");
const timedDomainInput = document.getElementById("timed-domain-input");
const timedDurationInput = document.getElementById("timed-duration-input");
const timedDurationPresets = document.getElementById("timed-duration-presets");
const timedList = document.getElementById("timed-list");
const clearTimedBtn = document.getElementById("clear-timed-btn");

const permAddForm = document.getElementById("perm-add-form");
const permDomainInput = document.getElementById("perm-domain-input");
const permanentList = document.getElementById("permanent-list");
const clearPermBtn = document.getElementById("clear-perm-btn");

const playlistDurationInput = document.getElementById("playlist-duration-input");
const playlistDurationPresets = document.getElementById("playlist-duration-presets");
const applyPlaylistsTimedBtn = document.getElementById("apply-playlists-timed-btn");
const applyPlaylistsPermBtn = document.getElementById("apply-playlists-perm-btn");
const playlistCards = document.getElementById("playlist-cards");

const createPlaylistForm = document.getElementById("create-playlist-form");
const newPlaylistName = document.getElementById("new-playlist-name");
const newPlaylistSites = document.getElementById("new-playlist-sites");

const bulkInput = document.getElementById("bulk-input");
const bulkPermBtn = document.getElementById("bulk-perm-btn");
const bulkTimedBtn = document.getElementById("bulk-timed-btn");
const exportBtn = document.getElementById("export-btn");

const selectedPlaylistIds = new Set();

function syncButtonDurations() {
  const playlistMins = Number(playlistDurationInput.value) || 80;
  applyPlaylistsTimedBtn.textContent = `Block Selected for ${playlistMins}m`;
  const timedMins = Number(timedDurationInput.value) || 80;
  bulkTimedBtn.textContent = `Import to Timed (${timedMins}m)`;
}

renderDurationPresets(timedDurationPresets, timedDurationInput, syncButtonDurations);
renderDurationPresets(
  playlistDurationPresets,
  playlistDurationInput,
  syncButtonDurations
);
timedDurationInput.addEventListener("input", syncButtonDurations);
playlistDurationInput.addEventListener("input", syncButtonDurations);

function renderPlaylistsManager(settings) {
  playlistCards.replaceChildren();

  if (settings.playlists.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "No playlists yet. Create one below to group related sites.";
    playlistCards.appendChild(empty);
    return;
  }

  const permSet = new Set(settings.permanentPlaylistIds);
  const timedMap = new Map(
    settings.timedPlaylists.map((item) => [item.playlistId, item.expiresAt])
  );

  for (const playlist of settings.playlists) {
    const card = document.createElement("div");
    card.className = "playlist-card";

    const header = document.createElement("div");
    header.className = "playlist-card-header";

    const left = document.createElement("label");
    left.className = "inline-row";
    left.style.cursor = "pointer";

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

    const title = document.createElement("strong");
    title.textContent = playlist.name;

    const countBadge = document.createElement("span");
    countBadge.className = "badge";
    countBadge.textContent = `${playlist.sites.length} sites`;

    left.append(checkbox, title, countBadge);

    if (permSet.has(playlist.id)) {
      const permBadge = document.createElement("span");
      permBadge.className = "badge";
      permBadge.textContent = "In Permanent";
      left.appendChild(permBadge);
    }

    if (timedMap.has(playlist.id)) {
      const timerBadge = document.createElement("span");
      timerBadge.className = "countdown-pill";
      timerBadge.dataset.expiresAt = String(timedMap.get(playlist.id));
      left.appendChild(timerBadge);
    }

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "btn-remove";
    deleteBtn.textContent = "Delete Playlist";
    deleteBtn.addEventListener("click", async () => {
      selectedPlaylistIds.delete(playlist.id);
      await deletePlaylist(playlist.id);
      showStatus(statusMessage, `Deleted playlist "${playlist.name}".`, "info");
      await refresh();
    });

    header.append(left, deleteBtn);

    const chipsWrap = document.createElement("div");
    chipsWrap.className = "site-chips";

    if (playlist.sites.length === 0) {
      const none = document.createElement("span");
      none.className = "subtitle";
      none.textContent = "No websites in this playlist yet.";
      chipsWrap.appendChild(none);
    } else {
      for (const site of playlist.sites) {
        const chip = document.createElement("span");
        chip.className = "site-chip";

        const siteLabel = document.createElement("span");
        siteLabel.textContent = site;

        const rmBtn = document.createElement("button");
        rmBtn.type = "button";
        rmBtn.textContent = "×";
        rmBtn.title = `Remove ${site} from ${playlist.name}`;
        rmBtn.addEventListener("click", async () => {
          await updatePlaylist(playlist.id, {
            sites: playlist.sites.filter((item) => item !== site)
          });
          await refresh();
        });

        chip.append(siteLabel, rmBtn);
        chipsWrap.appendChild(chip);
      }
    }

    const addSiteForm = document.createElement("form");
    addSiteForm.className = "add-form";

    const addSiteInput = document.createElement("input");
    addSiteInput.type = "text";
    addSiteInput.placeholder = `Add websites to ${playlist.name} (e.g. www.youtube.com, *.x.com)`;
    addSiteInput.autocomplete = "off";

    const addSiteBtn = document.createElement("button");
    addSiteBtn.type = "submit";
    addSiteBtn.className = "btn-secondary btn-sm";
    addSiteBtn.textContent = "Add Sites";

    addSiteForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const { domains, errors } = parseDomainList(addSiteInput.value);
      if (domains.length === 0) {
        showStatus(
          statusMessage,
          errors[0] || "Enter at least one valid domain.",
          "error"
        );
        return;
      }
      await updatePlaylist(playlist.id, {
        sites: [...playlist.sites, ...domains]
      });
      addSiteInput.value = "";
      showStatus(
        statusMessage,
        `Added ${domains.join(", ")} to "${playlist.name}".`,
        "success"
      );
      await refresh();
    });

    addSiteForm.append(addSiteInput, addSiteBtn);
    card.append(header, chipsWrap, addSiteForm);
    playlistCards.appendChild(card);
  }
}

async function refresh() {
  const settings = await getSettings();

  applyTheme(settings.theme);
  enabledToggle.checked = settings.enabled;
  toggleText.textContent = settings.enabled ? "Active" : "Paused";

  const onItemRemoved = async (message) => {
    showStatus(statusMessage, message, "info");
    await refresh();
  };

  const timedEntries = buildTimedListEntries(settings, onItemRemoved);
  clearTimedBtn.disabled = timedEntries.length === 0;
  renderListItems(
    timedList,
    timedEntries,
    "No timed websites or playlists active."
  );

  const permanentEntries = buildPermanentListEntries(settings, onItemRemoved);
  clearPermBtn.disabled = permanentEntries.length === 0;
  renderListItems(
    permanentList,
    permanentEntries,
    "No permanent websites or playlists added."
  );

  renderPlaylistsManager(settings);
  updateCountdownElements(document);
  syncButtonDurations();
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

async function handleDomainForm(inputEl, emptyError, onValidDomains) {
  const { domains, errors } = parseDomainList(inputEl.value);
  if (domains.length === 0) {
    showStatus(statusMessage, errors[0] || emptyError, "error");
    return;
  }

  try {
    const message = await onValidDomains(domains);
    inputEl.value = "";
    showStatus(statusMessage, message.text, message.type);
    await refresh();
  } catch (err) {
    showStatus(statusMessage, err.message, "error");
  }
}

timedAddForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  await handleDomainForm(
    timedDomainInput,
    "Enter a valid domain such as www.youtube.com.",
    async (domains) => {
      const result = await addTimedSites(domains, timedDurationInput.value);
      return {
        text: `Blocked ${domains.join(", ")} for ${result.minutes} minutes.`,
        type: "success"
      };
    }
  );
});

permAddForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  await handleDomainForm(
    permDomainInput,
    "Enter a valid domain such as *.facebook.com.",
    async (domains) => {
      const { addedCount } = await addPermanentSites(domains);
      return {
        text:
          addedCount > 0
            ? `Added ${addedCount} ${addedCount === 1 ? "site" : "sites"} to permanent blocklist.`
            : "Already in permanent blocklist.",
        type: addedCount > 0 ? "success" : "info"
      };
    }
  );
});

clearTimedBtn.addEventListener("click", async () => {
  await saveSettings({ timedSites: [], timedPlaylists: [] });
  showStatus(statusMessage, "Cleared timed blocklist.", "info");
  await refresh();
});

clearPermBtn.addEventListener("click", async () => {
  await saveSettings({ permanentSites: [], permanentPlaylistIds: [] });
  showStatus(statusMessage, "Cleared permanent blocklist.", "info");
  await refresh();
});

applyPlaylistsPermBtn.addEventListener("click", async () => {
  if (selectedPlaylistIds.size === 0) {
    showStatus(statusMessage, "Select at least one playlist checkbox first.", "error");
    return;
  }
  const { addedCount } = await addPlaylistsToPermanent([...selectedPlaylistIds]);
  selectedPlaylistIds.clear();
  showStatus(
    statusMessage,
    addedCount > 0
      ? `Added ${addedCount} ${addedCount === 1 ? "playlist" : "playlists"} to permanent blocklist.`
      : "Selected playlists are already in permanent blocklist.",
    addedCount > 0 ? "success" : "info"
  );
  await refresh();
});

applyPlaylistsTimedBtn.addEventListener("click", async () => {
  if (selectedPlaylistIds.size === 0) {
    showStatus(statusMessage, "Select at least one playlist checkbox first.", "error");
    return;
  }
  try {
    const ids = [...selectedPlaylistIds];
    const result = await addPlaylistsToTimed(ids, playlistDurationInput.value);
    selectedPlaylistIds.clear();
    showStatus(
      statusMessage,
      `Blocked ${ids.length} ${ids.length === 1 ? "playlist" : "playlists"} for ${result.minutes} minutes.`,
      "success"
    );
    await refresh();
  } catch (err) {
    showStatus(statusMessage, err.message, "error");
  }
});

createPlaylistForm.addEventListener("submit", async (event) => {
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
    showStatus(statusMessage, `Created playlist "${playlist.name}".`, "success");
    await refresh();
  } catch (err) {
    showStatus(statusMessage, err.message, "error");
  }
});

bulkPermBtn.addEventListener("click", async () => {
  await handleDomainForm(
    bulkInput,
    "Paste at least one valid domain.",
    async (domains) => {
      const { addedCount } = await addPermanentSites(domains);
      return {
        text: `Imported ${addedCount} new ${addedCount === 1 ? "site" : "sites"} to permanent list.`,
        type: "success"
      };
    }
  );
});

bulkTimedBtn.addEventListener("click", async () => {
  await handleDomainForm(
    bulkInput,
    "Paste at least one valid domain.",
    async (domains) => {
      const result = await addTimedSites(domains, timedDurationInput.value);
      return {
        text: `Blocked ${domains.length} ${domains.length === 1 ? "site" : "sites"} for ${result.minutes} minutes.`,
        type: "success"
      };
    }
  );
});

exportBtn.addEventListener("click", async () => {
  const settings = await getSettings();
  const domains = getEffectiveBlockedDomains(settings);
  if (domains.length === 0) {
    showStatus(statusMessage, "No active blocked sites to copy.", "info");
    return;
  }
  await navigator.clipboard.writeText(domains.join("\n"));
  showStatus(statusMessage, `Copied ${domains.length} blocked sites.`, "success");
});

const initialSettings = (await pruneExpiredEntries()).settings;
const syncThemeToggle = bindThemeToggle(themeToggleBtn, initialSettings.theme);

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local") {
    if (changes.theme?.newValue) {
      syncThemeToggle(changes.theme.newValue);
    }
    refresh();
  }
});

startCountdownTicker(refresh);
await refresh();

import {
  DURATION_PRESETS,
  formatRemainingTime,
  pruneExpiredEntries,
  removePermanentSite,
  removePlaylistFromPermanent,
  removePlaylistFromTimed,
  removeTimedSite,
  saveSettings
} from "./blocking.js";

export function applyTheme(theme) {
  const resolved = theme === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = resolved;
  return resolved;
}

export function bindThemeToggle(buttonElement, currentTheme) {
  let theme = applyTheme(currentTheme);

  const render = () => {
    const isDark = theme === "dark";
    buttonElement.textContent = isDark ? "☀" : "☾";
    buttonElement.title = isDark ? "Switch to light mode" : "Switch to dark mode";
    buttonElement.setAttribute("aria-label", buttonElement.title);
  };

  render();

  buttonElement.addEventListener("click", async () => {
    theme = theme === "dark" ? "light" : "dark";
    applyTheme(theme);
    render();
    await saveSettings({ theme });
  });

  return (nextTheme) => {
    theme = applyTheme(nextTheme);
    render();
  };
}

export function showStatus(element, message, type = "info") {
  element.textContent = message;
  element.className = `status-message status-${type}`;
  element.hidden = !message;
}

/**
 * Build unified display entries for the Timed Blocklist (playlists + individual sites).
 */
export function buildTimedListEntries(settings, onRemoved) {
  const playlistById = new Map(settings.playlists.map((pl) => [pl.id, pl]));

  return [
    ...settings.timedPlaylists
      .map((item) => {
        const pl = playlistById.get(item.playlistId);
        if (!pl) return null;
        return {
          title: pl.name,
          badge: `Playlist • ${pl.sites.length} sites`,
          expiresAt: item.expiresAt,
          actionLabel: "Cancel",
          onAction: async () => {
            await removePlaylistFromTimed(pl.id);
            await onRemoved(`Canceled timer for ${pl.name}.`);
          }
        };
      })
      .filter(Boolean),
    ...settings.timedSites.map((item) => ({
      title: item.domain,
      badge: "Site",
      expiresAt: item.expiresAt,
      actionLabel: "Cancel",
      onAction: async () => {
        await removeTimedSite(item.domain);
        await onRemoved(`Canceled timer for ${item.domain}.`);
      }
    }))
  ];
}

/**
 * Build unified display entries for the Permanent Blocklist (playlists + individual sites).
 */
export function buildPermanentListEntries(settings, onRemoved) {
  const playlistById = new Map(settings.playlists.map((pl) => [pl.id, pl]));

  return [
    ...settings.permanentPlaylistIds
      .map((id) => {
        const pl = playlistById.get(id);
        if (!pl) return null;
        return {
          title: pl.name,
          badge: `Playlist • ${pl.sites.length} sites`,
          actionLabel: "Remove",
          onAction: async () => {
            await removePlaylistFromPermanent(pl.id);
            await onRemoved(`Removed playlist ${pl.name}.`);
          }
        };
      })
      .filter(Boolean),
    ...settings.permanentSites.map((domain) => ({
      title: domain,
      badge: "Site",
      actionLabel: "Remove",
      onAction: async () => {
        await removePermanentSite(domain);
        await onRemoved(`Removed ${domain} from permanent list.`);
      }
    }))
  ];
}

/**
 * Render blocklist entries (permanent or timed, site or playlist) uniformly.
 * Each entry: { title, badge, expiresAt?, actionLabel, onAction }
 */
export function renderListItems(container, entries, emptyText) {
  container.replaceChildren();

  if (entries.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty-state";
    empty.textContent = emptyText;
    container.appendChild(empty);
    return;
  }

  for (const entry of entries) {
    const item = document.createElement("li");
    item.className = "site-item";

    const info = document.createElement("div");
    info.className = "item-info";

    const title = document.createElement("span");
    title.className = "site-domain";
    title.textContent = entry.title;

    const meta = document.createElement("div");
    meta.className = "item-meta";

    if (entry.badge) {
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = entry.badge;
      meta.appendChild(badge);
    }

    if (typeof entry.expiresAt === "number") {
      const countdown = document.createElement("span");
      countdown.className = "countdown-pill";
      countdown.dataset.expiresAt = String(entry.expiresAt);
      countdown.textContent = formatRemainingTime(entry.expiresAt);
      meta.appendChild(countdown);
    }

    info.append(title);
    if (meta.childNodes.length > 0) {
      info.append(meta);
    }

    const actionBtn = document.createElement("button");
    actionBtn.type = "button";
    actionBtn.className = "btn-remove";
    actionBtn.textContent = entry.actionLabel || "Remove";
    actionBtn.addEventListener("click", entry.onAction);

    item.append(info, actionBtn);
    container.appendChild(item);
  }
}

export function renderDurationPresets(container, inputElement, onPick) {
  container.replaceChildren();
  for (const mins of DURATION_PRESETS) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip";
    chip.textContent = mins >= 60 && mins % 60 === 0 ? `${mins / 60}h` : `${mins}m`;
    chip.title = `Set timer to ${mins} minutes`;
    chip.addEventListener("click", () => {
      inputElement.value = String(mins);
      if (onPick) onPick(mins);
    });
    container.appendChild(chip);
  }
}

/**
 * Update all [data-expires-at] countdown spans inside root.
 * Returns true if at least one timer just expired.
 */
export function updateCountdownElements(root = document) {
  const now = Date.now();
  let hasExpired = false;
  const nodes = root.querySelectorAll("[data-expires-at]");

  for (const node of nodes) {
    const expiresAt = Number(node.dataset.expiresAt);
    const prefix = node.dataset.prefix || "";
    if (!Number.isFinite(expiresAt) || expiresAt <= now) {
      hasExpired = true;
      node.textContent = "Expired";
    } else {
      node.textContent = `${prefix}${formatRemainingTime(expiresAt, now)}`;
    }
  }

  return hasExpired;
}

/**
 * Start a 1-second countdown ticker that prunes expired entries only when needed.
 */
export function startCountdownTicker(onExpired, root = document) {
  return setInterval(async () => {
    if (updateCountdownElements(root)) {
      await pruneExpiredEntries();
      await onExpired();
    }
  }, 1000);
}

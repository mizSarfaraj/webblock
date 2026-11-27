export const DEFAULT_PLAYLISTS = [
  {
    id: "social-media",
    name: "Social Media",
    sites: ["*.x.com", "*.facebook.com", "*.instagram.com", "*.tiktok.com", "*.reddit.com"]
  },
  {
    id: "video-streaming",
    name: "Video & Streaming",
    sites: ["www.youtube.com", "youtube.com", "youtu.be", "*.twitch.tv", "*.netflix.com"]
  },
  {
    id: "news-forums",
    name: "News & Forums",
    sites: ["news.ycombinator.com", "*.cnn.com", "*.bbc.com"]
  }
];

export const DEFAULT_SETTINGS = {
  initialized: true,
  enabled: true,
  theme: "dark",
  permanentSites: [],
  timedSites: [],
  playlists: DEFAULT_PLAYLISTS,
  permanentPlaylistIds: [],
  timedPlaylists: []
};

export const DURATION_PRESETS = [25, 45, 80, 120];
export const ALARM_NAME = "webblock-expiry-check";

const DOMAIN_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

let syncQueue = Promise.resolve();

function uniqueSorted(items) {
  return [...new Set(items)].sort((a, b) => a.localeCompare(b));
}

function mergeUniqueItems(existing, additions) {
  const merged = [...existing];
  let addedCount = 0;
  for (const item of additions) {
    if (!merged.includes(item)) {
      merged.push(item);
      addedCount += 1;
    }
  }
  return { merged, addedCount };
}

/**
 * Normalize and validate a user-entered domain, wildcard (*.domain.com), or URL.
 * Preserves subdomains (such as "www.youtube.com") and "*." wildcard prefixes.
 */
export function normalizeDomain(rawInput) {
  if (typeof rawInput !== "string") {
    return { ok: false, error: "Please enter a website domain." };
  }

  const trimmed = rawInput.trim().toLowerCase();
  if (!trimmed) {
    return { ok: false, error: "Please enter a website domain." };
  }

  let hasWildcard = false;
  let candidate = trimmed;

  if (/^(?:https?:\/\/)?\*\./i.test(candidate)) {
    hasWildcard = true;
    candidate = candidate.replace(/^(https?:\/\/)?\*\./i, "$1");
  }

  let hostname = candidate;
  try {
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)
      ? candidate
      : `https://${candidate}`;
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { ok: false, error: "Only http and https websites can be blocked." };
    }
    hostname = parsed.hostname;
  } catch {
    return { ok: false, error: `Invalid website format: "${rawInput.trim()}"` };
  }

  hostname = hostname.replace(/\.+$/, "");

  if (!DOMAIN_PATTERN.test(hostname)) {
    return {
      ok: false,
      error: `Enter a valid domain like www.youtube.com or *.youtube.com (got "${rawInput.trim()}").`
    };
  }

  if (hasWildcard) {
    return { ok: true, domain: `*.${hostname.replace(/^www\./, "")}` };
  }

  return { ok: true, domain: hostname };
}

/**
 * Parse a comma, whitespace, or newline separated list of domains.
 */
export function parseDomainList(rawText) {
  const tokens = String(rawText || "")
    .split(/[\s,;]+/)
    .map((token) => token.trim())
    .filter(Boolean);

  const domains = [];
  const errors = [];

  for (const token of tokens) {
    const result = normalizeDomain(token);
    if (result.ok) {
      if (!domains.includes(result.domain)) {
        domains.push(result.domain);
      }
    } else {
      errors.push(result.error);
    }
  }

  return { domains, errors };
}

export function validateDurationMinutes(rawMinutes) {
  const minutes = Number(rawMinutes);
  if (!Number.isFinite(minutes) || minutes <= 0) {
    return { ok: false, error: "Enter a timer duration greater than 0 minutes." };
  }
  if (minutes > 1440 * 7) {
    return { ok: false, error: "Timer duration cannot exceed 7 days (10080 minutes)." };
  }
  return { ok: true, minutes: Math.round(minutes) };
}

export function formatRemainingTime(expiresAt, now = Date.now()) {
  const remainingMs = Math.max(0, expiresAt - now);
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}h ${minutes}m ${seconds}s`;
  }
  if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  }
  return `${seconds}s`;
}

export function patternMatchesHost(pattern, host) {
  if (pattern.startsWith("*.")) {
    const base = pattern.slice(2);
    return host === base || host.endsWith(`.${base}`);
  }
  if (host === pattern) {
    return true;
  }
  // Bare 2-label domains (e.g. "youtube.com") cover apex + "www." without blocking
  // unrelated subdomains such as "music.youtube.com".
  if (pattern.split(".").length === 2 && host === `www.${pattern}`) {
    return true;
  }
  return false;
}

/**
 * Check whether a URL's hostname matches any blocked pattern.
 * "*.domain.com" matches apex and all subdomains; specific hosts match exactly.
 */
export function matchesBlockedDomain(urlString, blockedPatterns) {
  try {
    const parsed = new URL(urlString);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    for (const pattern of blockedPatterns) {
      if (patternMatchesHost(pattern, host)) {
        return pattern;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function normalizeStoredSettings(raw, now = Date.now()) {
  const legacyPermanent = Array.isArray(raw.blockedSites) ? raw.blockedSites : [];
  const permanentSites = Array.isArray(raw.permanentSites)
    ? raw.permanentSites
    : legacyPermanent;

  const timedSites = Array.isArray(raw.timedSites)
    ? raw.timedSites.filter(
        (item) =>
          item &&
          typeof item.domain === "string" &&
          typeof item.expiresAt === "number" &&
          item.expiresAt > now
      )
    : [];

  const playlists = Array.isArray(raw.playlists)
    ? raw.playlists
    : raw.initialized
      ? []
      : DEFAULT_PLAYLISTS.map((pl) => ({ ...pl, sites: [...pl.sites] }));

  const validPlaylistIds = new Set(playlists.map((pl) => pl.id));

  const permanentPlaylistIds = Array.isArray(raw.permanentPlaylistIds)
    ? raw.permanentPlaylistIds.filter((id) => validPlaylistIds.has(id))
    : [];

  const timedPlaylists = Array.isArray(raw.timedPlaylists)
    ? raw.timedPlaylists.filter(
        (item) =>
          item &&
          validPlaylistIds.has(item.playlistId) &&
          typeof item.expiresAt === "number" &&
          item.expiresAt > now
      )
    : [];

  return {
    initialized: true,
    enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : true,
    theme: raw.theme === "light" ? "light" : "dark",
    permanentSites: uniqueSorted(permanentSites),
    timedSites,
    playlists,
    permanentPlaylistIds: [...new Set(permanentPlaylistIds)],
    timedPlaylists
  };
}

/**
 * Build a map of every currently blocked domain with its permanent/timed status and sources.
 */
export function getEffectiveBlockMap(settings, now = Date.now()) {
  const map = new Map();
  const playlistById = new Map(settings.playlists.map((pl) => [pl.id, pl]));

  const addEntry = (domain, { permanent, expiresAt, source }) => {
    const current = map.get(domain) || {
      domain,
      permanent: false,
      expiresAt: null,
      sources: []
    };

    if (permanent) {
      current.permanent = true;
      current.expiresAt = null;
    } else if (!current.permanent && typeof expiresAt === "number" && expiresAt > now) {
      current.expiresAt = current.expiresAt
        ? Math.max(current.expiresAt, expiresAt)
        : expiresAt;
    }

    if (source && !current.sources.includes(source)) {
      current.sources.push(source);
    }

    map.set(domain, current);
  };

  for (const domain of settings.permanentSites) {
    addEntry(domain, { permanent: true, expiresAt: null, source: "Permanent list" });
  }

  for (const item of settings.timedSites) {
    if (item.expiresAt > now) {
      addEntry(item.domain, {
        permanent: false,
        expiresAt: item.expiresAt,
        source: "Timed list"
      });
    }
  }

  for (const playlistId of settings.permanentPlaylistIds) {
    const playlist = playlistById.get(playlistId);
    if (!playlist) continue;
    for (const domain of playlist.sites) {
      addEntry(domain, {
        permanent: true,
        expiresAt: null,
        source: `Playlist: ${playlist.name}`
      });
    }
  }

  for (const item of settings.timedPlaylists) {
    if (item.expiresAt <= now) continue;
    const playlist = playlistById.get(item.playlistId);
    if (!playlist) continue;
    for (const domain of playlist.sites) {
      addEntry(domain, {
        permanent: false,
        expiresAt: item.expiresAt,
        source: `Timed playlist: ${playlist.name}`
      });
    }
  }

  return map;
}

export function getEffectiveBlockedDomains(settings, now = Date.now()) {
  return [...getEffectiveBlockMap(settings, now).keys()].sort((a, b) =>
    a.localeCompare(b)
  );
}

export function hasExpiredEntries(settings, now = Date.now()) {
  return (
    settings.timedSites.some((item) => item.expiresAt <= now) ||
    settings.timedPlaylists.some((item) => item.expiresAt <= now)
  );
}

export async function getSettings() {
  const raw = await chrome.storage.local.get(null);
  return normalizeStoredSettings(raw);
}

export async function saveSettings(partial) {
  const raw = await chrome.storage.local.get(null);
  const current = normalizeStoredSettings(raw);
  const next = normalizeStoredSettings({
    ...current,
    ...partial,
    initialized: true
  });

  await chrome.storage.local.set(next);
  if ("blockedSites" in raw) {
    await chrome.storage.local.remove("blockedSites");
  }
  if (typeof chrome !== "undefined" && chrome.declarativeNetRequest) {
    await syncBlockingRules(next);
  }
  return next;
}

export async function pruneExpiredEntries(now = Date.now()) {
  const raw = await chrome.storage.local.get(null);
  const rawTimedSites = Array.isArray(raw.timedSites) ? raw.timedSites : [];
  const rawTimedPlaylists = Array.isArray(raw.timedPlaylists) ? raw.timedPlaylists : [];

  const hasExpiredSites = rawTimedSites.some((item) => !item || item.expiresAt <= now);
  const hasExpiredPlaylists = rawTimedPlaylists.some(
    (item) => !item || item.expiresAt <= now
  );

  const normalized = normalizeStoredSettings(raw, now);
  if (hasExpiredSites || hasExpiredPlaylists || !raw.initialized) {
    await chrome.storage.local.set(normalized);
  }
  return { settings: normalized, pruned: hasExpiredSites || hasExpiredPlaylists };
}

export async function addPermanentSites(domains) {
  const current = await getSettings();
  const { merged, addedCount } = mergeUniqueItems(current.permanentSites, domains);
  const settings = await saveSettings({ permanentSites: merged });
  return { settings, addedCount };
}

export async function removePermanentSite(domain) {
  const current = await getSettings();
  return saveSettings({
    permanentSites: current.permanentSites.filter((item) => item !== domain)
  });
}

export async function addTimedSites(domains, durationMinutes) {
  const valid = validateDurationMinutes(durationMinutes);
  if (!valid.ok) {
    throw new Error(valid.error);
  }

  const current = await getSettings();
  const expiresAt = Date.now() + valid.minutes * 60_000;
  const byDomain = new Map(current.timedSites.map((item) => [item.domain, item]));

  for (const domain of domains) {
    byDomain.set(domain, { domain, expiresAt });
  }

  const timedSites = [...byDomain.values()].sort((a, b) =>
    a.domain.localeCompare(b.domain)
  );
  const settings = await saveSettings({ timedSites });
  return { settings, expiresAt, minutes: valid.minutes };
}

export async function removeTimedSite(domain) {
  const current = await getSettings();
  return saveSettings({
    timedSites: current.timedSites.filter((item) => item.domain !== domain)
  });
}

function slugifyPlaylistId(name, existingIds) {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "playlist";

  if (!existingIds.has(base)) {
    return base;
  }

  let suffix = 2;
  while (existingIds.has(`${base}-${suffix}`)) {
    suffix += 1;
  }
  return `${base}-${suffix}`;
}

export async function createPlaylist(name, domains = []) {
  const trimmedName = String(name || "").trim();
  if (!trimmedName) {
    throw new Error("Please enter a playlist name.");
  }

  const current = await getSettings();
  const existingIds = new Set(current.playlists.map((pl) => pl.id));
  const id = slugifyPlaylistId(trimmedName, existingIds);
  const playlist = { id, name: trimmedName, sites: uniqueSorted(domains) };

  const settings = await saveSettings({
    playlists: [...current.playlists, playlist]
  });
  return { settings, playlist };
}

export async function updatePlaylist(playlistId, updates) {
  const current = await getSettings();
  const playlists = current.playlists.map((pl) => {
    if (pl.id !== playlistId) {
      return pl;
    }
    return {
      ...pl,
      name:
        updates.name !== undefined ? String(updates.name).trim() || pl.name : pl.name,
      sites: updates.sites !== undefined ? uniqueSorted(updates.sites) : pl.sites
    };
  });

  return saveSettings({ playlists });
}

export async function deletePlaylist(playlistId) {
  const current = await getSettings();
  return saveSettings({
    playlists: current.playlists.filter((pl) => pl.id !== playlistId),
    permanentPlaylistIds: current.permanentPlaylistIds.filter((id) => id !== playlistId),
    timedPlaylists: current.timedPlaylists.filter((item) => item.playlistId !== playlistId)
  });
}

export async function addPlaylistsToPermanent(playlistIds) {
  const current = await getSettings();
  const { merged, addedCount } = mergeUniqueItems(
    current.permanentPlaylistIds,
    playlistIds
  );
  const settings = await saveSettings({ permanentPlaylistIds: merged });
  return { settings, addedCount };
}

export async function removePlaylistFromPermanent(playlistId) {
  const current = await getSettings();
  return saveSettings({
    permanentPlaylistIds: current.permanentPlaylistIds.filter((id) => id !== playlistId)
  });
}

export async function addPlaylistsToTimed(playlistIds, durationMinutes) {
  const valid = validateDurationMinutes(durationMinutes);
  if (!valid.ok) {
    throw new Error(valid.error);
  }

  const current = await getSettings();
  const expiresAt = Date.now() + valid.minutes * 60_000;
  const byId = new Map(current.timedPlaylists.map((item) => [item.playlistId, item]));

  for (const playlistId of playlistIds) {
    byId.set(playlistId, { playlistId, expiresAt });
  }

  const settings = await saveSettings({
    timedPlaylists: [...byId.values()]
  });
  return { settings, expiresAt, minutes: valid.minutes };
}

export async function removePlaylistFromTimed(playlistId) {
  const current = await getSettings();
  return saveSettings({
    timedPlaylists: current.timedPlaylists.filter((item) => item.playlistId !== playlistId)
  });
}

function buildRulesForPattern(pattern, startId) {
  const redirect = {
    extensionPath: `/blocked.html?site=${encodeURIComponent(pattern)}`
  };

  if (pattern.startsWith("*.")) {
    const base = pattern.slice(2);
    return [
      {
        id: startId,
        priority: 1,
        action: { type: "redirect", redirect },
        condition: {
          requestDomains: [base],
          resourceTypes: ["main_frame"]
        }
      }
    ];
  }

  const hosts =
    pattern.split(".").length === 2 ? [pattern, `www.${pattern}`] : [pattern];

  return hosts.map((host, offset) => ({
    id: startId + offset,
    priority: 1,
    action: { type: "redirect", redirect },
    condition: {
      requestDomains: [host],
      urlFilter: `://${host}^`,
      resourceTypes: ["main_frame"]
    }
  }));
}

function rulesMatch(existingRules, desiredRules) {
  if (existingRules.length !== desiredRules.length) {
    return false;
  }

  for (let i = 0; i < desiredRules.length; i += 1) {
    const a = existingRules[i];
    const b = desiredRules[i];
    if (
      a.id !== b.id ||
      a.action?.redirect?.extensionPath !== b.action?.redirect?.extensionPath ||
      a.condition?.urlFilter !== b.condition?.urlFilter ||
      (a.condition?.requestDomains || []).join(",") !==
        (b.condition?.requestDomains || []).join(",")
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Synchronize Chrome declarativeNetRequest dynamic rules with stored settings.
 * Queued to prevent concurrent rule ID collisions and skips no-op updates.
 */
export function syncBlockingRules(settingsOverride) {
  syncQueue = syncQueue
    .catch(() => {})
    .then(async () => {
      const settings = settingsOverride || (await getSettings());
      const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
      const effectivePatterns = settings.enabled
        ? getEffectiveBlockedDomains(settings)
        : [];

      const addRules = [];
      let nextId = 1;
      for (const pattern of effectivePatterns) {
        const rules = buildRulesForPattern(pattern, nextId);
        addRules.push(...rules);
        nextId += rules.length;
      }

      if (rulesMatch(existingRules, addRules)) {
        return;
      }

      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: existingRules.map((rule) => rule.id),
        addRules
      });
    });

  return syncQueue;
}

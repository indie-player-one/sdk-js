// Indie Player One • native ES module for browsers and Node 22+.
export const SDK_VERSION = "0.7.0";

export async function login({
  clientId,
  origin = "https://indieplayerone.com",
  stats = false,
  social = false,
  anonymousId,
  challenge,
  signal,
}) {
  const host = new URL(origin);
  if (
    !clientId ||
    (anonymousId != null && (!stats || !/^[a-f0-9]{64}$/.test(anonymousId))) ||
    typeof challenge !== "function" ||
    (host.protocol !== "https:" &&
      !["localhost", "127.0.0.1"].includes(host.hostname))
  ) {
    throw new Error("invalid_configuration");
  }
  const base = host.origin + "/oidc/";
  async function request(path, fields, bearer) {
    const timeout = AbortSignal.timeout(15000);
    const res = await fetch(base + path, {
      method: fields ? "POST" : "GET",
      credentials: "omit",
      redirect: "error",
      body: fields ? new URLSearchParams(fields) : undefined,
      headers: bearer ? { Authorization: "Bearer " + bearer } : {},
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const data = await res.json();
    if (!res.ok && !data.error) throw new Error("http_error");
    return data;
  }
  const device = await request("device/auth", {
    client_id: clientId,
    scope: (stats ? "openid stats:write offline_access" : "openid") + (social ? " friends:manage" : ""),
  });
  if (
    !device.verification_uri_complete?.startsWith(base) ||
    !device.user_code ||
    !device.device_code
  )
    throw new Error(device.error || "invalid_response");
  const until = Date.now() + device.expires_in * 1000;
  let delay = Math.max(1, device.interval || 5) * 1000;
  await challenge({
    url: device.verification_uri_complete,
    code: device.user_code,
  });
  while (Date.now() < until) {
    signal?.throwIfAborted();
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", stop);
        resolve();
      }, delay);
      function stop() {
        clearTimeout(timer);
        reject(signal.reason);
      }
      signal?.addEventListener("abort", stop, { once: true });
    });
    if (Date.now() >= until) break;
    const token = await request("token", {
      client_id: clientId,
      device_code: device.device_code,
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
    });
    if (token.error === "authorization_pending") continue;
    if (token.error === "slow_down") {
      delay += 5000;
      continue;
    }
    if (!token.access_token) throw new Error(token.error || "invalid_response");
    const me = await request("me", null, token.access_token);
    if (!me.sub) throw new Error(me.error || "invalid_response");
    if (anonymousId) {
      const timeout = AbortSignal.timeout(15000);
      const response = await fetch(host.origin + "/api/v1/stats/merge", {
        method: "POST",
        credentials: "omit",
        redirect: "error",
        headers: {
          Authorization: "Bearer " + token.access_token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ anonymousId }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      if (!response.ok || (await response.json()).ok !== true)
        throw new Error("guest_merge_failed");
    }
    return {
      playerId: me.sub,
      username: me.username ?? "",
      displayName: me.displayName ?? "",
      accessToken: token.access_token,
      refreshToken: token.refresh_token,
      expiresIn: token.expires_in,
    };
  }
  throw new Error("expired_token");
}

// Stamp a new stats snapshot once, before comparing or queuing it.
export function withGameVersion(snapshot, gameVersion) {
  const result = { ...snapshot, sdk_version: SDK_VERSION };
  if (typeof gameVersion === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:+-]{0,63}$/.test(gameVersion))
    result.game_version = gameVersion;
  else
    delete result.game_version;
  return result;
}

// Generate once per consenting guest installation and client ID.
export function createAnonymousId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export function trophyBoard(options) {
  return leaderboard({ ...options, metric: "trophies" });
}

// Requires the current player’s IPO access token for this client.
export async function leaderboard({
  metric, clientId, accessToken = "", includeGuests = false, origin = "https://indieplayerone.com", signal,
}) {
  const host = new URL(origin);
  if (typeof metric !== "string" || metric.length > 100 || !/^[\w-]+(\.[\w-]+)*$/.test(metric) ||
      typeof includeGuests !== "boolean" || !/^[a-f0-9]{8}$/.test(clientId) ||
      (host.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(host.hostname)))
    throw new Error("invalid_configuration");
  if (typeof accessToken !== "string" || !accessToken.trim()) throw new Error("login_required");
  const timeout = AbortSignal.timeout(15000);
  const response = await fetch(
    host.origin + "/api/v1/player/" + clientId + "/leaderboards/" + metric +
      (includeGuests ? "?includeGuests=true" : ""),
    {
      credentials: "omit", redirect: "error",
      headers: { Authorization: "Bearer " + accessToken },
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    },
  );
  if (!response.ok) throw new Error("leaderboard_http_" + response.status);
  const board = await response.json();
  const entry = row => Number.isSafeInteger(row?.rank) && row.rank > 0 &&
    Number.isFinite(row.score) && typeof row.name === "string";
  if (!Array.isArray(board?.rows) || board.rows.length > 100 ||
      !board.rows.every(row => entry(row) && row.rank <= 100) ||
      !(board.own === null || entry(board.own)))
    throw new Error("invalid_response");
  return board;
}

export async function socialAction(accessToken, fields, origin = "https://indieplayerone.com") {
  const host = new URL(origin);
  if (!accessToken || !fields?.action || host.protocol !== "https:") throw new Error("invalid_configuration");
  const response = await fetch(host.origin + "/api/v1/social", {
    method: "POST", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(15000),
    headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
    body: JSON.stringify(fields),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "http_error");
  return result;
}

// Snippet IDs are stable across languages and releases.
const snippets = {
  en: Object.freeze(["Ready!", "Later", "Let’s go!", "Want to play co-op?", "In 5 minutes!", "Well played!"]),
  de: Object.freeze(["Bin bereit!", "Später", "Los geht’s!", "Lust auf Koop?", "In 5 Minuten!", "Gut gespielt!"]),
  es: Object.freeze(["¡Listo!", "Más tarde", "¡Vamos!", "¿Jugamos en equipo?", "¡En 5 minutos!", "¡Bien jugado!"]),
};

export function chatSnippets(locale = "en") {
  return snippets[locale.slice(0, 2).toLowerCase()] ?? snippets.en;
}

// Email requests may send an invitation. Call only on explicit submission.
export function requestFriend(accessToken, contact, origin) {
  return socialAction(accessToken, { action: "request", username: contact.trim() }, origin);
}

export function friendMessages(accessToken, id, origin) {
  return socialAction(accessToken, { action: "messages", id }, origin);
}

export async function sendSnippet(accessToken, id, text, origin) {
  if (!Number.isInteger(text) || text < 0 || text >= snippets.en.length) throw new Error("invalid_snippet");
  return socialAction(accessToken, { action: "send", id, text }, origin);
}

export const AUTOMATIC = "automatic", EVENTS_ONLY = "events_only", MANUAL = "manual";

// One instance per signed-in player. A token provider supports credential rotation.
export function createNotifications({
  accessToken, origin, mode = AUTOMATIC, interval = 300,
  received = () => {}, onError = console.error,
  action = fields => socialAction(accessToken(), fields, origin),
} = {}) {
  const page = globalThis.document;
  if (![AUTOMATIC, EVENTS_ONLY, MANUAL].includes(mode) ||
      !Number.isFinite(interval) || interval < 0 || (mode === AUTOMATIC && !page))
    throw new Error("invalid_configuration");
  let stopped = false, timer, pending, panel;
  const seen = new Set();
  const cards = new Map();

  async function markRead(ids) {
    if (stopped || !ids.length) return;
    await action({ action: "read", ids });
    for (const id of ids) {
      seen.add(id);
      cards.get(id)?.remove();
      cards.delete(id);
    }
  }

  function show(item) {
    if (!panel) {
      panel = page.createElement("aside");
      panel.setAttribute("aria-live", "polite");
      panel.style.cssText = "position:fixed;inset:1rem 1rem auto auto;max-width:min(24rem,90vw);max-height:70vh;overflow:auto;z-index:2147483647";
      page.body.append(panel);
    }
    const card = page.createElement("div");
    card.style.cssText = "background:#192637;color:white;padding:1rem;margin-bottom:.5rem;overflow-wrap:anywhere";
    const button = page.createElement("button");
    button.textContent = "Mark as read";
    button.onclick = async () => {
      button.disabled = true;
      try { await markRead([item.id]); }
      catch (error) { button.disabled = false; onError(error); }
    };
    card.append(item.kind === "invite" ? item.nickname + " invited you to " + item.name : "Friend request from " + item.nickname,
      page.createElement("br"), button);
    panel.append(card);
    cards.set(item.id, card);
  }

  function fetchInbox() {
    if (stopped) return Promise.resolve([]);
    if (pending) return pending;
    pending = Promise.resolve().then(() => action({ action: "list" })).then(result => {
      if (stopped) return [];
      const items = result.notifications;
      if (!Array.isArray(items)) throw new Error("invalid_response");
      if (mode === MANUAL) return items;
      const unread = new Set(items.filter(n => n.unread).map(n => n.id));
      for (const id of seen) if (!unread.has(id)) {
        seen.delete(id);
        cards.get(id)?.remove();
        cards.delete(id);
      }
      for (const item of items) {
        if (stopped || !item.unread || seen.has(item.id)) continue;
        seen.add(item.id);
        if (mode === AUTOMATIC) show(item);
        received(item);
      }
      return items;
    }).finally(() => { pending = undefined; });
    return pending;
  }

  function refresh() {
    clearTimeout(timer);
    if (stopped || page?.hidden) return;
    fetchInbox().catch(onError).finally(() => {
      clearTimeout(timer);
      if (!stopped && interval && !page?.hidden) timer = setTimeout(refresh, interval * 1000);
    });
  }
  if (mode !== MANUAL) {
    page?.addEventListener("visibilitychange", refresh);
    refresh();
  }
  return {
    fetch: fetchInbox, markRead,
    stop() {
      stopped = true;
      clearTimeout(timer);
      page?.removeEventListener("visibilitychange", refresh);
      panel?.remove();
      cards.clear();
      seen.clear();
    },
  };
}

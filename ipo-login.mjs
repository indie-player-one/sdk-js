// Indie Player One • native ES module for browsers and Node 22+.
export async function login({
  clientId,
  origin = "https://indieplayerone.com",
  stats = false,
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
    scope: stats ? "openid stats:write offline_access" : "openid",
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

// Generate once per consenting guest installation and client ID.
export function createAnonymousId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

// Tournament only. Requires the current player’s IPO access token.
export async function trophyBoard({
  clientId, accessToken = "", includeGuests = false, origin = "https://indieplayerone.com", signal,
}) {
  const host = new URL(origin);
  if (typeof includeGuests !== "boolean" || !/^[a-f0-9]{8}$/.test(clientId) ||
      (host.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(host.hostname)))
    throw new Error("invalid_configuration");
  if (typeof accessToken !== "string" || !accessToken.trim()) throw new Error("login_required");
  const timeout = AbortSignal.timeout(15000);
  const response = await fetch(
    host.origin + "/api/v1/player/" + clientId + "/leaderboards/trophies" +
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
    Number.isSafeInteger(row.score) && row.score >= 0 && typeof row.name === "string";
  if (!Array.isArray(board?.rows) || board.rows.length > 100 ||
      !board.rows.every(row => entry(row) && row.rank <= 100) ||
      !(board.own === null || entry(board.own)))
    throw new Error("invalid_response");
  return board;
}

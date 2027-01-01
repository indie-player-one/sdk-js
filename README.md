# Indie Player One for JavaScript

Use the eight-character game ID as the Prod client ID. Use the separate
Dev client ID for testing. Keep both as strings to preserve leading zeroes.
If you previously configured UUID client IDs, copy the new values from the
dashboard and update your server's client ID checks as well.

Download [ipo-login.mjs](https://github.com/indie-player-one/sdk-js/blob/main/ipo-login.mjs) using GitHub’s Download raw file button. Copy the module
into your project. It has no dependencies and runs in modern browsers or
Node.js 22+. The example below uses browser DOM APIs. The game stays open
during device authorization. No redirect URL is required.

Add a sign-in button, status label, verification link and cancel button to
the existing account menu. Set target="_blank" and rel="noopener noreferrer"
on the link. Match the selectors below to your components. Copy both public
client IDs and the IPO origin from the prompt. Set production to true only
in the release configuration. Show the sign-in link in the game.

```js
import { login } from "./ipo-login.mjs";
const production = false;
const clientId = production ? "<Prod client ID>" : "<Dev client ID>";
const start = document.querySelector("#login");
const link = document.querySelector("#verify");
const status = document.querySelector("#status");
let controller;
link.hidden = true;
document.querySelector("#cancel").onclick = () => controller?.abort();
start.onclick = async () => {
  controller = new AbortController();
  start.disabled = true;
  status.textContent = "Signing in …";
  try {
    const session = await login({
      clientId, origin: "https://indieplayerone.com", signal: controller.signal,
      challenge({url}) {
        link.href = url;
        link.textContent = "Confirm in browser";
        link.hidden = false;
      }
    });
    // session contains playerId, accessToken and expiresIn (seconds).
    // Call the existing session service here. See server verification below.
    status.textContent = "Signed in to Indie Player One";
  } catch (error) {
    status.textContent = error.name === "AbortError" ? "Canceled" :
      "Sign-in failed. Please try again.";
  } finally {
    link.hidden = true;
    link.removeAttribute("href");
    start.disabled = false;
  }
};
```

Call controller?.abort() when closing the dialog. Preserve existing guest
progress and other sign-in providers. If the game uses a Content Security
Policy, add the IPO origin to connect-src. The SDK polls automatically and
handles slow_down.

## Choose the player name

Read `session.username` and `session.displayName` after login.
The game can show the unique username or the non-unique display name.
Both can change. Use a localized fallback for older accounts where the SDK
returns empty strings. The server identity response includes `username` and
`displayName` when configured. Always use the verified player ID for account
links, saves and permissions.

## Verify the player on your server

For a local sign-in indicator, use the SDK result. For account linking,
multiplayer or cloud saves, send the access token to your own backend over
HTTPS. From that backend, call GET /api/v1/identity on the trusted IPO origin
configured on the server. Set the Authorization header to Bearer <access_token>.

Accept only HTTP 200. Compare both clientId and environment ("dev" or "prod")
with the server configuration. Take playerId exclusively from this response.
Map each (clientId, playerId) pair to one internal account. Require proof of
both sessions and explicit consent before linking an existing account. Never
merge by email address, display name or device ID.

Keep tokens in memory. Never log them or write them to save files. Clear the
session on logout, expiry or HTTP 401. By default, the SDK requests only the openid scope.
It does not refresh tokens automatically or request access to cloud saves.

For [cloud saves](https://indieplayerone.com/features/cloud-saves), use a separate
authorization code flow with PKCE, a registered redirect URI and the published
game’s Prod client ID. Request `openid` and only the permissions you use
(`saves:read` for loading and `saves:write` for saving). The Dev client
does not grant these scopes. Keep a local copy until the server confirms the write.

## Test the integration

1. Start a draft game with the Dev client ID. Check the game name and
   approve with a player account. Sign in again
   and check that the player ID is stable. A new game's live player count
   should remain zero. Anyone with the Dev ID can test the draft.
2. Cancel, deny access, disconnect the network and retry. A late response
   must not create a session. Existing save files must remain unchanged.
3. Publish a dedicated test game to enable Prod. The same player should get
   a different ID in Prod. Verify that the production backend rejects Dev
   tokens and tokens issued to other games.
4. For invalid_client, check the origin, client ID, environment and publication
   status. For network errors, test from the target device. On a phone,
   localhost refers to the phone itself.

## Sync game statistics

Use **Game data → Connect game data** in the developer dashboard to copy
the integration prompt. Call `login({clientId, origin, challenge, stats: true})` and keep `accessToken`, `refreshToken` and `expiresIn` in the session service.

Use the device scopes `openid stats:write offline_access` for direct sync.
After approval, POST the complete JSON snapshot directly to `/api/v1/stats`
with `Content-Type: application/json` and `Authorization: Bearer <access_token>`.
IPO identifies the game, player and environment from the token. No separate
game server, server key or player ID is required. Dev and Prod have separate
samples. Client-reported values are unsuitable for anti-cheat decisions.

Before expiry, send one form-encoded request to the same issuer’s `POST /oidc/token`
with `grant_type=refresh_token`, `client_id` and `refresh_token`. Replace both
credentials together, use the new `expires_in` in seconds and discard late
responses after logout. Keep tokens in memory only. Never send a refresh
token to the stats endpoint. Sign in again if renewal fails or access is revoked.

Send a nonempty object under 128 KB with up to 256 finite numbers, booleans
or short categorical strings, up to eight levels deep. Use lowercase snake_case
keys and categories up to 64 characters (letters, digits, dot, colon, plus,
hyphen or underscore, starting with a letter or digit). Omit arrays, saves,
identifiers, secrets and personal text.

Send the first snapshot after authenticated progress loads, then consider
level completion, match results, checkpoints, manual saves or returning
to the menu. Check for changes every five minutes during longer sessions.
Skip unchanged data. Frequent autosaves, frames, ticks, damage, pickups and
individual kills should only update local state. Coalesce changes into the
latest pending snapshot. Allow one upload at a time per player and wait
at least 60 seconds between attempts. The API rejects uploads less than
30 seconds apart with HTTP 429. Honor Retry-After and back off on temporary
failures. Never block local saves or replay another player's pending data.

Use stable keys and scalar values such as `{"game_version":"1.2.0","sdk_version":"0.7.0","level":12,"coins":420}`.
Do not send personal text, credentials or full saves. Configure detected
fields in the dashboard. Enable history for trends and gains. Without it,
only the latest value is kept as new snapshots arrive.

### Game and SDK versions in statistics

Include the running game's release in `game_version` as a **string** on every
new snapshot. Use the same value at the root of a signed-in snapshot and
inside `stats` for a guest. Read it from the game's release configuration.
SDK, engine and save-format versions are separate. Dev and Prod use separate
client IDs, so keep the same version for the same release in both environments.

For new games use `MAJOR.MINOR.PATCH`, for example `1.2.0`. Increment the patch
for fixes, the minor for features and the major for incompatible changes.
Use a stable prerelease label such as `1.3.0-beta.2` when needed. Preserve
existing release labels consistently. Analytics compares exact strings, so
`1.2`, `1.2.0` and `v1.2.0` create separate filters. Avoid per-session IDs,
timestamps and platform suffixes. Keep `milestone_id` stable across releases.

Pass the version supplied by your build process to the
[JavaScript SDK](https://github.com/indie-player-one/sdk-js/blob/main/ipo-login.mjs).
Use the version bundled with the running game, even if a newer build is available.

```js
import { withGameVersion } from "./ipo-login.mjs";

export function captureStats(level, gameVersion) {
  return withGameVersion({ level }, gameVersion);
}
```

Always call the helper when creating a guest or signed-in snapshot, even
when the game version is unavailable. It returns a shallow copy and always
sets `sdk_version` from the bundled SDK's `SDK_VERSION` constant. Never
hardcode this field in game code. Both version fields count toward the
256-value limit. The helper replaces stale save data in
`game_version` and omits the field if the release is missing or invalid.
Use 1–64 ASCII letters, digits or `._:+-`, starting with a letter or digit.
Check the release configuration before shipping. Missing versions appear
as unknown. The helper does not upload data.

Stamp the snapshot **before** change detection. A version change alone
should trigger the next eligible sync. Freeze the payload when queuing it.
Retry a queued snapshot with both original versions, even after an update.
Test with two releases in Dev and verify both filters in Analytics.

### Anonymous statistics for guests

Ask for analytics consent before collecting guest activity. Generate a random
ID once with `createAnonymousId()` and store it locally per installation and
client ID. Never derive it from a device fingerprint or an account. Send
`POST /api/v1/stats/anonymous` as JSON without cookies or authorization.
Use your actual client ID and generated ID in place of the placeholders.

```json
{
  "clientId": "<Dev or Prod client ID>",
  "anonymousId": "<64 lowercase hexadecimal characters>",
  "stats": { "game_version": "1.2.0", "sdk_version": "0.7.0", "level": 3, "active_seconds": 120 }
}
```

Use the same snapshot limits and retry policy as signed-in statistics.
Send an initial snapshot after progress loads. Keep the guest ID private.
Explain that signing in moves guest history into the player's account and
makes it visible like other signed-in statistics. With consent, pause guest
uploads, finish any in-flight request and pass the saved ID to the SDK:

`login({ clientId, origin, stats: true, anonymousId, challenge })`

The SDK calls `POST /api/v1/stats/merge` with the player's access token
and JSON `{ "anonymousId": "<saved guest ID>" }` before reporting success.
The token determines the game, environment and destination account. A retry
cannot duplicate or transfer history. After success, delete the local guest
ID and queued guest uploads. Send the current signed-in snapshot. Never
reuse a consumed ID (guest uploads return HTTP 409). After logout, generate
a fresh ID for a new consenting guest. On a network failure retry only with
the same account. On consent withdrawal stop guest uploads and clear the ID.
Never switch to guest uploads because a token expired.

## Shared leaderboards

Enable ranking and **Share leaderboard via API** for a numeric field. After sign-in,
use the [SDK](https://github.com/indie-player-one/sdk-js/blob/main/ipo-login.mjs) with the exact field path,
including dots for nested values. For example, call `await leaderboard({ clientId, metric: "total_stars", accessToken })`.
Use the player's `openid` access token for the selected environment. Never ship a game key.
The dashboard controls sort order. Render `rows` in order, highlight `mine` and show
`own` when present, even outside the top 100. Clear results on logout and account changes.
Only linked scores count by default. The optional guest flag adds unmerged guest scores.

## Dust Punk Tournament trophy leaderboard

Import [trophyBoard](https://github.com/indie-player-one/sdk-js/blob/main/ipo-login.mjs).
Use Dev `2062c1b2` for testing and Prod `14517318` for releases.
In IPO, set `trophies` to visible, shared and ranked descending.

```js
import { trophyBoard } from "./ipo-login.mjs";

async function loadBoard(clientId, session, includeGuests = false) {
  const { rows, own } = await trophyBoard({ clientId, accessToken: session.accessToken, includeGuests });
  return { rows, own };
}
```

Pass the current IPO session for the selected profile.
Catch request failures separately from empty results. Discard responses after
logout or profile changes. Never ship a server key.

Render up to 100 `rows` in order with `rank`, `name` (pilot alias) and `score`.
Highlight rows where `mine` is true. Pin `own` below the list even when the
player is outside the top 100. Hide the footer when `own` is null (no qualifying snapshot). IPO uses the latest linked snapshot with current
consent. Equal scores share a rank, so never use the list index as rank.


Set `includeGuests` to `true` to send `?includeGuests=true` on the player
endpoint. This includes unmerged guests in both the top 100 and the rank
calculation. The default is `false` (linked accounts only).
Only request and display the board after sign-in. Clear it on logout.
`own.position` is the one-based list position, even when scores tie.

## Native friends and game invitations

Pass `social: true` to login and call `await socialAction(accessToken, { action: "list" })`. This requests `friends:manage` on a new sign-in. Ask for this permission only when providing account-wide social features. The response includes all confirmed friends by nickname, incoming requests, the invitation inbox and the global invitation preference (`enabled`, on by default). Keep these data in memory and clear them on sign-out. Confirmed friends may include `inGame` (connected to this game), `online` (an active play session in this environment) and `playing` (active in this game). Missing fields are private or unavailable. Keep those friends visible. Offer a recommendation when `inGame` is false and an invitation otherwise, using `invite` for either action when status is `available`.

Call `await requestFriend(accessToken, contact)` from [ipo-login.mjs](https://github.com/indie-player-one/sdk-js/blob/main/ipo-login.mjs) with a username, @handle or email address. The equivalent social action is `request` with the contact in `username`. Explain that IPO may email a signup invitation before the player submits. Only submit on explicit confirmation. Never log contacts. Use the same confirmation for all email requests. Email requests stay out of the sender’s outgoing list until accepted, when the friend appears in the main list. The recipient must verify a new address within 30 days and accept the request. Username requests can return `friend_unavailable` or `friend_request_exists`.

Use `accept` / `decline` with an incoming row's `id`. The invitation preference is read-only for games. Players manage it on the [IPO account page](https://player.indieplayerone.com/account?tab=friends) under Friends. Send `invite` with an available friend's `id` only on a deliberate tap. The token determines the game. Use `dismiss` with an inbox row's `id`. These actions return the updated list.

## Friend chat

Use [ipo-login.mjs](https://github.com/indie-player-one/sdk-js/blob/main/ipo-login.mjs) with `friends:manage`. When `list` returns `canChat: true`, use the friendship `id` from `people`. Offer six buttons in two rows of three for confirmed friends with status `available` or `sent`. Keep their order across languages. Only the integer index (0–5) is sent. The SDK includes English, German and Spanish labels with English fallback.

```js
import { chatSnippets, friendMessages, sendSnippet } from "./ipo-login.mjs";

const labels = chatSnippets(navigator.language);
const { messages } = await friendMessages(accessToken, friend.id);
for (const message of messages) {
  showBubble(message.mine, labels[message.text], new Date(message.at));
}

// Call only when the player taps a quick reply.
async function onReply(index) {
  const result = await sendSnippet(accessToken, friend.id, index);
  replaceHistory(result.messages);
}
```

Both `messages` and `send` return the full last seven days in chronological order for this game and environment. Render your own bubbles on the right, incoming ones on the left. Times are Unix milliseconds. Replace the history on success and scroll to the latest message. Allow two seconds between sends to the same friend. Each player can send up to 20 replies per minute across conversations. Handle `chat_cooldown` and `chat_rate_limit` without retrying automatically.

While active, refresh `list` every seven seconds in the lobby or three seconds in gameplay. A friend's optional `chatUnread` is the latest unread timestamp. Show a badge or refresh the open chat when it appears. Fetching `messages` marks incoming messages read, including when you fetch them for a gameplay preview. Keep previews in memory, skip your own messages and discard them on opening the conversation or signing out. Chat is separate from invitation notifications.

## Notifications

Use [ipo-login.mjs](https://github.com/indie-player-one/sdk-js/blob/main/ipo-login.mjs) after sign-in.

```js
import { createNotifications, EVENTS_ONLY } from "./ipo-login.mjs";

const feed = createNotifications({
  accessToken: () => currentAccessToken,
  mode: EVENTS_ONLY,
  interval: 300,
  received: item => showInGame(item, () => feed.markRead([item.id])),
  onError: error => showStatus(error.message)
});
// For automatic UI, omit mode and received.
// In manual mode use const items = await feed.fetch();
// On logout call feed.stop().
```

Use one feed per signed-in player. Request `friends:manage` at login as shown above. Stop the feed on logout or account change. Keep the token provider current when renewing credentials.

- `AUTOMATIC` shows built-in English notices with a mark-as-read button. JavaScript requires a browser document.
- `EVENTS_ONLY` polls and emits each unseen unread item once per feed. Render your own UI and acknowledge only what the player saw.
- `MANUAL` never polls, emits item events or renders UI. Call `fetch()` when needed. It returns read and unread items.

Polling starts on activation, repeats every 300 seconds by default and refreshes on foreground return. An interval of zero disables periodic refresh. For total control use manual mode. Each notification contains `id`, `kind` (`invite` or `friend`), `nickname` and `unread`. Invitations also include the game `name` and `target` (true for the current game). Keep cross-game notifications in-game only. Never generate OS push messages from the shared inbox.

The read action accepts 1–100 IDs at a time. It updates the shared inbox without accepting a friend request or dismissing an invitation. Players can still act on read items.

### Optional backend delivery

Owners and admins can open **Manage game → Webhook** and save a public HTTPS endpoint (port 443, IPv4, no query or redirect). Each save rotates the signing key. Store it on your server. Only a new production invitation to this game with an existing valid recipient connection can trigger a POST. Friend requests, sandbox accounts and invitations to other games never trigger it.

Verify `X-IPO-Signature` as lowercase hex HMAC-SHA256 of the raw request body using the displayed key as UTF-8. Use a constant-time comparison. Check the game ID and timestamp (Unix seconds), deduplicate by invitation ID and return 2xx after accepting the event. Delivery retries at two-minute intervals for up to five attempts while the invitation remains eligible. The recipient `sub` is the game-specific player ID. Your own backend controls device registration, permissions, push credentials and delivery.

```json
{"type":"game.invited","id":"invitation-uuid","game":"a1b2c3d4","sub":"connection-uuid","timestamp":1798761600}
```

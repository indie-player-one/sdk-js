# Indie Player One for JavaScript

Download [ipo-login.mjs](https://github.com/indie-player-one/sdk-js/blob/main/ipo-login.mjs) using GitHub’s Download raw file button. Copy the module
into your project. It has no dependencies and runs in modern browsers or
Node.js 22+. The example below uses browser DOM APIs. The game stays open
during device authorization. No redirect URL is required.

Add a sign-in button, status label, verification link and cancel button to
the existing account menu. Set target="_blank" and rel="noopener noreferrer"
on the link. Match the selectors below to your components. Copy both public
client IDs and the IPO origin from the prompt. Set production to true only
in the release configuration. Display the link and comparison code in game.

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
      challenge({url, code}) {
        link.href = url;
        link.textContent = "Confirm in browser";
        link.hidden = false;
        status.textContent = "Compare this code: " + code;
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
session on logout, expiry or HTTP 401. The SDK requests only the openid scope.
It does not refresh tokens automatically or request access to cloud saves.

## Test the integration

1. Start a draft game with the Dev client ID. Compare the code in the browser
   with the one in the game and approve with a player account. Sign in again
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

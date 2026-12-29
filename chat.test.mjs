import { test } from "node:test";
import assert from "node:assert/strict";
import { requestFriend, chatSnippets, friendMessages, sendSnippet } from "./ipo-login.mjs";

test("quick replies keep the same ID in every locale", async t => {
  assert.equal(chatSnippets("de-DE")[3], "Lust auf Koop?");
  assert.equal(chatSnippets("es")[3], "¿Jugamos en equipo?");
  assert.equal(chatSnippets("fr")[3], "Want to play co-op?");
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://example.test/api/v1/social");
    calls.push(JSON.parse(options.body));
    return Response.json({ messages: [] });
  });
  const origin = "https://example.test";
  await friendMessages("token", "friend", origin);
  await sendSnippet("token", "friend", 0, origin);
  for (const value of ["hello", 2.5, -1, 6])
    await assert.rejects(sendSnippet("token", "friend", value, origin), /invalid_snippet/);
  assert.deepEqual(calls, [
    { action: "messages", id: "friend" },
    { action: "send", id: "friend", text: 0 },
  ]);
});

test("friend requests accept usernames and email addresses", async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (_, options) => {
    calls.push(JSON.parse(options.body));
    return Response.json({ people: [] });
  });
  for (const contact of ["@Player", "player@example.test"]) {
    await requestFriend("token", " " + contact + " ");
    assert.deepEqual(calls.at(-1), { action: "request", username: contact });
  }
});

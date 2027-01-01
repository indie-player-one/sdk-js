import assert from "node:assert/strict";
import test from "node:test";
import { leaderboard, trophyBoard } from "./ipo-login.mjs";

test("player SDK supports nested paths and the existing trophy call", async t => {
  const session = { clientId: "abcd1234", accessToken: "test" };
  const urls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    urls.push(url);
    assert.equal(options.headers.Authorization, "Bearer test");
    return Response.json({rows: [{name:"Player", rank:1, score:-0.5}], own:null});
  });
  await assert.rejects(leaderboard({...session, metric:"../other"}), /invalid_configuration/);
  await assert.rejects(leaderboard({...session, metric:"score", accessToken:""}), /login_required/);
  const board = await leaderboard({...session, metric:"race.time"});
  assert.equal(board.rows[0].score, -0.5);
  await trophyBoard({...session, includeGuests:true});
  const base = "https://indieplayerone.com/api/v1/player/abcd1234/leaderboards/";
  assert.deepEqual(urls, [base + "race.time", base + "trophies?includeGuests=true"]);
});

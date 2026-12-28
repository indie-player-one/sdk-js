import { test } from "node:test";
import assert from "node:assert/strict";
import { createNotifications, EVENTS_ONLY, MANUAL } from "./ipo-login.mjs";

const item = { id:"invite", kind:"invite", nickname:"A", name:"B", unread:true, target:false };
test("manual mode is silent and reads only on request", async () => {
  const calls = [];
  const feed = createNotifications({ mode:MANUAL, received:assert.fail, action:async fields => {
    calls.push(fields);
    return { notifications:[item] };
  } });
  await Promise.resolve();
  assert.equal(calls.length, 0);
  assert.deepEqual(await feed.fetch(), [item]);
  await feed.markRead([item.id]);
  assert.deepEqual(calls, [{action:"list"}, {action:"read", ids:["invite"]}]);
  feed.stop();
});
test("events only coalesces polls, ignores read rows and drops late data", async () => {
  const events = [];
  let resolve;
  const feed = createNotifications({ mode:EVENTS_ONLY, interval:0, received:n => events.push(n),
    action:() => new Promise(done => {resolve=done;}) });
  const first = feed.fetch();
  assert.equal(first,feed.fetch());
  await Promise.resolve();
  resolve({notifications:[item,{...item,id:"old",unread:false}]});
  await first;
  const second=feed.fetch();
  await Promise.resolve();
  resolve({notifications:[item]});
  await second;
  const late=feed.fetch();
  await Promise.resolve();
  feed.stop();
  resolve({notifications:[{...item,id:"other"}]});
  assert.deepEqual(await late,[]);
  assert.deepEqual(events,[item]);
});
test("automatic renders text, acknowledges only on click and removes UI on logout", async () => {
  class Element {
    style = {};
    children = [];
    setAttribute() {}
    append(...nodes) { this.children.push(...nodes); }
    remove() { this.removed = true; }
  }
  globalThis.document = {body:new Element(), createElement:()=>new Element(),
    addEventListener(){}, removeEventListener(){}};
  try {
    const calls = [];
    const feed = createNotifications({interval:0,action:async fields=>{
      calls.push(fields);
      return {notifications:[item]};
    }});
    await feed.fetch();
    const [panel]=document.body.children;
    const [card]=panel.children;
    assert.equal(card.children[0],"A invited you to B");
    assert.equal(calls.length,1);
    await card.children[2].onclick();
    assert.equal(card.removed,true);
    feed.stop();
    assert.equal(panel.removed,true);
  } finally { delete globalThis.document; }
});

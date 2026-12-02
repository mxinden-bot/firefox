/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// With a single HTTP/1.1 connection, pending requests are dispatched in
// order of their RFC 9218 urgency when network.http.urgency_scheduling.enabled
// is set, and in FIFO order otherwise.

"use strict";

const { HttpServer } = ChromeUtils.importESModule(
  "resource://testing-common/httpd.sys.mjs"
);

let server;
let arrivals = [];
let heldResponse = null;
let onBlockerArrived = null;

function makeChannel(id, background) {
  let chan = NetUtil.newChannel({
    uri: `http://localhost:${server.identity.primaryPort}/`,
    loadUsingSystemPrincipal: true,
  }).QueryInterface(Ci.nsIHttpChannel);
  chan.setRequestHeader("X-ID", id, false);
  chan.setRequestHeader("Cache-control", "no-store", false);
  if (background) {
    chan
      .QueryInterface(Ci.nsIClassOfService)
      .addClassFlags(Ci.nsIClassOfService.Background);
  }
  return chan;
}

function openChannel(chan) {
  return new Promise(resolve => {
    chan.asyncOpen(new ChannelListener(resolve, null, CL_ALLOW_UNKNOWN_CL));
  });
}

add_setup(function () {
  Services.prefs.setIntPref(
    "network.http.max-persistent-connections-per-server",
    1
  );
  registerCleanupFunction(() => {
    Services.prefs.clearUserPref(
      "network.http.max-persistent-connections-per-server"
    );
    Services.prefs.clearUserPref("network.http.urgency_scheduling.enabled");
  });

  server = new HttpServer();
  server.registerPathHandler("/", (metadata, response) => {
    let id = metadata.getHeader("X-ID");
    if (id == "blocker") {
      response.processAsync();
      heldResponse = response;
      onBlockerArrived();
      return;
    }
    arrivals.push(id);
    response.setHeader("Content-Type", "text/plain", false);
    response.write("ok");
  });
  server.start(-1);
  registerCleanupFunction(() => new Promise(resolve => server.stop(resolve)));
});

async function runOrderTest() {
  arrivals = [];
  let blockerArrived = new Promise(resolve => (onBlockerArrived = resolve));
  let done = [openChannel(makeChannel("blocker", false))];
  await blockerArrived;

  // Queued behind the blocker on the only connection.
  done.push(openChannel(makeChannel("bg1", true)));
  done.push(openChannel(makeChannel("bg2", true)));
  done.push(openChannel(makeChannel("normal1", false)));
  done.push(openChannel(makeChannel("normal2", false)));
  // Let the transactions reach the connection manager's pending queue.
  await new Promise(resolve => do_timeout(200, resolve));

  heldResponse.write("ok");
  heldResponse.finish();
  await Promise.all(done);
  Services.obs.notifyObservers(null, "net:prune-all-connections");
  return arrivals;
}

// Chaos mode shuffles requests of the same rank, so only check order across
// urgency levels there.
const chaosMode = !!Services.env.get("MOZ_CHAOSMODE");

add_task(async function test_urgency_order() {
  Services.prefs.setBoolPref("network.http.urgency_scheduling.enabled", true);
  let order = await runOrderTest();
  Assert.deepEqual(order.slice(0, 2).sort(), ["normal1", "normal2"]);
  Assert.deepEqual(order.slice(2).sort(), ["bg1", "bg2"]);
});

add_task(async function test_fifo_order_when_disabled() {
  Services.prefs.setBoolPref("network.http.urgency_scheduling.enabled", false);
  let order = await runOrderTest();
  if (chaosMode) {
    Assert.deepEqual(order.sort(), ["bg1", "bg2", "normal1", "normal2"]);
    return;
  }
  Assert.deepEqual(order, ["bg1", "bg2", "normal1", "normal2"]);
});

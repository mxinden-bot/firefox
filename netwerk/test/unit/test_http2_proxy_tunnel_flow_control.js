/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const { NodeHTTP2ProxyServer, NodeHTTPSServer } = ChromeUtils.importESModule(
  "resource://testing-common/NodeServer.sys.mjs"
);

const WINDOW = 1024 * 1024;
const BODY_SIZE = 16 * WINDOW;

add_setup(async function () {
  let certdb = Cc["@mozilla.org/security/x509certdb;1"].getService(
    Ci.nsIX509CertDB
  );
  addCertFromFile(certdb, "http2-ca.pem", "CTu,u,u");
  addCertFromFile(certdb, "proxy-ca.pem", "CTu,u,u");

  Services.prefs.setBoolPref("network.proxy.allow_hijacking_localhost", true);
  Services.prefs.setIntPref("network.http.http2.pull-allowance", WINDOW);
  registerCleanupFunction(() => {
    Services.prefs.clearUserPref("network.proxy.allow_hijacking_localhost");
    Services.prefs.clearUserPref("network.http.http2.pull-allowance");
  });
});

// While the channel is suspended, the proxy uses up the tunnel's whole flow
// control window and the session buffers the data. Reading that data on resume
// has to reopen the window. No further DATA frame arrives to do so otherwise.
add_task(async function test_tunnel_resumes_after_window_exhausted() {
  let proxy = new NodeHTTP2ProxyServer();
  await proxy.start();
  let server = new NodeHTTPSServer();
  await server.start();
  registerCleanupFunction(async () => {
    await server.stop();
    await proxy.stop();
  });

  await server.registerPathHandler("/big", (req, resp) => {
    resp.writeHead(200, { "Content-Length": 16 * 1024 * 1024 });
    resp.end(Buffer.alloc(16 * 1024 * 1024, "a"));
  });

  let chan = NetUtil.newChannel({
    uri: `${server.origin()}/big`,
    loadUsingSystemPrincipal: true,
  }).QueryInterface(Ci.nsIHttpChannel);

  let received = 0;
  let suspended = false;
  let status = await new Promise(resolve => {
    chan.asyncOpen({
      QueryInterface: ChromeUtils.generateQI([
        "nsIStreamListener",
        "nsIRequestObserver",
      ]),
      onStartRequest() {},
      onDataAvailable(request, stream, offset, count) {
        received += count;
        NetUtil.readInputStream(stream, count);
        if (!suspended) {
          suspended = true;
          request.suspend();
          // Long enough for the proxy to fill the window.
          do_timeout(1000, () => request.resume());
        }
      },
      onStopRequest(request, aStatus) {
        resolve(aStatus);
      },
    });
  });

  Assert.equal(status, Cr.NS_OK);
  Assert.equal(received, BODY_SIZE);
});

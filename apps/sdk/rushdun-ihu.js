// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Hashim Abdul
//
// A small helper for apps on Rushdun's centre screen. The app runs in a locked frame and talks to the car only
// by messages; this wraps them: ihu.call(method, params) returns a promise, ihu.on(topic, fn) receives news.
// Load it with <script src="../sdk/rushdun-ihu.js"></script> (or copy it beside your page).
(function () {
  'use strict';
  var pending = {}, next = 1, handlers = {};
  window.addEventListener('message', function (e) {
    if (e.source !== window.parent) return;
    var m = e.data;
    if (!m || m.ihu !== 1 || m.method) return;   // a request (our own, when the page is opened alone) is not an answer
    if (m.event) { (handlers[m.event] || []).forEach(function (f) { f(m.data); }); return; }
    var p = pending[m.id]; if (!p) return;
    delete pending[m.id];
    if (m.ok) p.ok(m.result); else p.no(new Error(m.error));
  });
  function call(method, params) {
    return new Promise(function (ok, no) {
      if (window.parent === window) { no(new Error('open this app on the centre screen in Rushdun\'s Drive')); return; }
      var id = next++;
      pending[id] = { ok: ok, no: no };
      window.parent.postMessage({ ihu: 1, id: id, method: method, params: params || {} }, '*');
      setTimeout(function () { if (pending[id]) { delete pending[id]; no(new Error('no answer from the car')); } }, 5000);
    });
  }
  function on(topic, fn) {
    (handlers[topic] = handlers[topic] || []).push(fn);
    return call('ihu.subscribe', { topics: Object.keys(handlers) });
  }
  window.ihu = { call: call, on: on, hello: function () { return call('ihu.hello'); } };
})();

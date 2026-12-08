// The sender's own sign-in window (docs/SINGLE_SCREEN_DESIGN.md). After the password is accepted here,
// this passes a one-time token to the window that opened it. The target origin is the sender's own
// origin, so the browser delivers it only to a sender page (the frame inside Knitting), never to the
// CRM page around it. The token is useless without that frame's pairing cookie and expires in 2 minutes.
'use strict';

(function () {
  var holder = document.getElementById('handoff');
  var text = document.getElementById('handoff-text');

  if (!holder) return;

  var token = holder.getAttribute('data-handoff') || '';

  if (!window.opener || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    if (text) text.textContent = 'Signed in. Go back to Knitting and press Sign in there again.';
    return;
  }

  window.opener.postMessage({ type: 'knitting-sender-handoff', token: token }, window.location.origin);

  if (text) text.textContent = 'Signed in. You can go back to Knitting; this window closes itself.';
  window.setTimeout(function () {
    window.close();
  }, 600);
})();

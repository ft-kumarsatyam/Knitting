// Knitting Sender inside the CRM page (docs/SINGLE_SCREEN_DESIGN.md). Served only to framed pages.
// 1. Uncovered-button check: a change button turns on only after the browser reports it fully
//    visible, not covered, not faded and not transformed, for MIN_VISIBLE_MS (IntersectionObserver v2).
//    The CRM page around this frame cannot run code here, so it cannot turn a button on.
//    A button can name more elements in data-guard-needs (ids), such as the recipient and subject it
//    approves: all of them must be fully visible with it. A CRM page that crops the frame down to the
//    button alone keeps it off (review finding M1). A named element missing from the page keeps it off.
// 2. Sign-in hand-over: the password is typed in the sender's own window; that window passes a
//    one-time token back to this frame, accepted only from a window of the sender's own origin.
'use strict';

(function () {
  var MIN_VISIBLE_MS = 800;
  var SLOW_MS = 2500;
  var supported =
    typeof window.IntersectionObserver === 'function' &&
    typeof window.IntersectionObserverEntry === 'function' &&
    'isVisible' in window.IntersectionObserverEntry.prototype;

  var TEXT = {
    checking: 'Checking that nothing covers this button…',
    ready: 'Ready.',
    covered: 'Knitting cannot confirm that nothing covers this button and the details beside it, so it stays off here.',
    unsupported: 'This browser cannot confirm that nothing covers this button, so it stays off inside Knitting.',
    working: 'Working…',
  };

  var setNote = function (note, key) {
    if (!note) return;
    var text = note.querySelector('[data-guard-text]');
    if (text) text.textContent = TEXT[key];
    note.setAttribute('data-state', key);
  };

  var guard = function (button) {
    var form = button.form;
    var mark = form ? form.querySelector('input[name="frame_guard"]') : null;
    var note = form ? form.querySelector('[data-guard-note]') : null;

    var ids = (button.getAttribute('data-guard-needs') || '').split(' ').filter(Boolean);
    var needed = ids.map(function (id) {
      return document.getElementById(id);
    });
    var missing = needed.some(function (element) {
      return !element;
    });

    if (!supported || !form || !mark || missing) {
      setNote(note, missing ? 'covered' : 'unsupported');
      return;
    }

    var watched = [button].concat(needed);
    // Per element: has the browser last reported it fully visible? Unreported counts as not visible.
    var visible = watched.map(function () {
      return false;
    });
    var visibleSince = 0;
    var timer = 0;
    var ready = function () {
      return visibleSince > 0 && performance.now() - visibleSince >= MIN_VISIBLE_MS;
    };
    var lock = function () {
      button.disabled = true;
      visibleSince = 0;
      window.clearTimeout(timer);
    };

    setNote(note, 'checking');
    window.setTimeout(function () {
      if (button.disabled) setNote(note, 'covered');
    }, SLOW_MS);

    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          var at = watched.indexOf(entry.target);

          if (at >= 0) visible[at] = Boolean(entry.isVisible) && entry.intersectionRatio >= 0.99;
        });

        var all = visible.every(Boolean);

        if (all) {
          if (!visibleSince) {
            visibleSince = performance.now();
            timer = window.setTimeout(function () {
              if (ready()) {
                button.disabled = false;
                setNote(note, 'ready');
              }
            }, MIN_VISIBLE_MS + 20);
          }
        } else {
          lock();
          setNote(note, 'checking');
        }
      },
      { threshold: [1], trackVisibility: true, delay: 100 },
    );

    watched.forEach(function (element) {
      observer.observe(element);
    });

    form.addEventListener('submit', function (event) {
      if (event.submitter && event.submitter !== button) return;
      if (!ready()) {
        event.preventDefault();
        lock();
        setNote(note, 'checking');
        return;
      }
      mark.value = 'visible';
      setNote(note, 'working');
      window.setTimeout(function () {
        button.disabled = true;
      }, 0);
    });

    // Coming back with the Back button must not reuse an old mark.
    window.addEventListener('pageshow', function () {
      mark.value = '';
    });
  };

  Array.prototype.forEach.call(document.querySelectorAll('button[data-guard]'), guard);

  // ------------------------------------------------------------------ sign-in hand-over
  var opener = document.querySelector('a[data-sign-in-window]');
  var handoffForm = document.getElementById('handoff-form');
  var status = document.getElementById('handoff-status');

  if (opener && handoffForm) {
    var signInWindow = null;

    opener.addEventListener('click', function (event) {
      var opened = window.open(opener.href, 'knitting-sender-sign-in', 'popup,width=480,height=640');

      if (opened) {
        event.preventDefault();
        signInWindow = opened;
      }
      if (status) status.textContent = 'Waiting for the sign-in in the sender window…';
    });

    window.addEventListener('message', function (event) {
      if (event.origin !== window.location.origin) return;
      if (signInWindow && event.source !== signInWindow) return;

      var data = event.data;

      if (!data || data.type !== 'knitting-sender-handoff' || typeof data.token !== 'string') return;
      if (!/^[A-Za-z0-9_-]{43}$/.test(data.token)) return;

      handoffForm.querySelector('input[name="handoff"]').value = data.token;
      if (status) status.textContent = 'Signed in. Opening the sender…';
      handoffForm.submit();
    });
  }
})();

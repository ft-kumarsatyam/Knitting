# One screen: the sender inside the CRM

Owner request, 8 Dec 2026: "make a single page itself for this, not the 2 pages". Branch `feat/single-screen`, app 0.9.0. Contract: `CONTRACT.md` section 8.

## What the owner gets
- A new **Approvals** item in the CRM sidebar, right after Overview. It opens a CRM page that shows the sender's own pages in a frame: the queue, the review page, Approve, Send, Sending controls and the Suppression list. The owner stays at `http://localhost:2020`.
- Above the frame, one line: approving and sending happen in the sender, which has its own sign-in, plus "Open the sender in its own tab ↗".
- The sender's normal address, `http://127.0.0.1:3100`, still works exactly as before. It is the fallback.

## What did not change (the safety boundary)
- The sender is still a separate service on its own origin (`127.0.0.1:3100`). Nothing is proxied through the CRM.
- Approval, sending, the kill switch, quota and suppression stay in the sender only.
- Sign-in is still the owner's sender password. CRM API keys, AI code and CRM code still have no way to approve or send.
- Every change still needs the session's CSRF token and a post from the sender's own origin. The CRM's origin is **not** added to the allowed origins: a post from the CRM page is refused even with a valid session and token (tested).

## How it works
1. **Frame permission.** The sender lets a page frame it only when the browser marks the request as a frame load (`Sec-Fetch-Dest: iframe`, set by the browser, not by page scripts) and the setting `SENDER_FRAME_ANCESTOR` names one exact origin (`http://localhost:2020` here). Then the response says `frame-ancestors http://localhost:2020`. In every other case: `frame-ancestors 'none'` and `X-Frame-Options: DENY`, as before. No wildcard, list, path or keyword is accepted; plain `http` only for `localhost`, `127.0.0.1` or `[::1]`. Not set means never framed. A browser that sends no `Sec-Fetch-Dest` is treated as top level, so the frame is refused (fails closed).
2. **The CRM side.** Twenty 2.70 supports this through its IFRAME page-layout widget (checked in the running CRM's own JavaScript: `sandbox="allow-scripts allow-forms allow-popups allow-same-origin"`, `allow="encrypted-media"`; the CRM sets no `frame-src` limit). Front components cannot draw a frame on 2.70. The widget's address is fixed when the app is built: `SENDER_EMBED_URL` in `knitting-app/src/components/sender-url.ts`. The header line warns if the `SENDER_URL` setting points elsewhere.
3. **Sign-in without typing the password in the CRM page.** Inside the frame there is no password field. "Sign in in the sender window" opens a small window at the sender's own address, where the address bar shows `127.0.0.1:3100`. After the password is accepted there (or at once, if that window is already signed in), the window passes a one-time token to the frame with `postMessage` addressed to the sender's own origin, so the browser delivers it only to a sender page, never to the CRM page. The frame trades the token, together with its own pairing secret (an HttpOnly cookie the window never sees; the window only sees its hash), for a session of its own. The token works once and expires after 2 minutes.
4. **Cookies.** The frame's session cookie is `knitting_sender_frame`: HttpOnly, `Secure`, `SameSite=None`, `Partitioned`, host-only. Why not the normal cookie: `localhost` and `127.0.0.1` are different sites, and browsers do not store or send `SameSite=Strict` or `Lax` cookies in a cross-site frame. Why `127.0.0.1` and not `localhost:3100`: cookies are not separated by port, so a cookie set by `localhost:3100` would also go to the CRM server on `localhost:2020`, and a compromised CRM server could replay it. `Partitioned` keeps the cookie only under the CRM's top-level site, and it is the only kind that survives third-party cookie blocking. Because it is `SameSite=None`, the CRM page could send it with requests it starts itself, so a frame session counts only for requests the sender's own pages make (`Sec-Fetch-Site: same-origin`); a load the CRM page starts gets the entry page, which drops any "next" address and hops to the queue.
5. **Clickjacking guard.** Inside the frame, every button that changes something (Approve, Reject, Send now, Cancel, Turn sending on, daily limit, Gmail disconnect, suppression add and remove, the unknown-result answers, record reply or bounce) starts disabled. A small same-origin script turns it on only after the browser has reported the button fully visible, not covered, not faded and not distorted for 0.8 seconds (IntersectionObserver v2), and turns it off again the moment that stops. The CRM page cannot run code inside the frame, so it cannot turn a button on. The post carries a mark from the script; the server refuses a framed change without it. "Stop all sending" and "Sign out" are never guarded, so stopping is instant. Connecting Gmail is refused inside the frame (Google refuses to be framed) and links to the sender's own tab. Where the check is not available, the button stays off with the words "This browser cannot confirm that nothing covers this button" and a link "Do this in the sender's own tab ↗". No button is dead.

## Browsers
| | Chrome 158 (tested headless, own profile) | Safari | Firefox |
|---|---|---|---|
| Frame shown, sign-in window, partitioned cookie | works, also with third-party cookies blocked | not checked | not checked |
| Uncovered-button check | works | not available: changes go through the sender's own tab | not available: same |
| Direct address `127.0.0.1:3100` | works | works as before | works as before |

Safari was not checked: automating it needs a Safari setting ("Allow Remote Automation") turned on, and that setting on the owner's Mac was left alone. Firefox is not installed here. If Safari does not keep the partitioned cookie, the frame says "This browser did not keep the sign-in inside Knitting" and offers the sender's own tab.

## On the server (two subdomains)
CRM at `https://crm.example.com`, sender at `https://sender.example.com`.
- Sender: `SENDER_FRAME_ANCESTOR=https://crm.example.com`, `SENDER_COOKIE_SECURE=true`, `SENDER_ALLOWED_HOSTS=sender.example.com`.
- App: set `SENDER_EMBED_URL` to `https://sender.example.com/embed`, and `SENDER_URL` to `https://sender.example.com`, then reinstall.
- Cookies stay host-only (no `Domain`), so the CRM host never receives a sender cookie. The two hosts are the same site, so the normal Strict cookie is sent inside the frame too; the guard still applies, because it depends on the frame, not on the cookie. Other subdomains of the same site (for example a blog) could send the frame cookie with their own requests; their posts are still refused by the Origin check and they cannot read sender pages (`Cross-Origin-Resource-Policy: same-origin`, no CORS). Keep no untrusted site under the same domain.
- The proxy (`deploy/Caddyfile`) must pass the sender's headers through unchanged. Not rehearsed.

## Remaining risk (stated plainly)
A compromised CRM page still cannot approve, send, turn sending on or change the suppression list by itself. It can try to trick the owner:
1. **Look-alike screens.** It can draw a fake sender screen next to or over the frame, for example a fake "sent" status, or hide the frame. That can mislead the owner but cannot cause a send: clicks on its own drawing never reach the sender, and clicks passed through to a covered sender button are blocked by the guard.
2. **Password phishing.** It can draw a fake "sign in to the sender" box inside the CRM page. The real sender never asks for the password inside Knitting, only in its own window with the sender's address in the address bar. The owner must know this rule; that is the remaining defence.
3. **Timing.** The guard needs the real button visible for 0.8 seconds and the browser reports changes about every 0.1 seconds. A cover that appears in the last tenth of a second before a click could slip through. The owner would have been looking at the real button just before. Send still takes two clicks on two pages.
4. **Moving the frame.** The browser treats a plain 2D move of the frame as visible (it does not distort what the owner sees), so the guard allows it (tested). Shrinking, rotating, fading and covering are blocked (tested).
5. **Safari and Firefox** have no visibility check, so there every change happens in the sender's own tab: less of a single screen, not less safe.
6. **A compromised browser or sender** is outside this design, as before.

## Checks still to do in the real CRM (after installing app 0.9.0 on a copy, then on the owner's CRM)
1. Start the sender with `SENDER_FRAME_ANCESTOR=http://localhost:2020`. Approvals appears after Overview; the page shows the header line and the frame fills the rest of the page (`heightBehavior: TAB_VIEWPORT` honoured on 2.70).
2. The frame shows "Sign in in the sender window"; the window opens at `127.0.0.1:3100/embed/sign-in`, closes itself after sign-in, and the frame shows the queue.
3. Open a draft: "Checking that nothing covers this button…", then Approve turns on within about a second. If it never turns on, something in the CRM page (an animation, transform or overlay on the widget) defeats the check: note the CRM version and which element, and use the sender tab meanwhile.
4. Approve, Send (confirmation page, then Send now) in test mode; Sending controls on and off; add and remove a suppression entry; the History on the review page records each.
5. Open a CRM side panel or menu over the frame: the buttons under it turn off and come back when it closes.
6. Sign out in the frame, reload the CRM page: the frame asks to sign in again; the sender tab stays signed in.
7. Without `SENDER_FRAME_ANCESTOR`, the frame shows the browser's refusal and the header line's "Open the sender in its own tab ↗" works.
8. In Safari: whether the frame keeps its sign-in, and that change buttons say the browser cannot confirm and link to the sender tab.
9. Keyboard only: Tab moves from the CRM into the frame and through the sender bar, the page and its buttons, with the focus ring visible; narrow window: the frame has no sideways scroll.
10. The draft record page: "Review in the sender ↗" still opens the sender tab, and the new line points to Approvals in the sidebar.

## Not done
- The draft page cannot open a specific draft inside the Approvals frame: the frame's address is fixed and a front component cannot pass it a draft id (navigating to a page layout needs its server id, which could not be checked without the CRM). The owner opens the draft from the queue in the frame.
- `local/knitting.sh` and the deployment files do not set `SENDER_FRAME_ANCESTOR`; that is devops' part (owner task added).

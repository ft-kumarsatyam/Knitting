# Domain and Workspace readiness: satyam-dev.in

> Knitting is the product name. It is built on the open-source project at `twentyhq/twenty` (a fork of Twenty).

Observed 2026-12-07 22:42 IST with public DNS, whois and one HTTP request. Nothing was changed.

| Item | Observed |
|---|---|
| Registrar | GoDaddy, active, expires 2027-10-02 |
| DNS host | GoDaddy (`ns15/ns16.domaincontrol.com`) |
| Apex | A `216.198.79.1`, Vercel, 308 redirect to `www` |
| `www` | CNAME to `a5765071072e3741.vercel-dns-017.com` |
| MX | none: the domain cannot receive mail |
| SPF | none |
| DKIM `google._domainkey` | none |
| DMARC | `v=DMARC1; p=quarantine; adkim=r; aspf=r; rua=mailto:dmarc_rua@onsecureserver.net;` |
| `app`, `api`, `mail` | no records |

## Points to act on
- DMARC is already `p=quarantine`, with reports going to a GoDaddy address. With no SPF or DKIM, mail sent now would likely be quarantined. The plan wants monitoring first: propose `p=none` with a report address you choose.
- Do not touch the apex or `www` records; the website depends on them.
- `app.satyam-dev.in` needs a host that runs server, worker, Postgres and Redis (Knitting documents at least 2 GB RAM). Vercel cannot run this.
- `api.` is not needed for Knitting. Whether the sender service gets a path or its own hostname is decided with hosting.

## Not verified
Workspace plan and price, whether any Workspace account already exists, current Google DNS values, hosting choice.

## Approvals needed later, one at a time
1. Mailbox name (proposed `satyam@satyam-dev.in`).
2. Workspace purchase, after seeing renewal price, tax and commitment.
3. DNS diff: verification TXT, MX, SPF, DKIM, DMARC change.
4. Hosting choice and the `app` record.
5. Google OAuth client with `gmail.send`.

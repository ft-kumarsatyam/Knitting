# Thin layer over the upstream all-in-one image: Knitting name, logo and theme, no demo workspace.
FROM twentycrm/twenty-app-dev:v2.70.0
COPY brand /tmp/brand
COPY rebrand.mjs /tmp/rebrand.mjs
RUN node /tmp/rebrand.mjs && rm -rf /tmp/brand /tmp/rebrand.mjs
# Analytics database is not needed for one person and costs memory.
# No mailbox may be connected in the CRM: only the Knitting sender may send mail.
ENV IS_IMAP_SMTP_CALDAV_ENABLED=false CLICKHOUSE_URL="" SIGN_IN_PREFILLED=false MARKETPLACE_CATALOG_SYNC_CRON_ENABLED=false NODE_OPTIONS=--max-old-space-size=1024

# Production CRM image (NODE_ENV=production) with the Knitting name, logo and theme.
# Build context is local/: docker build -f deploy/crm.Dockerfile local
# This is a modified AGPL build; see "Licence duties" in docs/DEPLOY_RUNBOOK.md.
FROM twentycrm/twenty:v2.70.0@sha256:3f86c5152487c15c03a38f39532099f28a40f87c91a284737e1c2232c79361c9
USER root
COPY brand /tmp/brand
COPY rebrand.mjs /tmp/rebrand.mjs
RUN node /tmp/rebrand.mjs && rm -rf /tmp/brand /tmp/rebrand.mjs
USER 1000

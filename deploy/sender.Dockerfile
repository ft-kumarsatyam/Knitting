# Sender image. Build context is knitting-sender/ from a committed snapshot (knitting-prod.sh build).
# Only the files named below go into the image: no .env.local, no local data.
FROM node:24-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY scripts ./scripts
COPY migrations ./migrations
RUN mkdir -p /app/data /local && chown node:node /app /app/data /local
USER node
ENV NODE_ENV=production
CMD ["node", "src/main.ts"]

FROM node:24-alpine

# chromium + Xvfb + x11vnc: voor de eenmalige Smoobu-login in een 'remote' browser (noVNC) en het ophalen van check-in-gegevens.
RUN apk add --no-cache chromium xvfb x11vnc ttf-freefont font-noto-emoji tzdata tini

ENV NODE_ENV=production \
    PORT=8099 \
    PUBLIC_PORT=8100 \
    DATA_DIR=/data \
    CHROMIUM_PATH=/usr/bin/chromium \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    INGRESS_ONLY=1 \
    TZ=Europe/Lisbon \
    NODE_OPTIONS=--max-old-space-size=192

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY src ./src
COPY views ./views
COPY public ./public

EXPOSE 8099 8100
HEALTHCHECK --interval=60s --timeout=5s --start-period=10s \
  CMD wget -qO- http://127.0.0.1:8099/health || exit 1

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "src/server.js"]

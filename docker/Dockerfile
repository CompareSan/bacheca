# Le immagini nostre: `web` (sito e ingresso), `server` (scambi con le altre Scuole) e `pacchetto`, che porta
# sul server della Scuola tutto il resto. Le prime due non contengono niente di una Scuola in particolare.
# Ciò che si prepara qui è uguale per ogni processore: gira su quello di chi costruisce.
FROM --platform=$BUILDPLATFORM node:22.24.0-alpine AS dipendenze
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM dipendenze AS sito
COPY index.html vite.config.ts tsconfig.json ./
COPY public public
COPY docs/legal docs/legal
COPY src src
RUN npx vite build

FROM --platform=$BUILDPLATFORM node:22.24.0-alpine AS dipendenze-server
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM caddy:2.11.9-alpine AS web
COPY docker/web/*.caddy /etc/caddy/
COPY --from=sito /app/dist /sito

FROM node:22.24.0-alpine AS server
WORKDIR /app
COPY --from=dipendenze-server /app ./
COPY supabase/functions/_shared supabase/functions/_shared
COPY scripts/federazione scripts/federazione
COPY server server
USER node
# Il server riceve SIGTERM direttamente: chi si ferma finisce le richieste in corso.
CMD ["node", "--experimental-strip-types", "--disable-warning=ExperimentalWarning", "server/index.ts"]

# Il numero della versione finisce in compose.yml: così anche un `docker compose` a mano usa quella giusta.
FROM --platform=$BUILDPLATFORM busybox:1.37.0 AS contenuto
ARG VERSIONE
ARG PACCHETTO=ghcr.io/comparesan/bacheca
WORKDIR /pacchetto
COPY bacheca compose.yml .env.example LICENSE ./
COPY docker/db docker/db
COPY docker/backup docker/backup
COPY docker/certificati docker/certificati
COPY supabase/migrations supabase/migrations
COPY docs/runbook.md docs/runbook.md
RUN test -n "$VERSIONE" \
  && sed -i "s|ghcr.io/comparesan/bacheca:locale-|$PACCHETTO:$VERSIONE-|; s|bacheca.versione: locale|bacheca.versione: \"$VERSIONE\"|" compose.yml \
  && ! grep -n locale- compose.yml \
  && printf 'PACCHETTO=%s\nVERSIONE=%s\n' "$PACCHETTO" "$VERSIONE" > .versione

FROM busybox:1.37.0 AS pacchetto
ARG VERSIONE
LABEL org.opencontainers.image.version=$VERSIONE
COPY --from=contenuto /pacchetto /pacchetto
COPY docker/pacchetto.sh /pacchetto.sh
ENTRYPOINT ["sh", "/pacchetto.sh"]

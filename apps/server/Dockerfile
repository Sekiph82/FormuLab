# syntax=docker/dockerfile:1
# FormuLab Server image (ECO-02.009). Build from the repository root after `pnpm --filter @formulab/server build`:
#   docker build -f apps/server/Dockerfile -t formulab-server:0.1.0 .
# Base images are pinned by digest. The PostgreSQL image supplies pg_dump/pg_restore 17 for the
# backup and restore commands; Node is copied in from the official Node image.
FROM node:24.23.0-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f AS node

FROM postgres:17.12-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-venv ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --create-home --home-dir /home/formulab formulab
COPY --from=node /usr/local/bin/node /usr/local/bin/node

# Python engines: only the pinned, hash-locked dependency set; nothing is installed at runtime.
COPY apps/server/python/requirements.lock /opt/formulab/python/requirements.lock
RUN python3 -m venv /opt/formulab/venv \
 && /opt/formulab/venv/bin/pip install --no-cache-dir --require-hashes --no-deps -r /opt/formulab/python/requirements.lock

COPY apps/server/dist/ /opt/formulab/server/
COPY runtime/formulation/ /opt/formulab/repo/runtime/formulation/
COPY runtime/pipeline/ /opt/formulab/repo/runtime/pipeline/

ENV FORMULAB_REPO_ROOT=/opt/formulab/repo \
    FORMULAB_PYTHON=/opt/formulab/venv/bin/python \
    FORMULAB_PYTHON_LOCK=/opt/formulab/python/requirements.lock \
    FORMULAB_PG_BIN=/usr/lib/postgresql/17/bin \
    FORMULAB_SERVER_HOST=0.0.0.0 \
    FORMULAB_SERVER_PORT=8787 \
    NODE_ENV=production
USER formulab
WORKDIR /home/formulab
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD ["node", "-e", "fetch('http://127.0.0.1:8787/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
ENTRYPOINT ["node", "/opt/formulab/server/server.mjs"]

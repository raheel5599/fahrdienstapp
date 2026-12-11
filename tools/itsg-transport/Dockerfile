FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates python3 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY tools/itsg-transport/*.mjs tools/itsg-transport/mail.py tools/itsg-transport/
COPY supabase/functions/_shared/ supabase/functions/_shared/
# Clone permissions can be restricted by the operator's umask.
RUN chmod -R a+rX /app
USER node
RUN node --check tools/itsg-transport/server.mjs && node -e "import('./tools/itsg-transport/pair.mjs')"
ENV ITSG_LISTEN=0.0.0.0
CMD ["node", "tools/itsg-transport/server.mjs"]

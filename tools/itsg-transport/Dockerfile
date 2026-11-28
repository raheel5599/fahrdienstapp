FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY tools/itsg-transport/*.mjs tools/itsg-transport/
COPY supabase/functions/_shared/ supabase/functions/_shared/
USER node
ENV ITSG_LISTEN=0.0.0.0
CMD ["node", "tools/itsg-transport/server.mjs"]

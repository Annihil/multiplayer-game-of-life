FROM oven/bun:1.4.5 AS build
WORKDIR /app
COPY package.json bun.lock tsconfig.json ./
RUN bun install --frozen-lockfile
COPY client ./client
COPY server ./server
COPY shared ./shared
COPY config.json ./
RUN bun run build

FROM oven/bun:1.4.5
WORKDIR /app
COPY --from=build /app/dist/ ./
COPY docs/geist-license.txt ./
ENV NODE_ENV=production HOST=0.0.0.0
USER bun
EXPOSE 3717
CMD ["bun", "index.js"]

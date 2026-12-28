FROM node:22-slim

WORKDIR /app

# Copy workspace manifests first for layer caching
COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY client/package.json ./client/

RUN npm ci

# Copy full source and build all three packages
COPY shared ./shared
COPY server ./server
COPY client ./client

RUN npm run build

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=2567
EXPOSE 2567

CMD ["node", "server/dist/index.js"]

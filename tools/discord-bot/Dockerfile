FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY config ./config
COPY src ./src
COPY tsconfig.json ./
ENV DATA_DIR=/data
VOLUME /data
CMD ["npx", "tsx", "src/index.ts"]

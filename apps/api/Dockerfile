FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
RUN npm ci --omit=dev
COPY apps/api/src apps/api/src
COPY apps/api/migrations apps/api/migrations
COPY src src
EXPOSE 4310
CMD ["node", "--experimental-strip-types", "apps/api/src/server.ts"]

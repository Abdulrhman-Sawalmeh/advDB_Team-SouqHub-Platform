FROM node:22-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm ci
COPY . .
RUN DB_HOST=localhost DB_PORT=3306 DB_NAME=shopdb DB_USER=build DB_PASSWORD=build npx prisma generate
EXPOSE 4000
CMD ["node", "--import", "tsx", "src/server.ts"]

FROM node:20-slim

WORKDIR /app

RUN apt-get update -y && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*

COPY package*.json ./

RUN npm install

COPY . .

RUN npx prisma generate --schema=../api/prisma/schema.prisma 2>/dev/null || true

EXPOSE 4001

CMD ["npm", "run", "dev"]

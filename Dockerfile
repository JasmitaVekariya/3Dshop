FROM node:22-slim

WORKDIR /app

COPY package*.json ./
RUN npm install

COPY index.html vite.config.js ./
COPY src ./src
COPY server ./server

RUN npm run build

RUN mkdir -p /app/data/uploads /app/data/models

EXPOSE 3001

ENV NODE_ENV=production
ENV PORT=3001

CMD ["node", "server/index.js"]

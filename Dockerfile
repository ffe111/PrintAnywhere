FROM node:24-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server.ts tsconfig.json ./
COPY app ./app
COPY public ./public

ENV NODE_ENV=production
ENV PORT=44100

USER node
EXPOSE 44100

CMD ["node", "--import", "remix/node-tsx", "server.ts"]

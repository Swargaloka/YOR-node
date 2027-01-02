FROM node:22-alpine
WORKDIR /miner
COPY package.json yor-miner.js ./
COPY public ./public
ENV YOR_MINER_PORT=9483
EXPOSE 9483
CMD ["node", "yor-miner.js"]

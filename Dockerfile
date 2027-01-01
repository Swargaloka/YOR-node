FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY server ./server
COPY docs ./docs
ENV YOR_NODE_PORT=9481
EXPOSE 9481
CMD ["node", "server/node_server.js"]

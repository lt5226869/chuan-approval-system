FROM node:22-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --production

COPY . .

ENV PORT=3000
EXPOSE 3000

# 捕获启动错误
CMD ["node", "--unhandled-rejections=strict", "server/index.js"]

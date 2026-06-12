FROM node:20-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --production

COPY . .

# 创建上传目录
RUN mkdir -p server/uploads

ENV PORT=3000
EXPOSE 3000

CMD ["node", "server/index.js"]

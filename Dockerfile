FROM node:20-slim

# 安装 better-sqlite3 编译依赖
RUN apt-get update && apt-get install -y python3 make g++ && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --production

COPY . .

# 创建数据和上传目录
RUN mkdir -p server/uploads

ENV PORT=3000
EXPOSE 3000

CMD ["node", "server/index.js"]

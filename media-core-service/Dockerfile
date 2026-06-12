FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src

RUN mkdir -p storage/uploads/audio storage/uploads/images storage/uploads/.tmp

EXPOSE 4002

CMD ["npm", "start"]

FROM node:24-bookworm-slim
WORKDIR /web
COPY package*.json ./
RUN npm ci
COPY . .
ARG API_ORIGIN
ENV API_ORIGIN=$API_ORIGIN NEXT_TELEMETRY_DISABLED=1
RUN npm run build && chown -R node .next
USER node
CMD ["npm","start"]

# bi-paineis — Node.js 22, sem dependências npm
FROM node:22-alpine
ENV NODE_ENV=production PORT=3050 PASTA=/paineis TZ=America/Sao_Paulo
WORKDIR /app
RUN apk add --no-cache tzdata wget
COPY --chown=node:node package.json server.js ./
COPY --chown=node:node publico ./publico
USER node
EXPOSE 3050
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3050/saude || exit 1
CMD ["node", "server.js"]

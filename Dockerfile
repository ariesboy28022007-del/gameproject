# Works on Fly.io, Railway, Google Cloud Run and anywhere else that runs containers.
FROM node:22-alpine
WORKDIR /app
COPY package.json server.mjs ./
COPY src ./src
COPY fonts ./fonts
COPY index.html online.html style.css online.css ./
ENV NODE_ENV=production TRUST_PROXY=1 PORT=8080
EXPOSE 8080
USER node
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
CMD ["node", "server.mjs"]

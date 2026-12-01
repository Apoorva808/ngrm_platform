# GRM platform. Build: docker build -t ngrm .   Run: docker run -p 3000:3000 -v ngrm-data:/data ngrm
# For a live pilot on your own server in India, use deploy/ (Docker Compose with HTTPS); see deploy/README.md.
FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY public ./public
# /data holds the database, proof files and backups. Owned by the unprivileged "node" user, which deploy/ runs as.
RUN mkdir -p /data && chown node:node /data
ENV PORT=3000 DB_FILE=/data/ngrm.sqlite
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD node -e "fetch('http://localhost:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--no-warnings", "server/index.js"]

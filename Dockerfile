FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3100 NEXBIZOS_DATA_DIR=/app/.data NEXBIZOS_BACKUP_DIR=/app/backups
COPY --chown=node:node package.json server.js billing.mjs ./
COPY --chown=node:node web ./web
COPY --chown=node:node brand ./brand
COPY --chown=node:node scripts/backup.mjs ./scripts/backup.mjs
COPY --chown=node:node scripts/rolling-backup.mjs ./scripts/rolling-backup.mjs
RUN mkdir -p /app/.data /app/backups && chown -R node:node /app/.data /app/backups
USER node
EXPOSE 3100
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["node","-e","fetch('http://127.0.0.1:3100/healthz').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]
CMD ["node","server.js"]

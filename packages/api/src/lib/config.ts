// Central config — reads from env with typed defaults
export const config = {
  port: parseInt(process.env.PORT || '4000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',

  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET || 'dev_access_secret_min_32_chars_xxxxxx',
    refreshSecret: process.env.JWT_REFRESH_SECRET || 'dev_refresh_secret_min_32_chars_xxxxxx',
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  },

  worker: {
    pollIntervalMs: parseInt(process.env.WORKER_POLL_INTERVAL_MS || '500', 10),
    heartbeatIntervalMs: parseInt(process.env.WORKER_HEARTBEAT_INTERVAL_MS || '10000', 10),
    reaperIntervalMs: parseInt(process.env.WORKER_REAPER_INTERVAL_MS || '30000', 10),
    staleThresholdMs: parseInt(process.env.WORKER_STALE_THRESHOLD_MS || '60000', 10),
    shutdownGraceMs: parseInt(process.env.WORKER_SHUTDOWN_GRACE_MS || '15000', 10),
    batchSize: parseInt(process.env.WORKER_BATCH_SIZE || '5', 10),
  },

  rateLimit: {
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '60000', 10),
    maxRequests: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS || '100', 10),
  },
} as const;

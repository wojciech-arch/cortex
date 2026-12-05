module.exports = {
  apps: [{
    name: 'cortex',
    script: 'apps/host/dist/main.js',
    cwd: __dirname,
    node_args: '--env-file=.env',
    env: { NODE_ENV: 'production', WEB_DIST: 'apps/web/dist' },
    instances: 1,
    autorestart: true,
    max_memory_restart: '400M',
    kill_timeout: 10000,
  }],
};

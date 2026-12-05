module.exports = {
  apps: [{
    name: 'cortex',
    script: 'apps/host/dist/main.js',
    cwd: __dirname,
    node_args: '--env-file=.env',
    // Variables set here win over .env (--env-file never overrides the environment); deploy.sh health-checks this PORT.
    env: { NODE_ENV: 'production', WEB_DIST: 'apps/web/dist', PORT: '3102' },
    // Fork, not cluster: pm2 cluster mode drops node_args, so --env-file would never load .env.
    exec_mode: 'fork',
    instances: 1,
    autorestart: true,
    max_memory_restart: '400M',
    kill_timeout: 10000,
  }],
};

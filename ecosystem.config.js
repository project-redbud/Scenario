/**
 * pm2 配置：常驻 + 崩溃自动重启 + 内存上限保护
 *   pm2 start ecosystem.config.js
 *   pm2 save && pm2 startup
 *   pm2 install pm2-logrotate   # 日志切割，避免磁盘被写满
 */
module.exports = {
  apps: [
    {
      name: 'scenario-studio',
      script: 'server.js',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      restart_delay: 2000,
      max_restarts: 20,
      max_memory_restart: '512M',
      kill_timeout: 5000,
      time: true,
      env: {
        NODE_ENV: 'production',
        // 只记录慢请求与错误，避免长期运行把日志写满
        SCENARIO_LOG: 'quiet',
        // 并发与写入限流（按机器规格可调）
        SCENARIO_MAX_ACTIVE: '6',
        SCENARIO_WRITE_PER_MIN: '60',
      },
    },
  ],
};

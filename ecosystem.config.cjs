module.exports = {
  apps: [
    {
      name: 'hr-chatbot',
      script: 'node_modules/.bin/next',
      args: 'start',
      cwd: './',
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'production',
        PORT: 3001,
      },
      // 로그
      out_file: './logs/out.log',
      error_file: './logs/err.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
      // 안정성
      restart_delay: 3000,
      max_restarts: 10,
      watch: false,
    },
  ],
};

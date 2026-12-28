// 기본은 로컬(같은 서버의 nginx)에서만 접속을 받는다. 직접 접속이 필요하면 HOST 로 바꾼다.
const host = process.env.HOST || '127.0.0.1';

const pickDefined = (keys) =>
  Object.fromEntries(keys.filter((key) => process.env[key] !== undefined).map((key) => [key, process.env[key]]));

module.exports = {
  apps: [
    {
      name: 'hr-chatbot',
      script: 'node_modules/.bin/next',
      args: `start -H ${host}`,
      cwd: './',
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'production',
        PORT: 3001,
        // 셸에 값이 있을 때만 넘긴다. 여기서 기본값을 넣으면 환경 파일의 설정이 무시된다.
        ...pickDefined(['TRUSTED_PROXY_HOPS', 'HISTORY_RETENTION_DAYS']),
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

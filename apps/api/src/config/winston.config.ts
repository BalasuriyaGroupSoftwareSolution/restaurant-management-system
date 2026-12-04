import { utilities as nestWinstonModuleUtilities } from 'nest-winston';
import winston from 'winston';
import 'winston-daily-rotate-file';
import { config as loadEnv } from 'dotenv';
import { ENV_KEYS } from './env.keys.js';
import { LogLevel } from './types/log-level.type.js';

loadEnv();

const logToFile = process.env[ENV_KEYS.LOG_TO_FILE] === 'true';
const logRetention = process.env[ENV_KEYS.LOG_RETENTION];
const logMaxSize = process.env[ENV_KEYS.LOG_MAX_SIZE] || '50m';
const stdoutInJson = process.env[ENV_KEYS.STDOUT_IN_JSON] === 'true';
const LOG_DIR = 'logs';

const consoleFormat = stdoutInJson
  ? winston.format.combine(
      winston.format.timestamp(),
      winston.format.ms(),
      winston.format.json(),
    )
  : winston.format.combine(
      winston.format.timestamp(),
      winston.format.ms(),
      nestWinstonModuleUtilities.format.nestLike('App', {
        colors: true,
        processId: true,
        appName: true,
      }),
    );

const consoleTransport = new winston.transports.Console({
  format: consoleFormat,
});

const fileFormat = winston.format.combine(
  winston.format.timestamp(),
  winston.format.ms(),
  winston.format.json(),
);

const transports: winston.transport[] = [consoleTransport];

if (logToFile) {
  const combinedFileTransport = new winston.transports.DailyRotateFile({
    dirname: LOG_DIR,
    filename: 'combined-%DATE%.log',
    datePattern: 'YYYY-MM-DD',
    zippedArchive: true,
    maxSize: logMaxSize,
    ...(logRetention ? { maxFiles: logRetention } : {}),
    level: LogLevel.DEBUG,
    format: fileFormat,
  });

  const errorFileTransport = new winston.transports.DailyRotateFile({
    dirname: LOG_DIR,
    filename: 'error-%DATE%.log',
    datePattern: 'YYYY-MM-DD',
    zippedArchive: true,
    maxSize: logMaxSize,
    ...(logRetention ? { maxFiles: logRetention } : {}),
    level: LogLevel.ERROR,
    format: fileFormat,
  });

  transports.push(combinedFileTransport, errorFileTransport);
}

export const winstonConfig: winston.LoggerOptions = {
  level: process.env[ENV_KEYS.LOG_LEVEL] || LogLevel.INFO,
  transports,
};

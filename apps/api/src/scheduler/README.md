# Scheduler Module

The Scheduler module runs the API's recurring background work and asynchronous task processing (such as SMTP email delivery) as BullMQ repeatable and background jobs.

## Overview

There is no separate worker service: `SchedulerModule` is part of the same NestJS application as the HTTP controllers, so every API instance also consumes jobs. A producer (`SchedulerService`) registers the cron schedules on startup and a consumer (`SchedulerProcessor`) routes each job to a method on a domain service. The module holds no business logic of its own.

## Key Features

- **Cron in UTC**: Every schedule is registered with `tz: 'UTC'`, using `CronExpression` constants from `@nestjs/schedule`.
- **Idempotent registration**: `setupRepeatableJobs` uses `upsertJobScheduler`, keyed by the job name, so a changed cron pattern replaces the stored schedule on the next start.
- **Job options**: `removeOnComplete: true`, `removeOnFail: 1000` (the last 1000 failed jobs are kept in Redis).
- **Errors are rethrown**: `SchedulerProcessor.process` logs start, duration and failure, then rethrows so BullMQ records the job as failed. An unknown job name only logs a warning.

## Scheduled & Background Jobs

Constants live in `scheduler.queue.ts`; the queue name is `scheduler-queue`.

| Job name | Schedule / Trigger | Handler | What it does |
|----------|-------------------|---------|--------------|
| `send-email-job` | On-demand background queue | `EmailService.sendDirect` | Processes transactional email deliveries with automatic exponential backoff. |
| `cleanup-expired-data-job` | Daily midnight (`0 0 * * *` UTC) | `SchedulerProcessor.handleCleanupExpiredData` | Performs daily cleanup tasks for expired sessions, unverified accounts, or transient caches. |
| `customer-intelligence-job` | Daily 02:00 Asia/Colombo | `CustomerIntelligenceService.refreshAll` | Works out every customer's purchase figures and groups (VIP, inactive...) again, puts loyalty members in their tier, then makes personal offer suggestions for managers to approve. |
| `scheduler-heartbeat-job` | Hourly (`0 * * * *` UTC) | `SchedulerProcessor.handleHeartbeat` | Logs a heartbeat confirming worker queue health. |

## Architecture

- **`SchedulerService`**: Implements `OnModuleInit`; registers all jobs on the queue injected with `@InjectQueue(SCHEDULER_QUEUE)`.
- **`SchedulerProcessor`**: `@Processor(SCHEDULER_QUEUE)` `WorkerHost`; `process(job)` switches on `job.name`.
- **`scheduler.queue.ts`**: The queue name and one exported constant per job name.
- **`SchedulerModule`**: Registers the queue with `BullModule.registerQueueAsync` and imports relevant domain modules like `EmailModule`.

## Configuration

- `KUBERNETES_ENABLED`: When `true`, the queue prefix is `{scheduler-queue}` (`getBullQueuePrefix`, needed for Redis Cluster hash slots).
- `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`: Connection parameters for BullMQ.

## How to Add a New Scheduled Job

1. **Define the job name**: Add a constant in `scheduler.queue.ts`.
2. **Register it**: In `scheduler.service.ts`, add an `upsertJobScheduler` call in `setupRepeatableJobs` with the cron pattern, `tz` and the same job options as the others.
3. **Handle it**: In `scheduler.processor.ts`, add a `case` in `process` that delegates to a domain service method. Import that service's module in `SchedulerModule` if it is not already.

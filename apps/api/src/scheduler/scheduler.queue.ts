// 1) Define the Job name constant here

export const SCHEDULER_QUEUE = 'scheduler-queue';

/**
 * Job to send transactional emails via SMTP.
 */
export const SEND_EMAIL_JOB = 'send-email-job';

/**
 * Job to clean up expired sessions and temporary data.
 * Runs daily at midnight UTC.
 */
export const CLEANUP_EXPIRED_DATA_JOB = 'cleanup-expired-data-job';

/**
 * Health check heartbeat job to ensure background worker health.
 * Runs every hour.
 */
export const SCHEDULER_HEARTBEAT_JOB = 'scheduler-heartbeat-job';

/**
 * Stage 13: daily subscription status check (trial/paid period ended -> past due
 * -> suspended) and payment reminders. Runs at 00:30 Sri Lanka time, after service.
 */
export const SUBSCRIPTION_DAILY_CHECK_JOB = 'subscription-daily-check-job';

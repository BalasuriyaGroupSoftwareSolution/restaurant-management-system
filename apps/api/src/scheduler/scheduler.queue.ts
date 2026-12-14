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

/**
 * Automated daily cloud PostgreSQL and tax-document backup to S3/Garage.
 * Runs at 01:00 Sri Lanka time, after service and subscription checks.
 */
export const DATABASE_BACKUP_JOB = 'database-backup-job';

/**
 * Customer intelligence: every customer's purchase figures and groups (VIP,
 * inactive...) worked out again, so time-based groups move on even when
 * nobody buys. Runs at 02:00 Sri Lanka time, after the backup.
 */
export const CUSTOMER_INTELLIGENCE_JOB = 'customer-intelligence-job';

/**
 * Marketing: sends scheduled campaigns that are due, finishes any send that
 * stopped half way, and runs each restaurant's daily automations (birthdays,
 * win-back). Every 10 minutes.
 */
export const MARKETING_DISPATCH_JOB = 'marketing-dispatch-job';

/** Meal plans that renew by themselves: sets up the next period (waiting for payment). Hourly. */
export const MEAL_PLAN_RENEWAL_JOB = 'meal-plan-renewal-job';

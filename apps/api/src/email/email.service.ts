import {
  Injectable,
  InternalServerErrorException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import nodemailer, { type Transporter } from 'nodemailer';
import { ENV_KEYS } from '../config/env.keys.js';
import { AppLogger } from '../logger/app-logger.service.js';
import type { EmailMessage } from './interfaces/email-message.interface.js';
import { SCHEDULER_QUEUE, SEND_EMAIL_JOB } from '../scheduler/scheduler.queue.js';

@Injectable()
export class EmailService {
  private readonly transporter: Transporter;

  constructor(
    private readonly configService: ConfigService,
    private readonly logger: AppLogger,
    @Optional()
    @InjectQueue(SCHEDULER_QUEUE)
    private readonly schedulerQueue?: Queue,
  ) {
    this.transporter = nodemailer.createTransport({
      host: this.configService.getOrThrow<string>(ENV_KEYS.EMAIL_HOST),
      port: Number(this.configService.getOrThrow<string>(ENV_KEYS.EMAIL_PORT)),
      secure: false,
      auth: {
        user: this.configService.getOrThrow<string>(ENV_KEYS.EMAIL_USER),
        pass: this.configService.getOrThrow<string>(ENV_KEYS.EMAIL_PASSWORD),
      },
    });
  }

  /**
   * Dispatches an email by pushing it into the BullMQ scheduler queue.
   * Provides immediate HTTP responses without waiting for SMTP network relays.
   */
  async send(message: EmailMessage): Promise<void> {
    if (this.schedulerQueue) {
      await this.schedulerQueue.add(SEND_EMAIL_JOB, message, {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 1000,
        },
        removeOnComplete: true,
        removeOnFail: 1000,
      });

      this.logger.info(`Email job enqueued to scheduler: "${message.subject}"`, {
        context: EmailService.name,
      });
      return;
    }

    // Direct dispatch fallback if queue is not registered (e.g. isolated test environments)
    await this.sendDirect(message);
  }

  /**
   * Sends the email directly via Nodemailer SMTP.
   * Invoked by SchedulerProcessor worker or directly as a fallback.
   */
  async sendDirect(message: EmailMessage): Promise<void> {
    try {
      await this.transporter.sendMail({
        from: {
          name: this.configService.getOrThrow<string>(ENV_KEYS.PRODUCT_NAME),
          address: this.configService.getOrThrow<string>(ENV_KEYS.EMAIL_FROM),
        },
        to: message.recipients,
        subject: message.subject,
        html: message.html,
        text: message.text,
      });

      this.logger.info(`Email dispatched: "${message.subject}"`, {
        context: EmailService.name,
      });
    } catch (error) {
      this.logger.error(
        `Failed to send email: "${message.subject}"`,
        error instanceof Error ? error : String(error),
        { context: EmailService.name },
      );
      throw new InternalServerErrorException('Email sending failed');
    }
  }
}

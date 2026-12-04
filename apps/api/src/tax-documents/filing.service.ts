import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { DataSource, In, IsNull, type EntityManager } from 'typeorm';
import { FilingStatus } from '@dineflow/shared-types';
import type { FilingDocument, FilingResult } from '@dineflow/tax-core';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { generateShortId } from '../utils/id-generator.util.js';
import { COUNTRY_FILING, type CountryFilingMap } from './filing.js';
import { TaxDocumentEntity } from './entities/tax-document.entity.js';
import { RamisTransmissionEntity } from './entities/ramis-transmission.entity.js';
import { RamisExceptionEntity, RamisExceptionKind } from './entities/ramis-exception.entity.js';

/** How long to wait before trying a failed send again: 1, 2, 4 ... minutes, at most 1 hour. */
export function retryDelayMs(attempts: number): number {
  return Math.min(60_000 * 2 ** Math.max(attempts - 1, 0), 3_600_000);
}

/** While the link is not connected, look again every 6 hours (it may have been configured). */
const NOT_CONNECTED_RECHECK_MS = 6 * 3_600_000;
const SUBMIT_TIMEOUT_MS = 15_000;

export function toFilingDocument(d: TaxDocumentEntity): FilingDocument {
  return {
    id: d.id,
    type: d.type,
    documentNumber: d.documentNumber,
    issueDate: d.issueDate,
    supplyDate: d.supplyDate,
    supplier: d.supplier,
    buyer: d.buyer,
    netMinor: d.netMinor,
    taxMinor: d.taxMinor,
    totalMinor: d.totalMinor,
    currencyCode: d.currencyCode,
    relatesToNumber: d.relatesToNumber,
  };
}

/**
 * Files issued documents with the tax authority (RAMIS) and keeps the
 * exception register. A document is sent as soon as it is issued; if the
 * link fails, its transmission stays PENDING and is retried with backoff. A
 * failure is never treated as accepted.
 */
@Injectable()
export class FilingService {
  private readonly log = new Logger(FilingService.name);
  private running = false;

  constructor(
    private readonly dataSource: DataSource,
    @Inject(COUNTRY_FILING) private readonly filing: CountryFilingMap,
  ) {}

  /** Adds a document to the outbox. Called in the transaction that issues it. */
  async enqueue(m: EntityManager, doc: TaxDocumentEntity): Promise<void> {
    await m.insert(RamisTransmissionEntity, {
      id: generateShortId(),
      tenantId: doc.tenantId,
      branchId: doc.branchId,
      documentId: doc.id,
      status: FilingStatus.Pending,
      attempts: 0,
      nextAttemptAt: new Date(),
    });
  }

  /** Sends one document now. Errors are logged, never thrown: the retry job takes over. */
  async sendNow(documentId: string): Promise<void> {
    try {
      await this.sendOne(documentId);
    } catch (error) {
      this.log.warn(`Filing ${documentId} failed: ${(error as Error).message}`);
    }
  }

  /** Every minute: sends transmissions that are due. Safe with several API instances (rows are locked, others skipped). */
  @Interval('ramis-send', 60_000)
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.sendDue();
    } catch (error) {
      this.log.error(`RAMIS send job failed: ${(error as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  async sendDue(tenantId?: string, limit = 100): Promise<number> {
    const due = (await this.dataSource.query(
      `SELECT "documentId" FROM ramis_transmission
        WHERE status = 'PENDING' AND "nextAttemptAt" <= now() ${tenantId ? `AND "tenantId" = $2` : ''}
        ORDER BY "nextAttemptAt" LIMIT $1`,
      tenantId ? [limit, tenantId] : [limit],
    )) as { documentId: string }[];
    for (const row of due) await this.sendNow(row.documentId);
    return due.length;
  }

  private async sendOne(documentId: string): Promise<void> {
    await this.dataSource.transaction(async (m) => {
      const [t] = (await m.query(
        `SELECT id FROM ramis_transmission WHERE "documentId" = $1 AND status = 'PENDING' FOR UPDATE SKIP LOCKED`,
        [documentId],
      )) as { id: string }[];
      if (!t) return;
      const doc = await m.findOneByOrFail(TaxDocumentEntity, { id: documentId });
      const tenant = await m.findOneByOrFail(TenantEntity, { id: doc.tenantId });
      const adapter = this.filing.get(tenant.countryCode)?.adapter;
      const now = new Date();
      if (!adapter || !adapter.enabled) {
        await m.update(RamisTransmissionEntity, { id: t.id }, {
          lastError: adapter ? `${adapter.name}. File by CSV upload or the e-Service.` : `No filing link for ${tenant.countryCode}`,
          nextAttemptAt: new Date(now.getTime() + NOT_CONNECTED_RECHECK_MS),
        });
        return;
      }
      let result: FilingResult;
      try {
        result = await withTimeout(adapter.submit(toFilingDocument(doc)), SUBMIT_TIMEOUT_MS);
      } catch (error) {
        const attempts = (await m.findOneByOrFail(RamisTransmissionEntity, { id: t.id })).attempts + 1;
        await m.update(RamisTransmissionEntity, { id: t.id }, {
          attempts,
          lastAttemptAt: now,
          lastError: String((error as Error).message ?? error).slice(0, 400),
          nextAttemptAt: new Date(now.getTime() + retryDelayMs(attempts)),
        });
        await this.noteLinkDown(m, doc, String((error as Error).message ?? error));
        return;
      }
      if (result.status === 'ACCEPTED') {
        await m.update(RamisTransmissionEntity, { id: t.id }, {
          status: FilingStatus.Accepted,
          reference: result.reference.slice(0, 100),
          attempts: () => '"attempts" + 1',
          lastAttemptAt: now,
          lastError: null,
          nextAttemptAt: null,
          completedAt: now,
        });
        // The link works again: close the open outage.
        await m.update(RamisExceptionEntity, { tenantId: doc.tenantId, kind: RamisExceptionKind.LinkDown, endedAt: IsNull() }, { endedAt: now });
      } else {
        await m.update(RamisTransmissionEntity, { id: t.id }, {
          status: FilingStatus.Rejected,
          attempts: () => '"attempts" + 1',
          lastAttemptAt: now,
          lastError: result.reason.slice(0, 400),
          nextAttemptAt: null,
          completedAt: now,
        });
        await m.insert(RamisExceptionEntity, {
          id: generateShortId(),
          tenantId: doc.tenantId,
          kind: RamisExceptionKind.Rejected,
          startedAt: now,
          endedAt: null,
          documentIds: [doc.id],
          detail: `${doc.documentNumber} rejected: ${result.reason}`.slice(0, 1000),
          confirmedBy: null,
        });
        this.log.warn(`${doc.documentNumber} was rejected by the tax authority: ${result.reason}`);
      }
    });
  }

  /** Records the document in the tenant's open outage, opening one if needed. */
  private async noteLinkDown(m: EntityManager, doc: TaxDocumentEntity, error: string): Promise<void> {
    const open = await m.findOne(RamisExceptionEntity, {
      where: { tenantId: doc.tenantId, kind: RamisExceptionKind.LinkDown, endedAt: IsNull() },
      lock: { mode: 'pessimistic_write' },
    });
    if (open) {
      if (!open.documentIds.includes(doc.id)) await m.update(RamisExceptionEntity, { id: open.id }, { documentIds: [...open.documentIds, doc.id] });
      return;
    }
    await m.insert(RamisExceptionEntity, {
      id: generateShortId(),
      tenantId: doc.tenantId,
      kind: RamisExceptionKind.LinkDown,
      startedAt: new Date(),
      endedAt: null,
      documentIds: [doc.id],
      detail: `Could not send to the tax authority: ${error}`.slice(0, 1000),
      confirmedBy: null,
    });
  }

  /** A credit note was issued for a rejected document: its rejection is dealt with. */
  async closeRejection(m: EntityManager, tenantId: string, documentId: string): Promise<void> {
    await m.query(
      `UPDATE ramis_exception SET "endedAt" = now(), "updatedAt" = now()
        WHERE "tenantId" = $1 AND kind = 'REJECTED' AND "endedAt" IS NULL AND "documentIds" ? $2`,
      [tenantId, documentId],
    );
  }

  // ---------- dashboard ----------

  async summary(ctx: TenantContext) {
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: ctx.tenantId });
    const adapter = this.filing.get(tenant.countryCode)?.adapter;
    const overdueHours = Number(process.env.RAMIS_MANUAL_FILING_AFTER_HOURS ?? 48);
    const rows = (await this.dataSource.query(
      `SELECT status, count(*)::int AS n, min("createdAt") AS oldest,
              count(*) FILTER (WHERE "createdAt" < now() - make_interval(hours => $2))::int AS overdue
         FROM ramis_transmission WHERE "tenantId" = $1 GROUP BY status`,
      [ctx.tenantId, overdueHours],
    )) as { status: FilingStatus; n: number; oldest: Date; overdue: number }[];
    const by = (s: FilingStatus) => rows.find((r) => r.status === s);
    const openExceptions = await this.dataSource.getRepository(RamisExceptionEntity).count({ where: { tenantId: ctx.tenantId, endedAt: IsNull() } });
    return {
      link: adapter ? { name: adapter.name, connected: adapter.enabled } : null,
      pending: by(FilingStatus.Pending)?.n ?? 0,
      oldestPendingAt: by(FilingStatus.Pending)?.oldest ?? null,
      /** Pending longer than RAMIS_MANUAL_FILING_AFTER_HOURS: export and file them by CSV upload or the e-Service. */
      dueForManualFiling: by(FilingStatus.Pending)?.overdue ?? 0,
      manualFilingAfterHours: overdueHours,
      accepted: by(FilingStatus.Accepted)?.n ?? 0,
      rejected: by(FilingStatus.Rejected)?.n ?? 0,
      filedManually: by(FilingStatus.FiledManually)?.n ?? 0,
      openExceptions,
    };
  }

  /** Pending (or rejected) documents as CSV, for manual filing. */
  async exportCsv(ctx: TenantContext, status: FilingStatus): Promise<string> {
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: ctx.tenantId });
    const country = this.filing.get(tenant.countryCode);
    if (!country) throw new BadRequestException(`No filing rules for ${tenant.countryCode}`);
    const docs = await this.dataSource
      .getRepository(TaxDocumentEntity)
      .createQueryBuilder('d')
      .innerJoin(RamisTransmissionEntity, 't', 't."documentId" = d.id')
      .where('d."tenantId" = :tenantId AND t.status = :status', { tenantId: ctx.tenantId, status })
      .andWhere(ctx.branchId ? 'd."branchId" = :branchId' : '1=1', { branchId: ctx.branchId })
      .orderBy('d."issuedAt"', 'ASC')
      .getMany();
    return country.csv(docs.map(toFilingDocument));
  }

  /** The owner filed these documents through CSV upload or the e-Service. Recorded in the exception register. */
  async markFiledManually(ctx: TenantContext, documentIds: string[], reference: string, note: string) {
    return this.dataSource.transaction(async (m) => {
      const rows = await m.find(RamisTransmissionEntity, {
        where: { tenantId: ctx.tenantId, documentId: In(documentIds) },
        lock: { mode: 'pessimistic_write' },
      });
      if (rows.length !== documentIds.length) throw new BadRequestException('Some documents were not found');
      const notPending = rows.filter((r) => r.status !== FilingStatus.Pending);
      if (notPending.length) {
        throw new BadRequestException('Only documents still waiting to be filed can be marked as filed. A rejected document is corrected with a credit note.');
      }
      const docs = await m.findBy(TaxDocumentEntity, { tenantId: ctx.tenantId, id: In(documentIds) });
      if (ctx.branchId && docs.some((d) => d.branchId !== ctx.branchId)) throw new BadRequestException('Some documents belong to another branch');
      const now = new Date();
      await m.update(
        RamisTransmissionEntity,
        { tenantId: ctx.tenantId, documentId: In(documentIds) },
        { status: FilingStatus.FiledManually, reference, filedBy: ctx.userId, completedAt: now, nextAttemptAt: null },
      );
      const started = docs.reduce((min, d) => (d.issuedAt < min ? d.issuedAt : min), now);
      await m.insert(RamisExceptionEntity, {
        id: generateShortId(),
        tenantId: ctx.tenantId,
        kind: RamisExceptionKind.FiledManually,
        startedAt: started,
        endedAt: now,
        documentIds,
        detail: `Filed manually (${reference}): ${docs.map((d) => d.documentNumber).join(', ')}${note ? `. ${note}` : ''}`.slice(0, 1000),
        confirmedBy: ctx.userId,
      });
      return { filed: documentIds.length };
    });
  }

  async exceptions(ctx: TenantContext) {
    return this.dataSource.getRepository(RamisExceptionEntity).find({ where: { tenantId: ctx.tenantId }, order: { startedAt: 'DESC' }, take: 200 });
  }

  async statusOf(documentIds: string[]): Promise<Map<string, RamisTransmissionEntity>> {
    if (!documentIds.length) return new Map();
    const rows = await this.dataSource.getRepository(RamisTransmissionEntity).findBy({ documentId: In(documentIds) });
    return new Map(rows.map((r) => [r.documentId, r]));
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`No answer within ${ms / 1000} s`)), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(timer);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}

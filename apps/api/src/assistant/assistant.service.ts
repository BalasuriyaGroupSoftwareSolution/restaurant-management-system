import { BadRequestException, Inject, Injectable, Optional, ServiceUnavailableException } from '@nestjs/common';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { AuditService } from '../audit/audit.service.js';
import { ASSISTANT_MODEL, CLAUDE_ASSISTANT_MODEL, type AssistantBlock, type AssistantMessage, type AssistantModel } from './assistant-model.js';
import { AssistantTools } from './assistant-tools.js';

/** Model turns per question; each report call takes one. */
const MAX_TURNS = 6;

const SYSTEM = `You answer questions from a restaurant's owner or managers about their own business, using only the report tools you are given.
Every tool result carries a label: ACTUAL for recorded figures, ESTIMATE for forecasts. Say which each figure is, and never present an estimate as a fact.
Money in results is in minor units (cents); show it in the restaurant's currency with two decimals.
If the tools cannot answer the question, say so plainly; do not guess figures. You cannot change anything in the system.
Do not give tax, legal or investment advice, and never say a tax authority has approved anything.
Keep answers short: a sentence or two, then the figures that matter.`;

/**
 * AI assistant (Phase 7, ai_assistant.basic). The model only reads the
 * report tools the person could open themselves, for their own restaurant.
 */
@Injectable()
export class AssistantService {
  private readonly model?: AssistantModel;

  constructor(
    private readonly tools: AssistantTools,
    private readonly audit: AuditService,
    @Optional() @Inject(ASSISTANT_MODEL) model?: AssistantModel | null,
    @Optional() @Inject(CLAUDE_ASSISTANT_MODEL) claude?: AssistantModel | null,
  ) {
    this.model = model ?? claude ?? undefined;
  }

  status() {
    return { connected: !!this.model };
  }

  async ask(ctx: TenantContext, question: string, today: string) {
    const q = question.trim();
    if (!q) throw new BadRequestException('Ask a question');
    if (!this.model) throw new ServiceUnavailableException('The AI assistant is not connected yet. Your provider needs to set it up.');
    const allowed = await this.tools.available(ctx);
    if (!allowed.length) throw new BadRequestException('None of the reports the assistant reads are open to you');
    const messages: AssistantMessage[] = [{ role: 'user', content: `Today is ${today}.\n\n${q}` }];
    const used: { name: string; label: string | null; ok: boolean }[] = [];
    for (let turn = 0; turn < MAX_TURNS; turn++) {
      const r = await this.model.turn({ system: SYSTEM, tools: allowed.map((d) => d.tool), messages });
      if (r.stopReason === 'refusal') return this.finish(ctx, q, 'The assistant could not answer that question.', used);
      const calls = r.content.filter((b): b is Extract<AssistantBlock, { type: 'tool_use' }> => b.type === 'tool_use');
      if (r.stopReason !== 'tool_use' || !calls.length) {
        const text = r.content
          .filter((b): b is Extract<AssistantBlock, { type: 'text' }> => b.type === 'text')
          .map((b) => b.text)
          .join('\n')
          .trim();
        return this.finish(ctx, q, text || 'The assistant gave no answer.', used);
      }
      messages.push({ role: 'assistant', content: r.content });
      // All results go back in one message.
      const results: AssistantBlock[] = [];
      for (const c of calls) {
        const out = await this.tools.run(ctx, allowed, c.name, c.input);
        used.push({ name: c.name, label: out.label, ok: out.ok });
        results.push({ type: 'tool_result', tool_use_id: c.id, content: out.content, ...(out.ok ? {} : { is_error: true }) });
      }
      messages.push({ role: 'user', content: results });
    }
    return this.finish(ctx, q, 'That question needed too many reports. Try asking about one thing at a time.', used);
  }

  private async finish(ctx: TenantContext, question: string, answer: string, used: { name: string; label: string | null; ok: boolean }[]) {
    await this.audit.record(ctx, { action: 'assistant.ask', entityType: 'assistant', entityId: ctx.tenantId, detail: { question: question.slice(0, 500), model: this.model?.name ?? null, tools: used.map((u) => u.name) } });
    return { answer, sources: used, containsEstimate: used.some((u) => u.label === 'ESTIMATE') };
  }
}

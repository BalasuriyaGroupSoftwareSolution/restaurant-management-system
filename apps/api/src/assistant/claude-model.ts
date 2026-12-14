import Anthropic from '@anthropic-ai/sdk';
import { Logger, ServiceUnavailableException } from '@nestjs/common';
import type { AssistantBlock, AssistantMessage, AssistantModel, AssistantTool, AssistantTurn } from './assistant-model.js';

/** The model the assistant uses unless ASSISTANT_MODEL_ID says otherwise. */
export const DEFAULT_CLAUDE_MODEL = 'claude-opus-5-5';

type Param = Anthropic.Beta.Messages.BetaContentBlockParam;

/**
 * The assistant's model, on Claude. Thinking stays on (the model's own
 * default); its blocks and any fallback blocks are passed back unchanged on
 * the next turn, as the API requires. A request the model declines is run
 * again on a fallback model chosen by the API ("default" fallbacks); if
 * that declines too, the assistant says it cannot answer.
 */
export class ClaudeAssistantModel implements AssistantModel {
  private readonly log = new Logger('ClaudeAssistantModel');

  constructor(
    private readonly client: Anthropic,
    readonly name: string = DEFAULT_CLAUDE_MODEL,
  ) {}

  private toParam(b: AssistantBlock): Param {
    if (b.type === 'opaque') return b.block as Param;
    return b as Param;
  }

  private toMessages(messages: AssistantMessage[]): Anthropic.Beta.Messages.BetaMessageParam[] {
    return messages.map((m) => ({ role: m.role, content: typeof m.content === 'string' ? m.content : m.content.map((b) => this.toParam(b)) }));
  }

  async turn(input: { system: string; tools: AssistantTool[]; messages: AssistantMessage[] }): Promise<AssistantTurn> {
    let r: Anthropic.Beta.Messages.BetaMessage;
    try {
      r = await this.client.beta.messages.create({
        model: this.name,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'medium' },
        system: input.system,
        tools: input.tools,
        messages: this.toMessages(input.messages),
      });
    } catch (error) {
      if (error instanceof Anthropic.APIError) {
        this.log.warn(`Claude request failed: ${error.status ?? 'network'} ${error.message}`);
        if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) throw new ServiceUnavailableException('The AI assistant is not set up correctly. Your provider needs to check its key.');
        if (error instanceof Anthropic.RateLimitError) throw new ServiceUnavailableException('The AI assistant is busy. Try again in a minute.');
        throw new ServiceUnavailableException('The AI assistant could not answer just now. Try again shortly.');
      }
      throw error;
    }
    const content: AssistantBlock[] = r.content.map((b) => {
      if (b.type === 'text') return { type: 'text', text: b.text };
      if (b.type === 'tool_use') return { type: 'tool_use', id: b.id, name: b.name, input: (b.input ?? {}) as Record<string, unknown> };
      return { type: 'opaque', block: b };
    });
    const stop = r.stop_reason;
    const stopReason: AssistantTurn['stopReason'] = stop === 'tool_use' || stop === 'refusal' || stop === 'max_tokens' ? stop : 'end_turn';
    return { stopReason, content };
  }
}

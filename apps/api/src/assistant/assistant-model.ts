/**
 * The language model behind the assistant, kept behind this small
 * interface so the rest of the module does not depend on one provider.
 * The shapes follow the Messages API's tool_use / tool_result blocks, so
 * a Claude adapter only maps them. No model is connected by default: the
 * assistant then answers 503 "not connected".
 */
export const ASSISTANT_MODEL = Symbol('ASSISTANT_MODEL');
/** Claude, bound by the assistant module when an API key is set. ASSISTANT_MODEL, if bound (as in tests), wins. */
export const CLAUDE_ASSISTANT_MODEL = Symbol('CLAUDE_ASSISTANT_MODEL');

export interface AssistantTool {
  name: string;
  description: string;
  input_schema: { type: 'object'; properties: Record<string, unknown>; required?: string[]; additionalProperties: false };
}
export type AssistantBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean }
  /** A provider block the assistant does not read (such as the model's thinking), sent back unchanged on the next turn. */
  | { type: 'opaque'; block: unknown };
export interface AssistantMessage {
  role: 'user' | 'assistant';
  content: string | AssistantBlock[];
}
export interface AssistantTurn {
  /** end_turn when the model has answered; tool_use when it wants report data; refusal when it declined. */
  stopReason: 'end_turn' | 'tool_use' | 'max_tokens' | 'refusal';
  content: AssistantBlock[];
}
export interface AssistantModel {
  /** A short name for the audit log, such as the model id. */
  readonly name: string;
  turn(input: { system: string; tools: AssistantTool[]; messages: AssistantMessage[] }): Promise<AssistantTurn>;
}

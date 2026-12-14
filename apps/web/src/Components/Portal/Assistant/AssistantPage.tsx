import { useEffect, useState } from 'react';
import { Send, Sparkles } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { dayKey } from '../BackOffice/reports.types';
import { FeatureGate } from '../Modules/FeatureGate';
import { Badge, ErrorBanner, Notice, PageHeader, Panel } from '../UI/ui';

interface Answer {
  answer: string;
  sources: { name: string; label: 'ACTUAL' | 'ESTIMATE' | null; ok: boolean }[];
  containsEstimate: boolean;
}
const SOURCE: Record<string, string> = {
  list_branches: 'Branches',
  sales_summary: 'Sales comparison',
  item_sales: 'Item sales',
  busy_hours: 'Busy hours',
  menu_engineering: 'Menu engineering',
  sales_forecast: 'Sales forecast',
};
const EXAMPLES = ['How did sales this week compare with last week?', 'Which items stopped selling this month?', 'Which branch grew most in the last 30 days?', 'What sales should I expect this weekend?'];
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Phase 7: questions about the business, answered from the same reports the portal shows. */
export const AssistantPage = () => {
  const { tenantId } = useTenantBranch();
  const [connected, setConnected] = useState<boolean | null>(null);
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<{ q: string; a: Answer }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!tenantId) return;
    dfApi<{ connected: boolean }>('get', '/assistant/status', tenantId)
      .then((s) => setConnected(s.connected))
      .catch(() => setConnected(null));
  }, [tenantId]);

  const ask = async (q: string) => {
    if (!tenantId || !q.trim()) return;
    setBusy(true);
    try {
      const a = await dfApi<Answer>('post', '/assistant/ask', tenantId, { question: q, today: dayKey() });
      setHistory((h) => [{ q, a }, ...h]);
      setQuestion('');
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ui-page">
      <PageHeader title="Ask DineFlow" description="Ask about your sales, items and busy times. Answers come only from the reports you can open yourself, and forecasts are marked as estimates." />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      <FeatureGate feature="ai_assistant.basic" name="AI assistant">
        {connected === false && <Notice tone="warning">The assistant is not connected yet. Your DineFlow provider needs to switch it on.</Notice>}
        <Panel>
          <form
            className="assistant-ask"
            onSubmit={(e) => {
              e.preventDefault();
              void ask(question);
            }}
            style={{ display: 'flex', gap: '0.5rem' }}
          >
            <input aria-label="Question" style={{ flex: 1 }} maxLength={500} value={question} disabled={busy || connected === false} placeholder="How were sales yesterday?" onChange={(e) => setQuestion(e.target.value)} />
            <button type="submit" className="btn btn-primary" disabled={busy || !question.trim() || connected === false}>
              <Send size={16} /> {busy ? 'Thinking…' : 'Ask'}
            </button>
          </form>
          {history.length === 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginTop: '0.75rem' }}>
              {EXAMPLES.map((x) => (
                <button key={x} type="button" className="btn btn-outline btn-sm" disabled={busy || connected === false} onClick={() => void ask(x)}>
                  {x}
                </button>
              ))}
            </div>
          )}
        </Panel>
        {history.map((h, i) => (
          <Panel key={history.length - i} title={h.q}>
            <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>
              <Sparkles size={14} /> {h.a.answer}
            </p>
            {h.a.sources.length > 0 && (
              <div className="muted" style={{ marginTop: '0.5rem', display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
                From:{' '}
                {h.a.sources
                  .filter((s) => s.ok)
                  .map((s, j) => (
                    <Badge key={j} tone={s.label === 'ESTIMATE' ? 'warning' : 'neutral'}>
                      {SOURCE[s.name] ?? s.name}
                      {s.label === 'ESTIMATE' ? ' (estimate)' : ''}
                    </Badge>
                  ))}
              </div>
            )}
          </Panel>
        ))}
      </FeatureGate>
    </div>
  );
};

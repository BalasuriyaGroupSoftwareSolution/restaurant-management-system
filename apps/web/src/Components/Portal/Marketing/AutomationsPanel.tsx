import { useCallback, useEffect, useState } from 'react';
import { Cake, HeartHandshake } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { Badge, Drawer, Field, Panel } from '../UI/ui';

type Kind = 'BIRTHDAY' | 'WIN_BACK';
interface Automation {
  kind: Kind;
  active: boolean;
  subject: string;
  body: string;
  inactiveDays: number;
  lastRunOn: string | null;
  sent: number;
  lastSentAt: string | null;
}
const TEXT: Record<Kind, { title: string; what: string; icon: typeof Cake }> = {
  BIRTHDAY: { title: 'Birthday email', what: "On each customer's birthday (from 9 in the morning), once a year.", icon: Cake },
  WIN_BACK: { title: 'Win-back email', what: 'To regulars (2 or more bills) who have not bought for a while, once each time they go quiet.', icon: HeartHandshake },
};
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Birthday and win-back emails that run by themselves once a day, only to customers who agreed. */
export function AutomationsPanel({ tenantId, onError }: { tenantId: string; onError: (e: string) => void }) {
  const [rows, setRows] = useState<Automation[] | null>(null);
  const [edit, setEdit] = useState<Automation | null>(null);
  const load = useCallback(() => {
    dfApi<Automation[]>('get', '/campaigns/automations', tenantId)
      .then(setRows)
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, onError]);
  useEffect(load, [load]);
  const save = async (a: Automation) => {
    try {
      await dfApi('put', `/campaigns/automations/${a.kind}`, tenantId, { active: a.active, subject: a.subject, body: a.body, inactiveDays: a.inactiveDays });
      setEdit(null);
      load();
    } catch (e) {
      onError(errText(e));
    }
  };
  return (
    <Panel title="Automatic emails" description="They run once a day by themselves. Each day's emails show in the campaign list, marked Automatic." flush>
      <table className="ui-table" data-testid="automations">
        <tbody>
          {rows?.map((a) => {
            const Icon = TEXT[a.kind].icon;
            return (
              <tr key={a.kind}>
                <td>
                  <Icon size={16} /> <strong>{TEXT[a.kind].title}</strong>
                  <div className="muted">
                    {TEXT[a.kind].what}
                    {a.kind === 'WIN_BACK' && ` After ${a.inactiveDays} days.`}
                  </div>
                </td>
                <td>{a.active ? <Badge tone="success">On</Badge> : <Badge>Off</Badge>}</td>
                <td className="num">{a.sent} sent</td>
                <td className="num">
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => setEdit(a)}>
                    Set up
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <Drawer
        open={!!edit}
        title={edit ? TEXT[edit.kind].title : ''}
        description={edit ? TEXT[edit.kind].what : undefined}
        onClose={() => setEdit(null)}
        footer={
          <button type="button" className="btn btn-primary" disabled={!edit?.subject.trim() || !edit.body.trim()} onClick={() => edit && void save(edit)}>
            Save
          </button>
        }
      >
        {edit && (
          <>
            <Field label="Switched on">
              <select aria-label="Switched on" value={edit.active ? 'yes' : 'no'} onChange={(e) => setEdit({ ...edit, active: e.target.value === 'yes' })}>
                <option value="no">Off</option>
                <option value="yes">On</option>
              </select>
            </Field>
            {edit.kind === 'WIN_BACK' && (
              <Field label="No purchase for (days)" hint="14 to 365">
                <input aria-label="Days" type="number" min={14} max={365} value={edit.inactiveDays} onChange={(e) => setEdit({ ...edit, inactiveDays: Number(e.target.value) })} />
              </Field>
            )}
            <Field label="Subject" wide>
              <input aria-label="Subject" maxLength={150} value={edit.subject} onChange={(e) => setEdit({ ...edit, subject: e.target.value })} />
            </Field>
            <Field label="Message" hint="{name} becomes the customer's first name." wide>
              <textarea aria-label="Message" rows={6} maxLength={4000} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
            </Field>
          </>
        )}
      </Drawer>
    </Panel>
  );
}

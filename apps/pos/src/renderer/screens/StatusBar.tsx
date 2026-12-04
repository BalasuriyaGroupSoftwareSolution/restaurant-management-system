import type { PosState } from '../../shared/ipc-contract';

/** Top bar: which till, online or offline, and how long it may still sell offline. */
export function StatusBar({ state }: { state: PosState }) {
  return (
    <header className="flex items-center gap-6 bg-slate-900 px-6 py-3 text-white">
      <span className="font-bold">DineFlow POS</span>
      <span>Till {state.terminal?.terminalCode}</span>
      <span className={state.online ? 'text-emerald-400' : 'text-amber-400'}>{state.online ? '● Online' : '● Offline'}</span>
      {state.hoursUntilLock !== null && state.hoursUntilLock < 24 && (
        <span className="text-amber-300">Connect within {Math.floor(state.hoursUntilLock)} h or selling stops</span>
      )}
      <span data-testid="outbox" className={state.outbox.pending ? 'text-amber-300' : 'opacity-70'}>
        {state.outbox.pending ? `${state.outbox.pending} changes waiting to upload` : 'All orders uploaded'}
      </span>
      {state.outbox.rejected > 0 && <span className="rounded bg-red-600 px-2">{state.outbox.rejected} refused by the cloud: tell a manager</span>}
      <span className="ml-auto text-sm opacity-70">v{state.appVersion}</span>
    </header>
  );
}

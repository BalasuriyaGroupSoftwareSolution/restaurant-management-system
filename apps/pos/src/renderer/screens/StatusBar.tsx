import { AlertTriangle, CloudUpload, Download, Wifi, WifiOff } from 'lucide-react';
import type { PosState } from '../../shared/ipc-contract';
import { Logo, cn } from '../ui';

/** Status pills: online or offline, uploads waiting, and how long the till may still sell offline. */
export function StatusPills({ state }: { state: PosState }) {
  return (
    <>
      <span className={cn('df-pill', state.online ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800')}>
        {state.online ? <Wifi size={14} /> : <WifiOff size={14} />}
        {state.online ? 'Online' : 'Offline'}
      </span>
      {state.hoursUntilLock !== null && state.hoursUntilLock < 24 && (
        <span className="df-pill bg-amber-100 text-amber-900">
          <AlertTriangle size={14} />
          Connect within {Math.floor(state.hoursUntilLock)} h or selling stops
        </span>
      )}
      <span data-testid="outbox" className={cn('df-pill', state.outbox.pending ? 'bg-amber-50 text-amber-800' : 'bg-gray-100 text-gray-600')}>
        <CloudUpload size={14} />
        {state.outbox.pending ? `${state.outbox.pending} changes waiting to upload` : 'All orders uploaded'}
      </span>
      {state.outbox.rejected > 0 && <span className="df-pill bg-red-600 text-white">{state.outbox.rejected} refused by the cloud: tell a manager</span>}
      {state.update.status === 'READY' && state.update.availableVersion && (
        <span className="df-pill bg-blue-100 text-blue-900">
          <Download size={14} />
          Update v{state.update.availableVersion} ready
        </span>
      )}
    </>
  );
}

/** Top bar for screens without the sidebar (sign-in, disabled till). */
export function StatusBar({ state }: { state: PosState }) {
  return (
    <header className="flex h-16 shrink-0 items-center gap-4 bg-ink px-6 text-white">
      <Logo sub={state.terminal ? `Till ${state.terminal.terminalCode}` : undefined} />
      <div className="ml-auto flex items-center gap-2">
        <StatusPills state={state} />
        <span className="text-xs text-gray-400">v{state.appVersion}</span>
      </div>
    </header>
  );
}

import type { PosState } from '../../shared/ipc-contract';
import { StatusBar } from './StatusBar';

/** The cloud disabled this till (replaced or reported lost). It never sells again; its data is kept. */
export function BlockedScreen({ state }: { state: PosState }) {
  return (
    <div className="flex h-screen flex-col">
      <StatusBar state={state} />
      <main className="mx-auto mt-24 max-w-lg rounded-xl bg-white p-8 text-center shadow">
        <h1 className="mb-4 text-2xl font-bold text-red-700">This till has been disabled</h1>
        <p className="text-slate-700">
          A manager disabled it in the DineFlow dashboard. It cannot sell. Orders stored on it are kept safely and can be
          recovered by DineFlow support. To use this PC again, a manager creates a new terminal and pairs it.
        </p>
      </main>
    </div>
  );
}

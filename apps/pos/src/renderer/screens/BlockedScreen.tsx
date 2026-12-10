import type { PosState } from '../../shared/ipc-contract';
import { StatusBar } from './StatusBar';
import { CenterCard } from '../ui';

/** The cloud disabled this till (replaced or reported lost). It never sells again; its data is kept. */
export function BlockedScreen({ state }: { state: PosState }) {
  return (
    <div className="flex h-screen flex-col bg-canvas">
      <StatusBar state={state} />
      <CenterCard width="max-w-lg text-center">
        <h1 className="mb-4 text-2xl font-bold text-red-700">This till has been disabled</h1>
        <p className="text-gray-700">
          A manager disabled it in the DineFlow dashboard. It cannot sell. Orders stored on it are kept safely and can be
          recovered by DineFlow support. To use this PC again, a manager creates a new terminal and pairs it.
        </p>
      </CenterCard>
    </div>
  );
}

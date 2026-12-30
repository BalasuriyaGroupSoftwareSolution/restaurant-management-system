import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../../../pos/src/renderer/App';
import { usePos } from '../../../pos/src/renderer/store';
import '../../../pos/src/preload/preload';
import { printPage } from './print';
import { joinTill, startTill } from './till-link';
import { checkForUpdate, registerOffline, startUpdate } from './website-update';
import { StartProblem } from './screens/StartProblem';
import { keepKeyboardAway } from './touch-keyboard';
import './till.css';

keepKeyboardAway();

const root = createRoot(document.getElementById('root')!);
const show = (screen: ReactNode) => root.render(<StrictMode>{screen}</StrictMode>);

/** One till per browser: two would write over each other's sales. Held until this page closes. */
function onlyTill(): Promise<boolean> {
  if (!navigator.locks) return Promise.resolve(true);
  return new Promise((resolve) => {
    void navigator.locks.request('dineflow-till', { ifAvailable: true }, (lock) => {
      resolve(!!lock);
      return lock ? new Promise(() => undefined) : undefined;
    });
  });
}

async function start(): Promise<void> {
  void registerOffline().catch((e: unknown) => console.error('This till will not open without internet yet.', e));
  if (window.location.hash === '#kitchen') {
    joinTill();
    return show(<App />);
  }
  // A reload can overlap the page it replaces for a moment.
  if (!(await onlyTill()) && !(await new Promise<boolean>((r) => setTimeout(() => void onlyTill().then(r), 1_500)))) {
    return show(<StartProblem title="The till is already open" text="It is open in another tab or window of this browser. Use that one, or close it and try again." />);
  }
  try {
    await startTill(__TILL_VERSION__, {
      changed: () => void usePos.getState().refresh(),
      ask: (a) => (a.what === 'print' ? printPage(a.html) : a.what === 'check-update' ? checkForUpdate() : startUpdate()),
    });
  } catch (error) {
    return show(<StartProblem title="The till could not start" text={error instanceof Error ? error.message : String(error)} />);
  }
  // Ask the browser never to clear this till's saved sales to make room.
  void navigator.storage?.persist?.();
  show(<App />);
}

void start();

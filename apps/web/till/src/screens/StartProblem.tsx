import { CenterCard, Logo, Notice } from '../../../../pos/src/renderer/ui';

export function StartProblem({ title, text }: { title: string; text: string }) {
  return (
    <div className="min-h-screen bg-canvas p-4">
      <CenterCard>
        <Logo dark={false} />
        <h1 className="mt-6 mb-2 text-2xl font-bold">{title}</h1>
        <Notice tone="red" alert>
          {text}
        </Notice>
        <button type="button" className="df-btn df-btn-primary mt-4 w-full" onClick={() => window.location.reload()}>
          Try again
        </button>
      </CenterCard>
    </div>
  );
}

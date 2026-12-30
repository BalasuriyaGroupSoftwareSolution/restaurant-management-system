/** A short two-note bell for new orders. Made here, so there is no sound file to download. */
let audio: AudioContext | null = null;

/** Browsers keep a page silent until it is touched once; after that the bell works. */
const wake = () => void audio?.resume().catch(() => undefined);

export function chime(): void {
  try {
    if (!audio) {
      audio = new AudioContext();
      window.addEventListener('pointerdown', wake);
    }
    if (audio.state !== 'running') return wake();
    const start = audio.currentTime;
    for (const [at, pitch] of [
      [0, 880],
      [0.18, 1175],
    ] as const) {
      const tone = audio.createOscillator();
      const level = audio.createGain();
      tone.frequency.value = pitch;
      level.gain.setValueAtTime(0.0001, start + at);
      level.gain.exponentialRampToValueAtTime(0.5, start + at + 0.02);
      level.gain.exponentialRampToValueAtTime(0.0001, start + at + 0.5);
      tone.connect(level).connect(audio.destination);
      tone.start(start + at);
      tone.stop(start + at + 0.55);
    }
  } catch {
    // No sound on this device; the order is still on the screen.
  }
}

/** Rings when something new joins a list that is read again and again. The first reading is silent. */
export function newArrivals(): (ids: string[]) => void {
  let known: Set<string> | null = null;
  return (ids) => {
    if (known && ids.some((id) => !known!.has(id))) chime();
    known = new Set([...(known ?? []), ...ids]);
  };
}

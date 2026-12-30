/**
 * Synthesizes a soft offline bell chime using Web Audio API.
 * Zero external MP3 assets required; safely no-ops when AudioContext is unavailable.
 */
export function playSoftChime(): void {
  if (typeof window === 'undefined') return;
  const AudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [
      { freq: 523.25, delay: 0, gain: 0.14 }, // C5
      { freq: 659.25, delay: 0.18, gain: 0.12 }, // E5
      { freq: 783.99, delay: 0.36, gain: 0.1 }, // G5
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.delay);

      gain.gain.setValueAtTime(0.0001, now + note.delay);
      gain.gain.exponentialRampToValueAtTime(note.gain, now + note.delay + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + note.delay + 1.35);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.delay);
      osc.stop(now + note.delay + 1.4);
    }

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 2200);
  } catch {
    // Ignore autoplay or audio device failures
  }
}

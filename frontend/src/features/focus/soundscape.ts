import type { AmbientScene } from '@/lib/types';

export const AMBIENT_SCENES: readonly AmbientScene[] = [
  'off',
  'brown',
  'pink',
  'rain',
  'cafe',
];

interface ActiveGraph {
  source: AudioBufferSourceNode;
  filter?: BiquadFilterNode;
  gain: GainNode;
}

/**
 * Pure procedural Web Audio API Ambient Soundscape engine (0MB audio assets).
 * Strictly disconnects all audio nodes and suspends/closes AudioContext on stop/dispose.
 */
export class AmbientSoundscapeController {
  private ctx: AudioContext | null = null;
  private graph: ActiveGraph | null = null;
  private scene: AmbientScene = 'off';
  private volume = 0.4;
  private stopTimer: number | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx) return this.ctx;
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      this.ctx = new AudioCtx();
      return this.ctx;
    } catch {
      return null;
    }
  }

  private clearStopTimer(): void {
    if (this.stopTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
  }

  private buildNoiseBuffer(ctx: AudioContext, scene: AmbientScene): AudioBuffer {
    const sampleRate = ctx.sampleRate || 44100;
    const length = sampleRate * 2;
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);

    if (scene === 'brown' || scene === 'cafe') {
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = data[i];
        data[i] *= scene === 'cafe' ? 2.6 : 3.2;
      }
    } else {
      // Pink / rain base (Paul Kellet's refined filter)
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
        b6 = white * 0.115926;
      }
    }
    return buffer;
  }

  private teardownGraph(): void {
    if (!this.graph) return;
    const g = this.graph;
    this.graph = null;
    try {
      g.source.stop();
    } catch {
      // already stopped
    }
    try {
      g.source.disconnect();
    } catch {
      // ignore
    }
    try {
      g.filter?.disconnect();
    } catch {
      // ignore
    }
    try {
      g.gain.disconnect();
    } catch {
      // ignore
    }
  }

  public getScene(): AmbientScene {
    return this.scene;
  }

  public getVolumePercent(): number {
    return Math.round(this.volume * 100);
  }

  public setVolume(volumePercent: number): void {
    const clamped = Math.min(100, Math.max(0, volumePercent)) / 100;
    this.volume = clamped;
    if (this.graph && this.ctx) {
      try {
        const now = this.ctx.currentTime;
        this.graph.gain.gain.cancelScheduledValues(now);
        this.graph.gain.gain.setTargetAtTime(Math.max(0.0001, clamped * 0.35), now, 0.08);
      } catch {
        // ignore mock/closed context edge cases
      }
    }
  }

  public play(scene: AmbientScene, volumePercent?: number): void {
    this.clearStopTimer();
    if (volumePercent !== undefined) {
      this.volume = Math.min(100, Math.max(0, volumePercent)) / 100;
    }
    this.scene = scene;
    if (scene === 'off') {
      this.stop(true);
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) return;
    this.teardownGraph();

    try {
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        void ctx.resume().catch(() => {});
      }
      const source = ctx.createBufferSource();
      source.buffer = this.buildNoiseBuffer(ctx, scene);
      source.loop = true;

      const gain = ctx.createGain();
      const now = ctx.currentTime;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(Math.max(0.0001, this.volume * 0.35), now + 0.8);

      let filter: BiquadFilterNode | undefined;
      if (scene === 'rain' || scene === 'cafe' || scene === 'brown') {
        filter = ctx.createBiquadFilter();
        filter.type = scene === 'rain' ? 'bandpass' : 'lowpass';
        filter.frequency.value = scene === 'rain' ? 1400 : scene === 'cafe' ? 680 : 380;
        if (scene === 'rain' && filter.Q) {
          filter.Q.value = 0.65;
        }
        source.connect(filter);
        filter.connect(gain);
      } else {
        source.connect(gain);
      }

      gain.connect(ctx.destination);
      source.start();
      this.graph = { source, filter, gain };
    } catch {
      this.teardownGraph();
    }
  }

  public fadeOutAndSuspend(durationMs = 600): void {
    this.clearStopTimer();
    if (!this.graph || !this.ctx) {
      void this.suspendOrClose(false);
      return;
    }
    try {
      const now = this.ctx.currentTime;
      this.graph.gain.gain.cancelScheduledValues(now);
      this.graph.gain.gain.setTargetAtTime(0.0001, now, Math.max(0.05, durationMs / 3000));
    } catch {
      // ignore
    }
    if (typeof window !== 'undefined') {
      this.stopTimer = window.setTimeout(() => {
        this.stopTimer = null;
        this.teardownGraph();
        void this.suspendOrClose(false);
      }, durationMs);
    } else {
      this.teardownGraph();
      void this.suspendOrClose(false);
    }
  }

  private async suspendOrClose(close: boolean): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) return;
    if (close) {
      this.ctx = null;
      try {
        if (typeof ctx.close === 'function') await ctx.close();
      } catch {
        // ignore
      }
    } else {
      try {
        if (ctx.state === 'running' && typeof ctx.suspend === 'function') {
          await ctx.suspend();
        }
      } catch {
        // ignore
      }
    }
  }

  public stop(closeContext = false): void {
    this.clearStopTimer();
    this.teardownGraph();
    this.scene = 'off';
    void this.suspendOrClose(closeContext);
  }

  public dispose(): void {
    this.stop(true);
  }
}

export const sharedSoundscape = new AmbientSoundscapeController();

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    sharedSoundscape.dispose();
  });
}

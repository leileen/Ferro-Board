import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AmbientSoundscapeController } from '@/features/focus/soundscape';

class MockAudioNode {
  disconnect = vi.fn();
  connect = vi.fn();
}

class MockGainNode extends MockAudioNode {
  gain = {
    value: 0,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  };
}

class MockFilterNode extends MockAudioNode {
  type = 'lowpass';
  frequency = { value: 400 };
  Q = { value: 1 };
}

class MockSourceNode extends MockAudioNode {
  buffer: unknown = null;
  loop = false;
  start = vi.fn();
  stop = vi.fn();
}

let createdContexts: MockAudioContext[] = [];
let createdSources: MockSourceNode[] = [];
let createdGains: MockGainNode[] = [];

class MockAudioContext {
  sampleRate = 44100;
  currentTime = 0;
  state: AudioContextState = 'running';
  destination = {};
  createBuffer = vi.fn((_c: number, len: number, _sr: number) => ({
    getChannelData: () => new Float32Array(len),
  }));
  createBufferSource = vi.fn(() => {
    const s = new MockSourceNode();
    createdSources.push(s);
    return s;
  });
  createGain = vi.fn(() => {
    const g = new MockGainNode();
    createdGains.push(g);
    return g;
  });
  createBiquadFilter = vi.fn(() => new MockFilterNode());
  suspend = vi.fn(async () => {
    this.state = 'suspended';
  });
  resume = vi.fn(async () => {
    this.state = 'running';
  });
  close = vi.fn(async () => {
    this.state = 'closed';
  });
  constructor() {
    createdContexts.push(this);
  }
}

describe('v1.1.0 Stage 5: Web Audio API Ambient Soundscape cleanup', () => {
  beforeEach(() => {
    createdContexts = [];
    createdSources = [];
    createdGains = [];
    vi.stubGlobal('window', {
      AudioContext: MockAudioContext,
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      addEventListener: vi.fn(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('starts all 4 procedural scenes and disconnects + closes cleanly on dispose', async () => {
    const ctrl = new AmbientSoundscapeController();
    for (const scene of ['brown', 'pink', 'rain', 'cafe'] as const) {
      ctrl.play(scene, 55);
      expect(ctrl.getScene()).toBe(scene);
      expect(ctrl.getVolumePercent()).toBe(55);
    }
    expect(createdContexts).toHaveLength(1);
    expect(createdSources).toHaveLength(4);

    // Previous 3 sources must have been stopped & disconnected when switching
    for (let i = 0; i < 3; i++) {
      expect(createdSources[i].stop).toHaveBeenCalled();
      expect(createdSources[i].disconnect).toHaveBeenCalled();
    }

    ctrl.dispose();
    expect(ctrl.getScene()).toBe('off');
    expect(createdSources[3].stop).toHaveBeenCalled();
    expect(createdSources[3].disconnect).toHaveBeenCalled();
    expect(createdGains[3].disconnect).toHaveBeenCalled();
    expect(createdContexts[0].close).toHaveBeenCalledTimes(1);
  });
});

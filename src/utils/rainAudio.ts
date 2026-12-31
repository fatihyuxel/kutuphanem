// Web Audio API ile üretilen yumuşak yağmur sesi.
// Harici ses dosyası yoktur. Tüm gürültü tamponları çalışma anında üretilir.

export const RAIN_FADE_SECONDS = 0.9;
const VOLUME_RAMP_SECONDS = 0.15;
const NOISE_BUFFER_SECONDS = 6;
const CROSSFADE_SECONDS = 0.35;
const DROP_DELAY_MIN_MS = 170;
const DROP_DELAY_MAX_MS = 430;

type NoiseKind = 'pink' | 'brown';

interface AudioGraph {
  master: GainNode;
  sources: AudioScheduledSourceNode[];
  nodes: AudioNode[];
}

interface NoiseBuffers {
  pink: AudioBuffer;
  pinkShimmer: AudioBuffer;
  brown: AudioBuffer;
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** Durumsuz pembe gürültü üreteci. Paul Kellet filtresi kullanır. */
function createPinkGenerator(): () => number {
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  return () => {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    const pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
    b6 = white * 0.115926;
    return pink * 0.24;
  };
}

/** Durumsuz kahverengi gürültü üreteci. Alçak frekanslı yağmur gövdesi verir. */
function createBrownGenerator(): () => number {
  let last = 0;
  return () => {
    const white = Math.random() * 2 - 1;
    last = (last + 0.02 * white) / 1.02;
    return last * 3.1;
  };
}

/**
 * Çift kanallı, dikişsiz döngülü gürültü tamponu üretir.
 * Başlangıç ve bitiş arasında kısa çapraz geçiş yapılır. Böylece döngü tıklamaz.
 */
export function createNoiseBuffer(
  context: BaseAudioContext,
  kind: NoiseKind,
  seconds = NOISE_BUFFER_SECONDS,
): AudioBuffer {
  const sampleRate = context.sampleRate;
  const frames = Math.max(1, Math.floor(sampleRate * seconds));
  const crossfadeFrames = Math.min(frames - 1, Math.floor(sampleRate * CROSSFADE_SECONDS));
  const buffer = context.createBuffer(2, frames, sampleRate);

  for (let channel = 0; channel < 2; channel += 1) {
    const next = kind === 'pink' ? createPinkGenerator() : createBrownGenerator();
    const raw = new Float32Array(frames + crossfadeFrames);
    for (let index = 0; index < raw.length; index += 1) {
      raw[index] = next();
    }

    const output = buffer.getChannelData(channel);
    for (let index = 0; index < frames; index += 1) {
      if (index < crossfadeFrames) {
        const blend = index / crossfadeFrames;
        output[index] = raw[index]! * blend + raw[frames + index]! * (1 - blend);
      } else {
        output[index] = raw[index]!;
      }
    }
  }

  return buffer;
}

/** Web Audio desteğinin tarayıcıda olup olmadığını bildirir. */
export function isRainAudioSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const legacyWindow = window as Window & { webkitAudioContext?: typeof AudioContext };
  return typeof window.AudioContext === 'function' || typeof legacyWindow.webkitAudioContext === 'function';
}

export class RainSoundEngine {
  private ctx: AudioContext | null = null;
  private graph: AudioGraph | null = null;
  private buffers: NoiseBuffers | null = null;
  private volume: number;
  private playing = false;
  private disposed = false;
  private dropTimer: ReturnType<typeof setTimeout> | null = null;
  private teardownTimer: ReturnType<typeof setTimeout> | null = null;
  private sessionToken = 0;

  constructor(initialVolume = 0.45) {
    this.volume = clampVolume(initialVolume);
  }

  /** AudioContext yalnızca ilk start çağrısında ve kullanıcı hareketiyle oluşturulur. */
  private ensureContext(): AudioContext {
    if (this.ctx) return this.ctx;
    if (typeof window === 'undefined') {
      throw new Error('Ses bu ortamda desteklenmiyor.');
    }
    const legacyWindow = window as Window & { webkitAudioContext?: typeof AudioContext };
    const AudioContextConstructor = window.AudioContext ?? legacyWindow.webkitAudioContext;
    if (typeof AudioContextConstructor !== 'function') {
      throw new Error('Web Audio bu tarayıcıda desteklenmiyor.');
    }
    const context = new AudioContextConstructor({ latencyHint: 'playback' });
    this.ctx = context;
    return context;
  }

  private ensureBuffers(context: AudioContext): NoiseBuffers {
    if (this.buffers) return this.buffers;
    this.buffers = {
      pink: createNoiseBuffer(context, 'pink'),
      pinkShimmer: createNoiseBuffer(context, 'pink'),
      brown: createNoiseBuffer(context, 'brown'),
    };
    return this.buffers;
  }

  private buildGraph(context: AudioContext): AudioGraph {
    const buffers = this.ensureBuffers(context);
    const master = context.createGain();
    master.gain.value = 0;
    master.connect(context.destination);

    const sources: AudioScheduledSourceNode[] = [];
    const nodes: AudioNode[] = [master];
    const startAt = context.currentTime + 0.03;

    // 1. Katman: alçak geçiren süzgeçten geçen yumuşak, sabit yağmur yatağı.
    const bedSource = context.createBufferSource();
    bedSource.buffer = buffers.pink;
    bedSource.loop = true;
    const bedFilter = context.createBiquadFilter();
    bedFilter.type = 'lowpass';
    bedFilter.frequency.value = 1100;
    bedFilter.Q.value = 0.3;
    const bedGain = context.createGain();
    bedGain.gain.value = 0.55;
    bedSource.connect(bedFilter);
    bedFilter.connect(bedGain);
    bedGain.connect(master);
    bedSource.start(startAt, 0.2);
    sources.push(bedSource);
    nodes.push(bedSource, bedFilter, bedGain);

    // 2. Katman: çatı ve pencere camındaki hafif tıslama. Bant geçiren süzgeç ve yavaş LFO.
    const shimmerSource = context.createBufferSource();
    shimmerSource.buffer = buffers.pinkShimmer;
    shimmerSource.loop = true;
    const shimmerFilter = context.createBiquadFilter();
    shimmerFilter.type = 'bandpass';
    shimmerFilter.frequency.value = 2300;
    shimmerFilter.Q.value = 0.65;
    const shimmerGain = context.createGain();
    shimmerGain.gain.value = 0.16;

    const lfo = context.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.06;
    const lfoDepth = context.createGain();
    lfoDepth.gain.value = 0.03;
    lfo.connect(lfoDepth);
    lfoDepth.connect(shimmerGain.gain);

    shimmerSource.connect(shimmerFilter);
    shimmerFilter.connect(shimmerGain);
    shimmerGain.connect(master);
    shimmerSource.start(startAt, 1.35);
    lfo.start(startAt);
    sources.push(shimmerSource, lfo);
    nodes.push(shimmerSource, shimmerFilter, shimmerGain, lfo, lfoDepth);

    // 3. Katman: kahverengi gürültünün alçak gövdesi. Sese dolgunluk verir.
    const bodySource = context.createBufferSource();
    bodySource.buffer = buffers.brown;
    bodySource.loop = true;
    const bodyFilter = context.createBiquadFilter();
    bodyFilter.type = 'lowpass';
    bodyFilter.frequency.value = 260;
    bodyFilter.Q.value = 0.4;
    const bodyGain = context.createGain();
    bodyGain.gain.value = 0.28;
    bodySource.connect(bodyFilter);
    bodyFilter.connect(bodyGain);
    bodyGain.connect(master);
    bodySource.start(startAt, 0.5);
    sources.push(bodySource);
    nodes.push(bodySource, bodyFilter, bodyGain);

    return { master, sources, nodes };
  }

  private fadeMasterTo(graph: AudioGraph, target: number, seconds: number): void {
    const context = this.ctx;
    if (!context) return;
    const now = context.currentTime;
    const gain = graph.master.gain;
    const current = gain.value;

    if (typeof gain.cancelAndHoldAtTime === 'function') {
      gain.cancelAndHoldAtTime(now);
    } else {
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(current, now);
    }
    gain.linearRampToValueAtTime(target, now + seconds);
  }

  private teardownGraph(): void {
    const graph = this.graph;
    this.graph = null;
    if (!graph) return;
    for (const source of graph.sources) {
      try {
        source.stop();
      } catch {
        // Kaynak zaten durmuş olabilir.
      }
    }
    for (const node of graph.nodes) {
      try {
        node.disconnect();
      } catch {
        // Bağlantı zaten kaldırılmış olabilir.
      }
    }
  }

  private clearDropTimer(): void {
    if (this.dropTimer !== null) {
      clearTimeout(this.dropTimer);
      this.dropTimer = null;
    }
  }

  private clearTeardownTimer(): void {
    if (this.teardownTimer !== null) {
      clearTimeout(this.teardownTimer);
      this.teardownTimer = null;
    }
  }

  private triggerDrop(): void {
    const context = this.ctx;
    const graph = this.graph;
    if (!context || !graph || context.state !== 'running') return;

    const now = context.currentTime + 0.015;
    const baseFrequency = 520 + Math.random() * 980;
    const duration = 0.07 + Math.random() * 0.13;
    const peak = 0.02 + Math.random() * 0.032;

    const oscillator = context.createOscillator();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(baseFrequency, now);
    oscillator.frequency.exponentialRampToValueAtTime(
      baseFrequency * (0.62 + Math.random() * 0.18),
      now + duration,
    );

    const dropGain = context.createGain();
    dropGain.gain.setValueAtTime(0.0001, now);
    dropGain.gain.exponentialRampToValueAtTime(peak, now + 0.008);
    dropGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    oscillator.connect(dropGain);
    dropGain.connect(graph.master);
    oscillator.start(now);
    oscillator.stop(now + duration + 0.03);

    oscillator.addEventListener('ended', () => {
      try {
        oscillator.disconnect();
        dropGain.disconnect();
      } catch {
        // Düğüm zaten ayrılmış olabilir.
      }
    });
  }

  private scheduleNextDrop(): void {
    this.clearDropTimer();
    if (!this.playing || this.disposed) return;

    const delay = DROP_DELAY_MIN_MS + Math.random() * (DROP_DELAY_MAX_MS - DROP_DELAY_MIN_MS);
    this.dropTimer = setTimeout(() => {
      this.dropTimer = null;
      if (!this.playing || this.disposed) return;
      this.triggerDrop();
      this.scheduleNextDrop();
    }, delay);
  }

  /** Sesi 0.9 saniyede açarak başlatır. Tarayıcı askıya almışsa bağlamı geri yükler. */
  async start(): Promise<void> {
    if (this.disposed || this.playing) return;
    const context = this.ensureContext();
    this.playing = true;
    const token = ++this.sessionToken;

    try {
      if (context.state === 'suspended') {
        await context.resume();
      }
      if (this.disposed || !this.playing || token !== this.sessionToken) return;

      this.clearTeardownTimer();
      if (!this.graph) {
        this.graph = this.buildGraph(context);
      }
      this.fadeMasterTo(this.graph, this.volume, RAIN_FADE_SECONDS);
      this.scheduleNextDrop();
    } catch (error) {
      if (token === this.sessionToken) this.playing = false;
      throw error;
    }
  }

  /** Sesi 0.9 saniyede kısar ve grafiği fade sonunda kaldırır. */
  stop(): void {
    if (this.disposed) return;
    this.playing = false;
    this.sessionToken += 1;
    this.clearDropTimer();

    const graph = this.graph;
    const context = this.ctx;
    if (!graph || !context) return;

    this.fadeMasterTo(graph, 0, RAIN_FADE_SECONDS);
    this.clearTeardownTimer();
    this.teardownTimer = setTimeout(() => {
      this.teardownTimer = null;
      if (!this.playing) this.teardownGraph();
    }, RAIN_FADE_SECONDS * 1000 + 80);
  }

  /** Çalıyorsa durdurur ve false döner. Kapalıysa başlatır ve true döner. */
  toggle(): boolean {
    if (this.disposed || !isRainAudioSupported()) return false;
    if (this.playing) {
      this.stop();
      return false;
    }
    void this.start().catch(() => {
      // Bağlam açılamazsa oynatma durumu start içinde geri alınır.
    });
    return true;
  }

  /** Ses seviyesini 0 ile 1 arasında ayarlar. Açıkken kısa bir rampa kullanır. */
  setVolume(value: number): void {
    this.volume = clampVolume(value);
    if (this.playing && this.graph) {
      this.fadeMasterTo(this.graph, this.volume, VOLUME_RAMP_SECONDS);
    }
  }

  getVolume(): number {
    return this.volume;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  /** Tüm kaynakları, zamanlayıcıları ve AudioContext'i kalıcı olarak kapatır. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.playing = false;
    this.sessionToken += 1;
    this.clearDropTimer();
    this.clearTeardownTimer();
    this.teardownGraph();

    const context = this.ctx;
    this.ctx = null;
    this.buffers = null;
    if (context && context.state !== 'closed') {
      void context.close().catch(() => undefined);
    }
  }
}

/** Uygulama genelinde tek yağmur motoru. AudioContext oluşturmadan güvenle yüklenir. */
export const rainEngine = new RainSoundEngine();

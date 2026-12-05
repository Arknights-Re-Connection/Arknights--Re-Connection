import type { Preferences } from './preferences';
type Cue = 'select' | 'deploy' | 'move' | 'attack' | 'heal' | 'skill' | 'command' | 'retreat' | 'end' | 'discard' | 'closeSkill' | 'error' | 'victory';
/** Locally synthesized game cues. No network media or licensed samples are required. */
class GameAudio {
  private context?: AudioContext;
  private settings?: Preferences;
  private musicTimer?: ReturnType<typeof setInterval>;
  private paused = false;
  private note = 0;
  configure(settings: Preferences) { this.settings = settings; this.updateMusic(); }
  async unlock() {
    if (!this.settings?.sound && !this.settings?.music) return;
    try {
      const wasRunning = this.context?.state === 'running';
      this.context ??= new AudioContext(); if (this.context.state === 'suspended' && !this.paused) await this.context.resume();
      if (!wasRunning) this.updateMusic();
    } catch { /* Silent fallback on unsupported devices. */ }
  }
  pause(value: boolean) {
    this.paused = value;
    if (value && this.context?.state === 'running') void this.context.suspend();
    if (!value && this.context?.state === 'suspended') void this.context.resume().then(() => this.updateMusic()).catch(() => {});
    this.updateMusic();
  }
  play(cue: Cue) {
    if (!this.settings?.sound || this.paused || !this.context || this.context.state !== 'running') return;
    const sounds: Record<Cue, number[]> = { select: [620], deploy: [220, 330, 440], move: [180, 260], attack: [110, 65], heal: [440, 660, 880], skill: [260, 390, 520, 780], command: [320, 480], retreat: [280, 180], end: [330, 440, 550], discard: [200], closeSkill: [220, 165], error: [100, 90], victory: [330, 440, 550, 660, 880] };
    sounds[cue].forEach((frequency, index) => this.tone(frequency, index * .065, cue === 'attack' ? .12 : .18, cue === 'attack' ? 'triangle' : 'sine', .10));
  }
  private tone(frequency: number, delay: number, duration: number, type: OscillatorType, level: number) {
    const context = this.context; if (!context) return;
    const start = context.currentTime + delay;
    const oscillator = context.createOscillator(), gain = context.createGain();
    oscillator.type = type; oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0, start); gain.gain.linearRampToValueAtTime((this.settings?.volume ?? .45) * level, start + .015); gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
    oscillator.connect(gain).connect(context.destination); oscillator.start(start); oscillator.stop(start + duration + .02);
  }
  private updateMusic() {
    if (this.musicTimer) { clearInterval(this.musicTimer); this.musicTimer = undefined; }
    if (this.paused || !this.settings?.music || !this.context || this.context.state !== 'running') return;
    const play = () => { const notes = [130.81, 164.81, 196, 164.81, 110, 146.83, 196, 146.83]; const frequency = notes[this.note++ % notes.length]; this.tone(frequency, 0, 2.5, 'sine', .08); this.tone(frequency * 2, .25, 2, 'sine', .025); };
    play(); this.musicTimer = setInterval(play, 1900);
  }
}
export const gameAudio = new GameAudio();

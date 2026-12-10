/**
 * audio.js
 * Procedural Web Audio API soundscape (muted by default):
 * - Cozy celesta / music-box Christmas melody ("We Wish You a Merry Christmas" & "Jingle Bells")
 * - Optional local MP3 playback routed through the same AudioContext
 * - Crystalline chimes on ornament snap & star reveal
 * - Warm dreamy synth shimmer pad during Bloom
 * - MediaStreamDestination output for clean Canvas + Audio video recording
 */
(function (global) {
  'use strict';

  const CHIME_NOTES = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66]; // C5 major pentatonic

  const NOTE_FREQS = {
    C3: 130.81, D3: 146.83, E3: 164.81, F3: 174.61, G3: 196.0, A3: 220.0, B3: 246.94,
    C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0, A4: 440.0, B4: 493.88,
    C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.0,
  };

  // [melodyNote, durationInBeats, optionalHarmonyNote]
  const CHRISTMAS_ARRANGEMENT = [
    // --- We Wish You a Merry Christmas ---
    ['G4', 1, 'C3'],
    ['C5', 1, 'C4'], ['C5', 0.5], ['D5', 0.5], ['C5', 0.5], ['B4', 0.5],
    ['A4', 1, 'F3'], ['A4', 1, 'C4'],
    ['A4', 1],
    ['D5', 1, 'D3'], ['D5', 0.5], ['E5', 0.5], ['D5', 0.5], ['C5', 0.5],
    ['B4', 1, 'G3'], ['G4', 1, 'D4'],
    ['G4', 1],
    ['E5', 1, 'E3'], ['E5', 0.5], ['F5', 0.5], ['E5', 0.5], ['D5', 0.5],
    ['C5', 1, 'A3'], ['A4', 1, 'E4'],
    ['G4', 0.5], ['G4', 0.5],
    ['A4', 1, 'F3'], ['D5', 1, 'G3'], ['B4', 1, 'G3'],
    ['C5', 2, 'C3'],
    [null, 1.5],

    // --- Jingle Bells ---
    ['E5', 1, 'C3'], ['E5', 1, 'G3'], ['E5', 2, 'C4'],
    ['E5', 1, 'C3'], ['E5', 1, 'G3'], ['E5', 2, 'C4'],
    ['E5', 1, 'C3'], ['G5', 1, 'G3'], ['C5', 1.5, 'C4'], ['D5', 0.5],
    ['E5', 4, 'C3'],

    ['F5', 1, 'F3'], ['F5', 1, 'C4'], ['F5', 1.5, 'F3'], ['F5', 0.5],
    ['F5', 1, 'C3'], ['E5', 1, 'G3'], ['E5', 1, 'C4'], ['E5', 0.5], ['E5', 0.5],
    ['E5', 1, 'D3'], ['D5', 1, 'A3'], ['D5', 1, 'D4'], ['E5', 1],
    ['D5', 2, 'G3'], ['G5', 2, 'G3'],

    ['E5', 1, 'C3'], ['E5', 1, 'G3'], ['E5', 2, 'C4'],
    ['E5', 1, 'C3'], ['E5', 1, 'G3'], ['E5', 2, 'C4'],
    ['E5', 1, 'C3'], ['G5', 1, 'G3'], ['C5', 1.5, 'C4'], ['D5', 0.5],
    ['E5', 4, 'C3'],

    ['F5', 1, 'F3'], ['F5', 1, 'C4'], ['F5', 1.5, 'F3'], ['F5', 0.5],
    ['F5', 1, 'C3'], ['E5', 1, 'G3'], ['E5', 1, 'C4'], ['E5', 0.5], ['E5', 0.5],
    ['G5', 1, 'G3'], ['G5', 1, 'D4'], ['F5', 1, 'G3'], ['D5', 1, 'B3'],
    ['C5', 4, 'C3'],
    [null, 2],
  ];

  const BEAT_SEC = 0.52; // ~115 BPM gentle music-box tempo

  class AmbientAudio {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.mediaDest = null;

      this.bloomGain = null;
      this.bloomFilter = null;
      this.bloomOscs = [];

      this.musicDryGain = null;
      this.musicWetGain = null;
      this.reverbNode = null;

      this.customGain = null;
      this.customAudioEl = null;
      this._customSongUrl = null;
      this.hasCustomSong = false;
      this.customSongName = '';

      this._schedulerTimer = null;
      this._nextNoteTime = 0;
      this._noteIndex = 0;

      this.muted = true;
      this.initialized = false;
    }

    _createReverbImpulse(durationSec = 1.7, decay = 2.6) {
      const rate = this.ctx.sampleRate;
      const length = Math.floor(rate * durationSec);
      const impulse = this.ctx.createBuffer(2, length, rate);
      for (let ch = 0; ch < 2; ch++) {
        const data = impulse.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < length; i++) {
          const t = i / length;
          const env = Math.pow(1 - t, decay);
          const white = Math.random() * 2 - 1;
          lp = lp * 0.72 + white * 0.28; // warm low-passed tail
          data[i] = lp * env;
        }
      }
      return impulse;
    }

    _ensureInit() {
      if (this.initialized) return;
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0;
      this.masterGain.connect(this.ctx.destination);

      if (typeof this.ctx.createMediaStreamDestination === 'function') {
        this.mediaDest = this.ctx.createMediaStreamDestination();
        this.masterGain.connect(this.mediaDest);
      }

      // Music-box dry/wet reverb bus
      this.musicDryGain = this.ctx.createGain();
      this.musicDryGain.gain.value = 0.85;
      this.musicDryGain.connect(this.masterGain);

      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = this._createReverbImpulse(1.7, 2.6);

      this.musicWetGain = this.ctx.createGain();
      this.musicWetGain.gain.value = 0.42;
      this.reverbNode.connect(this.musicWetGain);
      this.musicWetGain.connect(this.masterGain);

      // Custom MP3 gain node
      this.customGain = this.ctx.createGain();
      this.customGain.gain.value = 0.85;
      this.customGain.connect(this.masterGain);

      // Warm dreamy bloom pad (Cmaj9)
      this.bloomFilter = this.ctx.createBiquadFilter();
      this.bloomFilter.type = 'lowpass';
      this.bloomFilter.frequency.value = 600;
      this.bloomFilter.Q.value = 1.2;

      this.bloomGain = this.ctx.createGain();
      this.bloomGain.gain.value = 0;

      this.bloomFilter.connect(this.bloomGain);
      this.bloomGain.connect(this.masterGain);

      const padFreqs = [130.81, 196.0, 246.94, 293.66, 329.63]; // C3, G3, B3, D4, E4
      padFreqs.forEach((freq, idx) => {
        const osc = this.ctx.createOscillator();
        osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.value = freq;
        osc.detune.value = (idx - 2) * 4;

        const oscGain = this.ctx.createGain();
        oscGain.gain.value = 0.045;
        osc.connect(oscGain);
        oscGain.connect(this.bloomFilter);
        osc.start();
        this.bloomOscs.push(osc);
      });

      this.initialized = true;
    }

    getAudioStream() {
      this._ensureInit();
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.mediaDest ? this.mediaDest.stream : null;
    }

    setMuted(muted) {
      this.muted = muted;
      if (!muted) {
        this._ensureInit();
        if (this.ctx && this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
      }
      if (this.initialized && this.masterGain) {
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.78, now, 0.08);
      }

      if (muted) {
        this._stopMusicScheduler();
        if (this.customAudioEl && !this.customAudioEl.paused) {
          this.customAudioEl.pause();
        }
      } else {
        if (this.hasCustomSong && this.customAudioEl) {
          this.customAudioEl.play().catch(() => {});
        } else {
          this._startMusicScheduler();
        }
      }
    }

    loadCustomSong(file) {
      if (!file) return;
      this._ensureInit();
      if (!this.ctx) return;

      if (this._customSongUrl) {
        URL.revokeObjectURL(this._customSongUrl);
      }
      this._customSongUrl = URL.createObjectURL(file);

      if (!this.customAudioEl) {
        this.customAudioEl = new Audio();
        this.customAudioEl.loop = true;
        this.customAudioEl.crossOrigin = 'anonymous';
        const source = this.ctx.createMediaElementSource(this.customAudioEl);
        source.connect(this.customGain);
      }

      this.customAudioEl.src = this._customSongUrl;
      this.hasCustomSong = true;
      this.customSongName = file.name;
      this._stopMusicScheduler();

      if (this.muted) {
        this.setMuted(false);
      } else {
        if (this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        this.customAudioEl.play().catch(() => {});
      }
    }

    _playMusicBoxNote(freq, startTime, durationSec, isHarmony = false) {
      if (!this.ctx || !this.musicDryGain || !this.reverbNode) return;
      const tail = Math.max(isHarmony ? 1.1 : 0.85, durationSec * 1.45);
      const peak = isHarmony ? 0.036 : 0.095;

      // Fundamental celesta sine
      const osc1 = this.ctx.createOscillator();
      const gain1 = this.ctx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(freq, startTime);

      gain1.gain.setValueAtTime(0.0001, startTime);
      gain1.gain.linearRampToValueAtTime(peak, startTime + 0.008);
      gain1.gain.exponentialRampToValueAtTime(0.0001, startTime + tail);

      osc1.connect(gain1);
      gain1.connect(this.musicDryGain);
      gain1.connect(this.reverbNode);
      osc1.start(startTime);
      osc1.stop(startTime + tail + 0.05);

      // Soft 2nd harmonic
      const osc2 = this.ctx.createOscillator();
      const gain2 = this.ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(freq * 2, startTime);

      gain2.gain.setValueAtTime(0.0001, startTime);
      gain2.gain.linearRampToValueAtTime(peak * 0.24, startTime + 0.006);
      gain2.gain.exponentialRampToValueAtTime(0.0001, startTime + tail * 0.55);

      osc2.connect(gain2);
      gain2.connect(this.musicDryGain);
      gain2.connect(this.reverbNode);
      osc2.start(startTime);
      osc2.stop(startTime + tail * 0.55 + 0.05);

      // Gentle bell-like 3rd partial transient for melody notes
      if (!isHarmony) {
        const osc3 = this.ctx.createOscillator();
        const gain3 = this.ctx.createGain();
        osc3.type = 'sine';
        osc3.frequency.setValueAtTime(freq * 3, startTime);

        gain3.gain.setValueAtTime(0.0001, startTime);
        gain3.gain.linearRampToValueAtTime(peak * 0.08, startTime + 0.004);
        gain3.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.12);

        osc3.connect(gain3);
        gain3.connect(this.musicDryGain);
        osc3.start(startTime);
        osc3.stop(startTime + 0.15);
      }
    }

    _startMusicScheduler() {
      if (!this.ctx || this._schedulerTimer || this.hasCustomSong || this.muted) return;
      this._nextNoteTime = this.ctx.currentTime + 0.08;
      this._schedulerTimer = setInterval(() => this._scheduleNotes(), 90);
      this._scheduleNotes();
    }

    _stopMusicScheduler() {
      if (this._schedulerTimer) {
        clearInterval(this._schedulerTimer);
        this._schedulerTimer = null;
      }
    }

    _scheduleNotes() {
      if (!this.ctx || this.muted || this.hasCustomSong) return;
      const lookahead = this.ctx.currentTime + 0.35;
      while (this._nextNoteTime < lookahead) {
        const [melodyKey, beats, harmonyKey] = CHRISTMAS_ARRANGEMENT[this._noteIndex];
        const durSec = beats * BEAT_SEC;

        if (melodyKey && NOTE_FREQS[melodyKey]) {
          this._playMusicBoxNote(NOTE_FREQS[melodyKey], this._nextNoteTime, durSec, false);
        }
        if (harmonyKey && NOTE_FREQS[harmonyKey]) {
          this._playMusicBoxNote(NOTE_FREQS[harmonyKey], this._nextNoteTime, durSec * 1.4, true);
        }

        this._nextNoteTime += durSec;
        this._noteIndex = (this._noteIndex + 1) % CHRISTMAS_ARRANGEMENT.length;
      }
    }

    playChime(isStar = false) {
      if (this.muted || !this.initialized || !this.ctx) return;
      const now = this.ctx.currentTime;
      const baseFreq = isStar
        ? 1046.5
        : CHIME_NOTES[Math.floor(Math.random() * CHIME_NOTES.length)];

      const freqs = isStar ? [baseFreq, baseFreq * 1.25, baseFreq * 1.5] : [baseFreq, baseFreq * 2];

      freqs.forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();

        osc.type = i === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, now + i * 0.045);

        const peak = isStar ? 0.11 / (i + 1) : 0.09 / (i + 1);
        gain.gain.setValueAtTime(0.0001, now + i * 0.045);
        gain.gain.exponentialRampToValueAtTime(peak, now + i * 0.045 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.045 + (isStar ? 1.8 : 1.15));

        osc.connect(gain);
        gain.connect(this.masterGain);

        osc.start(now + i * 0.045);
        osc.stop(now + i * 0.045 + (isStar ? 1.9 : 1.2));
      });
    }

    updateBloom(bloomIntensity) {
      if (!this.initialized || !this.ctx || !this.bloomGain) return;
      const now = this.ctx.currentTime;
      const targetGain = this.muted ? 0 : bloomIntensity * 0.34;
      const targetFreq = 450 + bloomIntensity * 1450;
      this.bloomGain.gain.setTargetAtTime(targetGain, now, 0.12);
      this.bloomFilter.frequency.setTargetAtTime(targetFreq, now, 0.15);
    }
  }

  global.AmbientAudio = AmbientAudio;
})(window);

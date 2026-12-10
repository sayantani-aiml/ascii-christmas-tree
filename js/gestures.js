/**
 * gestures.js
 * MediaPipe Hands integration, exponential landmark smoothing,
 * and gesture classification (Index Swirl, Pinch, Open Palm, Closed Fist).
 */
(function (global) {
  'use strict';

  const LANDMARK_SMOOTHING = 0.42;
  const SWIRL_CENTER_ALPHA = 0.05;
  const FIST_HOLD_DURATION_MS = 1500;
  const UTILITY_HOLD_DURATION_MS = 350;
  const UTILITY_DECAY_DURATION_MS = 600;
  const UTILITY_COOLDOWN_MS = 1200;
  const MEDIAPIPE_MIN_INTERVAL_MS = 32;

  function dist2D(a, b, aspect) {
    const dx = (a.x - b.x) * aspect;
    const dy = a.y - b.y;
    return Math.hypot(dx, dy);
  }

  function wrapAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  class GestureController {
    constructor(videoEl, callbacks) {
      this.video = videoEl;
      this.callbacks = callbacks || {};
      this.hands = null;
      this.stream = null;
      this.isRunning = false;
      this.isProcessingFrame = false;
      this.paused = false;
      this.viewportWidth = window.innerWidth;
      this.viewportHeight = window.innerHeight;

      // Smoothed state
      this.hasHand = false;
      this.lastHandSeenAt = 0;
      this.smoothedLandmarks = null;
      this.prevIndexPos = null;
      this.handVelocity = { x: 0, y: 0 };

      // Gesture flags
      this.isPinching = false;
      this.isOpenPalm = false;
      this.isPointing = false;
      this.isFist = false;
      this.fingerState = { thumb: false, index: false, middle: false, ring: false, pinky: false };

      // 2-Hand Spread Bloom tracking
      this.hasTwoHands = false;
      this.lastTwoHandsAt = 0;
      this.twoHandBloom = 0; // 0..1
      this.twoHandPosA = { x: 0.4, y: 0.5 };
      this.twoHandPosB = { x: 0.6, y: 0.5 };

      // Swirl tracking
      this.swirlCenter = null;
      this.prevSwirlAngle = null;
      this.swirlEnergy = 0; // instantaneous swirl rate (0..1)

      // Fist reset timer
      this.fistHoldStart = 0;
      this.fistHoldProgress = 0;
      this.fistTriggered = false;

      // Utility gestures (60 FPS real-time charge, smooth decay, 1.2s cooldown)
      this.utilityEnabled = true;
      this.isDraggingOrnament = false;
      this.detectedUtilityPose = null;
      this.utilityPose = null; // 'snapshot' | 'sound' | 'camera' | 'hideUi' | 'record' | null
      this.utilityHoldProgress = 0;
      this.utilityCooldownUntil = 0;
      this.utilityFlashUntil = 0;
      this.utilityFlashPose = null;
      this._lastUtilityUpdateAt = 0;
      this._lastMediaPipeSentAt = 0;

      // Key points in normalized [0..1] mirrored screen space
      this.indexTip = { x: 0.5, y: 0.5 };
      this.thumbTip = { x: 0.5, y: 0.5 };
      this.pinchMid = { x: 0.5, y: 0.5 };
      this.palmCenter = { x: 0.5, y: 0.5 };
      this.middleMcp = { x: 0.5, y: 0.5 };

      this._loop = this._loop.bind(this);
    }

    async init() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Webcam API (getUserMedia) is not supported in this browser.');
      }

      this.callbacks.onStatus && this.callbacks.onStatus('Requesting webcam permission…');

      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: 'user',
        },
        audio: false,
      });

      this.video.srcObject = this.stream;
      await new Promise((resolve) => {
        if (this.video.readyState >= 2) {
          resolve();
        } else {
          this.video.onloadedmetadata = () => resolve();
        }
      });
      await this.video.play();

      this.callbacks.onStatus && this.callbacks.onStatus('Loading MediaPipe Hands model…');

      if (typeof global.Hands !== 'function') {
        throw new Error('MediaPipe Hands failed to load from CDN.');
      }

      this.hands = new global.Hands({
        locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
      });

      this.hands.setOptions({
        maxNumHands: 2,
        modelComplexity: 0,
        minDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });

      this.hands.onResults((results) => this._onResults(results));

      // Warm up one frame so WASM/model finishes initializing before hiding loader
      await this.hands.send({ image: this.video });

      this.isRunning = true;
      requestAnimationFrame(this._loop);
    }

    setViewportSize(w, h) {
      if (w > 0 && h > 0) {
        this.viewportWidth = w;
        this.viewportHeight = h;
      }
    }

    _mapLandmark(lm) {
      const vw = this.video.videoWidth || 1280;
      const vh = this.video.videoHeight || 720;
      const cw = this.viewportWidth || window.innerWidth || vw;
      const ch = this.viewportHeight || window.innerHeight || vh;

      const scale = Math.max(cw / vw, ch / vh);
      const drawW = vw * scale;
      const drawH = vh * scale;
      const offsetX = (cw - drawW) * 0.5;
      const offsetY = (ch - drawH) * 0.5;

      const mx = 1 - lm.x;
      return {
        x: (offsetX + mx * drawW) / cw,
        y: (offsetY + lm.y * drawH) / ch,
        z: lm.z || 0,
      };
    }

    stop() {
      this.isRunning = false;
      if (this.stream) {
        this.stream.getTracks().forEach((t) => t.stop());
        this.stream = null;
      }
    }

    setPaused(paused) {
      this.paused = !!paused;
      if (this.paused) {
        this.hasHand = false;
        this.hasTwoHands = false;
        this.twoHandBloom = 0;
        this.isPinching = false;
        this.isOpenPalm = false;
        this.isPointing = false;
        this.isFist = false;
        this.swirlEnergy = 0;
        this.fistHoldStart = 0;
        this.fistHoldProgress = 0;
        this.fistTriggered = false;
        this._resetUtilityHold();
      }
    }

    setUtilityEnabled(enabled) {
      this.utilityEnabled = !!enabled;
      if (!this.utilityEnabled) {
        this._resetUtilityHold();
      }
    }

    _resetUtilityHold() {
      this.detectedUtilityPose = null;
      this.utilityPose = null;
      this.utilityHoldProgress = 0;
    }

    updateUtilityHold(now) {
      const dt = this._lastUtilityUpdateAt
        ? Math.min(100, Math.max(0, now - this._lastUtilityUpdateAt))
        : 16.6;
      this._lastUtilityUpdateAt = now;

      if (this.paused || !this.utilityEnabled || !this.hasHand || this.hasTwoHands || this.isDraggingOrnament) {
        this.utilityHoldProgress = Math.max(0, this.utilityHoldProgress - dt / UTILITY_DECAY_DURATION_MS);
        if (this.utilityHoldProgress === 0) {
          this.utilityPose = null;
        }
        return;
      }

      if (now < this.utilityCooldownUntil) {
        this.utilityHoldProgress = 0;
        this.utilityPose = null;
        return;
      }

      if (this.detectedUtilityPose) {
        if (this.detectedUtilityPose !== this.utilityPose) {
          this.utilityPose = this.detectedUtilityPose;
          this.utilityHoldProgress = 0;
        }
        this.utilityHoldProgress = Math.min(
          1,
          this.utilityHoldProgress + dt / UTILITY_HOLD_DURATION_MS
        );
        if (this.utilityHoldProgress >= 1) {
          const firedPose = this.utilityPose;
          this.utilityFlashPose = firedPose;
          this.utilityFlashUntil = now + 220;
          this.utilityCooldownUntil = now + UTILITY_COOLDOWN_MS;
          this.utilityHoldProgress = 0;
          this.utilityPose = null;
          this.callbacks.onUtilityGesture && this.callbacks.onUtilityGesture(firedPose);
        }
      } else if (this.utilityHoldProgress > 0) {
        this.utilityHoldProgress = Math.max(0, this.utilityHoldProgress - dt / UTILITY_DECAY_DURATION_MS);
        if (this.utilityHoldProgress === 0) {
          this.utilityPose = null;
        }
      } else {
        this.utilityPose = null;
      }
    }

    async _loop() {
      if (!this.isRunning) return;
      const now = performance.now();
      if (
        this.video.readyState >= 2 &&
        !this.isProcessingFrame &&
        this.hands &&
        now - this._lastMediaPipeSentAt >= MEDIAPIPE_MIN_INTERVAL_MS
      ) {
        this.isProcessingFrame = true;
        this._lastMediaPipeSentAt = now;
        try {
          await this.hands.send({ image: this.video });
        } catch (err) {
          // Ignore transient frame errors
        } finally {
          this.isProcessingFrame = false;
        }
      }
      requestAnimationFrame(this._loop);
    }

    _onResults(results) {
      if (this.paused) {
        return;
      }
      const now = performance.now();
      const allHands = (results && results.multiHandLandmarks) || [];
      const rawLandmarks = allHands[0];

      // 2-Hand Spread to Bloom
      if (allHands.length >= 2 && allHands[0].length >= 21 && allHands[1].length >= 21) {
        const aspect =
          this.viewportWidth && this.viewportHeight
            ? this.viewportWidth / this.viewportHeight
            : 16 / 9;

        const pA = this._mapLandmark(allHands[0][9]);
        const pB = this._mapLandmark(allHands[1][9]);

        if (!this.hasTwoHands) {
          this.twoHandPosA = pA;
          this.twoHandPosB = pB;
        } else {
          this.twoHandPosA.x += (pA.x - this.twoHandPosA.x) * LANDMARK_SMOOTHING;
          this.twoHandPosA.y += (pA.y - this.twoHandPosA.y) * LANDMARK_SMOOTHING;
          this.twoHandPosB.x += (pB.x - this.twoHandPosB.x) * LANDMARK_SMOOTHING;
          this.twoHandPosB.y += (pB.y - this.twoHandPosB.y) * LANDMARK_SMOOTHING;
        }

        this.hasTwoHands = true;
        this.lastTwoHandsAt = now;

        const spreadDist = dist2D(this.twoHandPosA, this.twoHandPosB, aspect);
        const targetBloom = Math.max(0, Math.min(1, (spreadDist - 0.16) / (0.62 - 0.16)));
        this.twoHandBloom += (targetBloom - this.twoHandBloom) * 0.25;
      } else {
        if (now - this.lastTwoHandsAt > 250) {
          this.hasTwoHands = false;
          this.twoHandBloom *= 0.85;
          if (this.twoHandBloom < 0.01) this.twoHandBloom = 0;
        }
      }

      if (!rawLandmarks || rawLandmarks.length < 21) {
        // Brief grace period before marking hand lost
        if (now - this.lastHandSeenAt > 220) {
          this.hasHand = false;
          this.isPinching = false;
          this.isOpenPalm = false;
          this.isPointing = false;
          this.isFist = false;
          this.fingerState = { thumb: false, index: false, middle: false, ring: false, pinky: false };
          this.swirlEnergy *= 0.8;
          this.fistHoldProgress = Math.max(0, this.fistHoldProgress - 0.08);
          if (this.fistHoldProgress === 0) {
            this.fistTriggered = false;
            this.fistHoldStart = 0;
          }
          this.handVelocity.x *= 0.85;
          this.handVelocity.y *= 0.85;
          this.detectedUtilityPose = null;
        }
        return;
      }

      this.hasHand = true;
      this.lastHandSeenAt = now;

      // Mirror X coordinates and apply cover-crop mapping to match canvas webcam feed
      if (!this.smoothedLandmarks) {
        this.smoothedLandmarks = rawLandmarks.map((lm) => this._mapLandmark(lm));
      } else {
        for (let i = 0; i < 21; i++) {
          const mapped = this._mapLandmark(rawLandmarks[i]);
          const s = this.smoothedLandmarks[i];
          s.x += (mapped.x - s.x) * LANDMARK_SMOOTHING;
          s.y += (mapped.y - s.y) * LANDMARK_SMOOTHING;
          s.z += (mapped.z - s.z) * LANDMARK_SMOOTHING;
        }
      }

      this._classify(this.smoothedLandmarks, now, allHands.length);
    }

    _classify(lm, now, handCount) {
      const aspect =
        this.viewportWidth && this.viewportHeight
          ? this.viewportWidth / this.viewportHeight
          : 16 / 9;

      const wrist = lm[0];
      const thumbMcp = lm[2];
      const thumbIp = lm[3];
      const thumbTip = lm[4];
      const indexMcp = lm[5];
      const indexPip = lm[6];
      const indexTip = lm[8];
      const middleMcp = lm[9];
      const middlePip = lm[10];
      const middleTip = lm[12];
      const ringPip = lm[14];
      const ringTip = lm[16];
      const pinkyMcp = lm[17];
      const pinkyPip = lm[18];
      const pinkyTip = lm[20];

      const palmSize = Math.max(0.04, dist2D(wrist, middleMcp, aspect));

      // Update key smoothed positions
      this.indexTip = { x: indexTip.x, y: indexTip.y };
      this.thumbTip = { x: thumbTip.x, y: thumbTip.y };
      this.pinchMid = {
        x: (thumbTip.x + indexTip.x) * 0.5,
        y: (thumbTip.y + indexTip.y) * 0.5,
      };
      this.palmCenter = {
        x: (wrist.x + middleMcp.x) * 0.5,
        y: (wrist.y + middleMcp.y) * 0.5,
      };
      this.middleMcp = { x: middleMcp.x, y: middleMcp.y };

      // Hand velocity for ambient snow interaction
      if (this.prevIndexPos) {
        const vx = indexTip.x - this.prevIndexPos.x;
        const vy = indexTip.y - this.prevIndexPos.y;
        this.handVelocity.x = this.handVelocity.x * 0.7 + vx * 0.3;
        this.handVelocity.y = this.handVelocity.y * 0.7 + vy * 0.3;
      }
      this.prevIndexPos = { x: indexTip.x, y: indexTip.y };

      // Clean binary finger checks (distance from wrist, zero dead zone)
      const indexUp = dist2D(indexTip, wrist, aspect) > dist2D(indexPip, wrist, aspect) * 1.08;
      const middleUp = dist2D(middleTip, wrist, aspect) > dist2D(middlePip, wrist, aspect) * 1.08;
      const ringUp = dist2D(ringTip, wrist, aspect) > dist2D(ringPip, wrist, aspect) * 1.08;
      const pinkyUp = dist2D(pinkyTip, wrist, aspect) > dist2D(pinkyPip, wrist, aspect) * 1.08;
      const thumbUp =
        thumbTip.y < thumbIp.y &&
        thumbTip.y < thumbMcp.y &&
        dist2D(thumbTip, pinkyMcp, aspect) > dist2D(thumbMcp, pinkyMcp, aspect) * 1.05;

      this.fingerState = {
        thumb: thumbUp,
        index: indexUp,
        middle: middleUp,
        ring: ringUp,
        pinky: pinkyUp,
      };

      // 1. Utility Gestures FIRST (1 hand visible, not dragging an ornament)
      let detectedPose = null;
      if (
        this.utilityEnabled &&
        handCount === 1 &&
        !this.hasTwoHands &&
        !this.isDraggingOrnament
      ) {
        const isPeace = indexUp && middleUp && !ringUp && !pinkyUp;
        const isRockOn = indexUp && !middleUp && !ringUp && pinkyUp;
        const isThreeUp = indexUp && middleUp && ringUp && !pinkyUp;
        const isThumbsUp = thumbUp && !indexUp && !middleUp && !ringUp && !pinkyUp;
        const isShaka = thumbUp && pinkyUp && !indexUp && !middleUp && !ringUp;

        if (isPeace) detectedPose = 'snapshot';
        else if (isRockOn) detectedPose = 'sound';
        else if (isThumbsUp) detectedPose = 'camera';
        else if (isThreeUp) detectedPose = 'hideUi';
        else if (isShaka) detectedPose = 'record';
      }

      this.detectedUtilityPose = detectedPose;

      // 2. Pinch detection with hysteresis (paused while holding a utility pose or 2 hands)
      const pinchRatio = dist2D(thumbTip, indexTip, aspect) / palmSize;
      if (this.hasTwoHands || this.detectedUtilityPose) {
        this.isPinching = false;
      } else if (!this.isPinching && pinchRatio < 0.36) {
        this.isPinching = true;
      } else if (this.isPinching && pinchRatio > 0.5) {
        this.isPinching = false;
      }

      // 3. Open Palm flag (kept false so 2-hand spread drives Bloom)
      this.isOpenPalm = false;

      // 4. Index Pointing detection (index extended, middle/ring/pinky curled)
      this.isPointing =
        !this.detectedUtilityPose &&
        !this.isPinching &&
        !this.isOpenPalm &&
        indexUp &&
        !middleUp &&
        !ringUp &&
        !pinkyUp;

      // 5. Closed Fist detection (all 4 fingers curled + thumb tucked)
      const thumbTucked = dist2D(thumbTip, middleMcp, aspect) < palmSize * 0.62;
      this.isFist =
        !this.detectedUtilityPose &&
        !this.isPinching &&
        !indexUp &&
        !middleUp &&
        !ringUp &&
        !pinkyUp &&
        thumbTucked;

      // Update swirl energy when pointing (paused if holding a utility pose)
      if (this.isPointing && !this.detectedUtilityPose) {
        if (!this.swirlCenter) {
          this.swirlCenter = { x: indexTip.x, y: indexTip.y };
        } else {
          this.swirlCenter.x += (indexTip.x - this.swirlCenter.x) * SWIRL_CENTER_ALPHA;
          this.swirlCenter.y += (indexTip.y - this.swirlCenter.y) * SWIRL_CENTER_ALPHA;
        }

        const dx = (indexTip.x - this.swirlCenter.x) * aspect;
        const dy = indexTip.y - this.swirlCenter.y;
        const radius = Math.hypot(dx, dy);

        if (radius > 0.025) {
          const angle = Math.atan2(dy, dx);
          if (this.prevSwirlAngle !== null) {
            const dAngle = Math.abs(wrapAngle(angle - this.prevSwirlAngle));
            const speedContribution = Math.min(0.45, dAngle * 1.45);
            this.swirlEnergy = this.swirlEnergy * 0.72 + speedContribution * 0.28;
          }
          this.prevSwirlAngle = angle;
        } else {
          this.swirlEnergy *= 0.85;
        }
      } else {
        this.prevSwirlAngle = null;
        this.swirlEnergy *= 0.8;
      }

      // Update Fist 1.5s hold timer
      if (this.isFist) {
        if (!this.fistHoldStart) {
          this.fistHoldStart = now;
        }
        const elapsed = now - this.fistHoldStart;
        this.fistHoldProgress = Math.min(1, elapsed / FIST_HOLD_DURATION_MS);
        if (this.fistHoldProgress >= 1 && !this.fistTriggered) {
          this.fistTriggered = true;
          this.callbacks.onFistReset && this.callbacks.onFistReset();
        }
      } else {
        this.fistHoldStart = 0;
        this.fistHoldProgress = Math.max(0, this.fistHoldProgress - 0.12);
        if (this.fistHoldProgress === 0) {
          this.fistTriggered = false;
        }
      }
    }
  }

  global.GestureController = GestureController;
})(window);

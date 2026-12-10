/**
 * main.js
 * Application entry point: 60 FPS render loop, mirrored webcam background,
 * theme switcher, Web Audio chimes & bloom pad, Hide UI mode, and PNG snapshot.
 */
(function (global) {
  'use strict';

  const CAMERA_MODES = [
    { label: 'Dim', alpha: 0.15 },
    { label: 'Hidden', alpha: 0 },
    { label: 'Visible', alpha: 0.55 },
  ];

  const canvas = document.getElementById('scene');
  const ctx = canvas.getContext('2d');
  const video = document.getElementById('webcam');

  // HUD elements
  const hud = document.getElementById('hud');
  const btnShowUi = document.getElementById('btn-show-ui');
  const handIndicator = document.getElementById('hand-indicator');
  const stageBadge = document.getElementById('stage-badge');
  const stageMetric = document.getElementById('stage-metric');
  const btnSkipGarland = document.getElementById('btn-skip-garland');
  const gestureHint = document.getElementById('gesture-hint');
  const progressFill = document.getElementById('progress-fill');

  const themePills = document.querySelectorAll('.theme-pill');
  const btnCamera = document.getElementById('btn-camera');
  const camModeLabel = document.getElementById('cam-mode-label');
  const btnBloom = document.getElementById('btn-bloom');
  const btnGarland = document.getElementById('btn-garland');
  const btnSound = document.getElementById('btn-sound');
  const soundLabel = document.getElementById('sound-label');
  const btnSong = document.getElementById('btn-song');
  const songFileInput = document.getElementById('song-file-input');
  const btnRec = document.getElementById('btn-rec');
  const btnAspect = document.getElementById('btn-aspect');
  const recIndicator = document.getElementById('rec-indicator');
  const recTimer = document.getElementById('rec-timer');
  const btnReset = document.getElementById('btn-reset');
  const btnSnapshot = document.getElementById('btn-snapshot');
  const btnView = document.getElementById('btn-view');
  const btnHideUi = document.getElementById('btn-hide-ui');
  const btnGestures = document.getElementById('btn-gestures');
  const gesturesPopover = document.getElementById('gestures-popover');
  const btnReplayGuide = document.getElementById('btn-replay-guide');
  const btnToggleUtility = document.getElementById('btn-toggle-utility');
  const gestureDebug = document.getElementById('gesture-debug');
  const snapshotFlash = document.getElementById('snapshot-flash');
  const gestureToast = document.getElementById('gesture-toast');

  // View Popover elements
  const viewPopover = document.getElementById('view-popover');
  const presetBtns = document.querySelectorAll('.preset-btn');
  const sliderPan = document.getElementById('slider-pan');
  const sliderScale = document.getElementById('slider-scale');
  const sliderTilt = document.getElementById('slider-tilt');
  const sliderSpin = document.getElementById('slider-spin');
  const valPan = document.getElementById('val-pan');
  const valScale = document.getElementById('val-scale');
  const valTilt = document.getElementById('val-tilt');
  const valSpin = document.getElementById('val-spin');
  const inputBloomMsg = document.getElementById('input-bloom-msg');
  const btnResetView = document.getElementById('btn-reset-view');

  // Overlays
  const welcomeOverlay = document.getElementById('welcome-overlay');
  const welcomeDots = document.querySelectorAll('.welcome-dot');
  const welcomeSteps = document.querySelectorAll('.welcome-step');
  const btnSkipGuide = document.getElementById('btn-skip-guide');
  const btnGuideBack = document.getElementById('btn-guide-back');
  const btnGuideNext = document.getElementById('btn-guide-next');
  const chkSkipGuide = document.getElementById('chk-skip-guide');
  const welcomeCamStatus = document.getElementById('welcome-cam-status');
  const loadingOverlay = document.getElementById('loading-overlay');
  const loadingStatus = document.getElementById('loading-status');
  const errorOverlay = document.getElementById('error-overlay');
  const errorMessage = document.getElementById('error-message');
  const btnRetry = document.getElementById('btn-retry');

  let cameraModeIdx = 0; // Default: Dim (15%)
  let uiHidden = false;
  let isVerticalMode = false;
  let pendingSnapshot = false;
  let width = window.innerWidth;
  let height = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  const audio = new global.AmbientAudio();
  const scene = new global.TreeScene({
    onOrnamentSnap: () => audio.playChime(false),
    onStarReveal: () => audio.playChime(true),
  });

  const gestures = new global.GestureController(video, {
    onStatus: (msg) => {
      loadingStatus.textContent = msg;
      if (welcomeCamStatus) welcomeCamStatus.textContent = msg;
    },
    onFistReset: () => {
      scene.scatterReset(width, height);
      syncBloomButton();
    },
    onUtilityGesture: (pose) => {
      if (pose === 'snapshot') {
        pendingSnapshot = true;
        triggerSnapshotFlash();
        showToast('📸 Snapshot saved');
      } else if (pose === 'sound') {
        toggleSound();
        showToast(audio.muted ? '🔇 Music: Off' : '🎵 Christmas Music: On');
      } else if (pose === 'camera') {
        toggleCameraMode();
        showToast(`📷 Camera: ${CAMERA_MODES[cameraModeIdx].label}`);
      } else if (pose === 'hideUi') {
        toggleHideUi();
        showToast(uiHidden ? '👁️ UI Hidden — hold 3 fingers to show' : '👁️ UI Shown');
      } else if (pose === 'record') {
        toggleRecording();
      }
    },
  });

  function resize() {
    if (isVerticalMode) {
      const cssH = Math.min(window.innerHeight, window.innerWidth * (16 / 9));
      const cssW = Math.round(cssH * (9 / 16));
      width = Math.max(1, cssW);
      height = Math.max(1, Math.round(cssH));
      dpr = Math.min(2, Math.max(window.devicePixelRatio || 1, 720 / width));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    } else {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.style.width = '';
      canvas.style.height = '';
    }
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    gestures.setViewportSize(width, height);
    scene.onResize(width, height);
  }

  window.addEventListener('resize', resize);
  resize();

  function drawMirroredCamera() {
    const mode = CAMERA_MODES[cameraModeIdx];
    if (mode.alpha <= 0 || video.readyState < 2 || !video.videoWidth) {
      return;
    }

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const scale = Math.max(width / vw, height / vh);
    const drawW = vw * scale;
    const drawH = vh * scale;
    const offsetX = (width - drawW) * 0.5;
    const offsetY = (height - drawH) * 0.5;

    ctx.save();
    ctx.globalAlpha = mode.alpha;
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, offsetX, offsetY, drawW, drawH);
    ctx.restore();

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  let lastStage = -1;
  let lastMetric = '';
  let lastHint = '';
  let lastHandActive = false;
  let lastProgressPct = -1;
  let lastBloomActive = false;
  let lastDebugText = '';

  const POSE_LABELS = {
    snapshot: 'Peace',
    sound: 'Rock On',
    camera: 'Thumbs Up',
    hideUi: '3 Fingers',
    record: 'Shaka',
  };

  function updateHUD() {
    if (gestures.hasHand !== lastHandActive) {
      lastHandActive = gestures.hasHand;
      handIndicator.classList.toggle('active', gestures.hasHand);
    }

    const stages = global.TREE_STAGES;
    const isDecorateOrBloom = scene.stage === stages.DECORATE || scene.stage === stages.BLOOM;
    const bloomActive =
      isDecorateOrBloom &&
      (scene.lockBloom ||
        (gestures.hasTwoHands && gestures.twoHandBloom > 0.12) ||
        scene.bloomIntensity > 0.08);

    if (bloomActive !== lastBloomActive) {
      lastBloomActive = bloomActive;
      btnBloom.classList.toggle('active', bloomActive);
    }

    const displayStage =
      scene.stage === stages.BUILD
        ? stages.BUILD
        : scene.stage === stages.GARLAND
          ? stages.GARLAND
          : bloomActive
            ? stages.BLOOM
            : stages.DECORATE;

    if (displayStage !== lastStage) {
      lastStage = displayStage;
      stageBadge.classList.remove('stage-2', 'stage-3');
      btnSkipGarland.classList.toggle('hidden', displayStage !== stages.GARLAND);

      if (displayStage === stages.BUILD) {
        stageBadge.textContent = '1. Swirl to Build Tree';
      } else if (displayStage === stages.GARLAND) {
        stageBadge.textContent = '2. Swirl to Wrap Garland';
      } else if (displayStage === stages.DECORATE) {
        stageBadge.textContent = '3. Pinch to Decorate';
        stageBadge.classList.add('stage-2');
      } else {
        stageBadge.textContent = '4. ✨ Blooming';
        stageBadge.classList.add('stage-3');
      }
    }

    let metricText = '';
    let hintText = '';
    let pct = 100;

    if (displayStage === stages.BUILD) {
      pct = Math.round(scene.buildProgress * 100);
      metricText = `${pct}%`;
      hintText = gestures.isPointing
        ? 'Swirling golden stardust…'
        : 'Point index finger & swirl in circles';
    } else if (displayStage === stages.GARLAND) {
      pct = Math.round(scene.garlandProgress * 100);
      metricText = `${pct}%`;
      hintText = gestures.isPointing
        ? 'Wrapping glowing fairy lights…'
        : 'Swirl index finger to wrap garland (or pinch)';
    } else if (displayStage === stages.DECORATE) {
      pct = 100;
      metricText = `${scene.snappedOrnaments.length} ornaments`;
      hintText = gestures.isPinching
        ? 'Release pinch over the tree to hang ornament'
        : 'Pinch to decorate • Spread 2 hands to bloom';
    } else {
      pct = 100;
      metricText = `${scene.snappedOrnaments.length} ornaments`;
      hintText = scene.lockBloom
        ? 'Bloom locked (B) • Hold fist 1.5s to reset'
        : `Bloom ${Math.round(scene.bloomIntensity * 100)}% • Hold fist 1.5s to reset`;
    }

    if (metricText !== lastMetric) {
      lastMetric = metricText;
      stageMetric.textContent = metricText;
    }
    if (hintText !== lastHint) {
      lastHint = hintText;
      gestureHint.textContent = hintText;
    }
    if (pct !== lastProgressPct) {
      lastProgressPct = pct;
      progressFill.style.width = `${pct}%`;
    }

    if (gestureDebug && !gesturesPopover.classList.contains('hidden')) {
      let debugText = 'No hand detected';
      if (gestures.hasHand) {
        const f = gestures.fingerState || {};
        const active = [];
        if (f.thumb) active.push('T');
        if (f.index) active.push('I');
        if (f.middle) active.push('M');
        if (f.ring) active.push('R');
        if (f.pinky) active.push('P');
        const fingerList = active.length ? `[${active.join(' ')}]` : '[Fist]';
        if (gestures.utilityPose) {
          const poseName = POSE_LABELS[gestures.utilityPose] || gestures.utilityPose;
          const holdPct = Math.round(gestures.utilityHoldProgress * 100);
          debugText = `Detected: ${fingerList} → ${poseName} (${holdPct}%)`;
        } else {
          debugText = `Detected: ${fingerList}`;
        }
      }
      if (debugText !== lastDebugText) {
        lastDebugText = debugText;
        gestureDebug.textContent = debugText;
      }
    }
  }

  function syncBloomButton() {
    btnBloom.classList.toggle('active', scene.lockBloom);
  }

  function toggleCameraMode() {
    cameraModeIdx = (cameraModeIdx + 1) % CAMERA_MODES.length;
    camModeLabel.textContent = CAMERA_MODES[cameraModeIdx].label;
  }

  function toggleBloomLock() {
    scene.lockBloom = !scene.lockBloom;
    syncBloomButton();
  }

  function syncSoundUI() {
    soundLabel.textContent = audio.muted ? 'Music: Off' : 'Music: On';
    btnSound.classList.toggle('active', !audio.muted);
  }

  function toggleSound() {
    const nextMuted = !audio.muted;
    audio.setMuted(nextMuted);
    syncSoundUI();
  }

  // Canvas + Audio Video Recording
  let mediaRecorder = null;
  let recordedChunks = [];
  let recordingCanvasStream = null;
  let recordingStartedAt = 0;
  let recTimerInterval = null;
  let lastRecLabel = '';

  function formatRecTime(elapsedMs) {
    const totalSec = Math.max(0, Math.floor(elapsedMs / 1000));
    const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const secs = String(totalSec % 60).padStart(2, '0');
    return `REC ${mins}:${secs}`;
  }

  function updateRecTimer() {
    const label = formatRecTime(performance.now() - recordingStartedAt);
    if (label !== lastRecLabel) {
      lastRecLabel = label;
      recTimer.textContent = label;
    }
  }

  function setRecordingUI(isRecording) {
    recIndicator.classList.toggle('hidden', !isRecording);
    btnRec.classList.toggle('recording', isRecording);
    btnRec.textContent = isRecording ? 'Stop' : 'Rec';
  }

  function startRecording() {
    if (mediaRecorder && mediaRecorder.state === 'recording') return;
    if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
      showToast('⚠️ Video recording not supported in this browser');
      return;
    }

    recordingCanvasStream = canvas.captureStream(60);
    const audioStream = audio.getAudioStream();
    const tracks = [...recordingCanvasStream.getVideoTracks()];
    if (audioStream) {
      tracks.push(...audioStream.getAudioTracks());
    }
    const combinedStream = new MediaStream(tracks);

    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
      ? 'video/webm;codecs=vp9,opus'
      : MediaRecorder.isTypeSupported('video/webm')
        ? 'video/webm'
        : '';

    recordedChunks = [];
    mediaRecorder = mimeType
      ? new MediaRecorder(combinedStream, { mimeType })
      : new MediaRecorder(combinedStream);

    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        recordedChunks.push(e.data);
      }
    };

    mediaRecorder.onstop = () => {
      const blobType = (mediaRecorder && mediaRecorder.mimeType) || 'video/webm';
      const blob = new Blob(recordedChunks, { type: blobType });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'ascii-christmas-tree.webm';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);

      if (recordingCanvasStream) {
        recordingCanvasStream.getTracks().forEach((t) => t.stop());
        recordingCanvasStream = null;
      }
      recordedChunks = [];
      showToast('🎬 Video saved!');
    };

    mediaRecorder.start(250);
    recordingStartedAt = performance.now();
    lastRecLabel = '';
    updateRecTimer();
    if (recTimerInterval) clearInterval(recTimerInterval);
    recTimerInterval = setInterval(updateRecTimer, 250);
    setRecordingUI(true);
    showToast('🔴 Recording started');
  }

  function stopRecording() {
    if (!mediaRecorder || mediaRecorder.state === 'inactive') return;
    if (recTimerInterval) {
      clearInterval(recTimerInterval);
      recTimerInterval = null;
    }
    setRecordingUI(false);
    mediaRecorder.stop();
  }

  function toggleRecording() {
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      stopRecording();
    } else {
      startRecording();
    }
  }

  function toggleHideUi() {
    uiHidden = !uiHidden;
    hud.classList.toggle('hud-hidden', uiHidden);
    btnShowUi.classList.toggle('hidden', !uiHidden);
  }

  function triggerReset() {
    scene.scatterReset(width, height);
    btnGarland.classList.toggle('active', scene.showGarland);
    syncBloomButton();
  }

  function toggleGarland() {
    scene.showGarland = !scene.showGarland;
    btnGarland.classList.toggle('active', scene.showGarland);
  }

  let toastTimer = null;
  function showToast(message) {
    if (!gestureToast) return;
    gestureToast.textContent = message;
    gestureToast.classList.add('visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      gestureToast.classList.remove('visible');
      toastTimer = null;
    }, 1800);
  }

  function triggerSnapshotFlash() {
    if (!snapshotFlash) return;
    snapshotFlash.classList.remove('active');
    void snapshotFlash.offsetWidth;
    snapshotFlash.classList.add('active');
  }

  function saveSnapshot() {
    const link = document.createElement('a');
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    link.download = `ascii-christmas-tree-${timestamp}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  }

  themePills.forEach((pill) => {
    pill.addEventListener('click', () => {
      const themeKey = pill.getAttribute('data-theme');
      scene.setTheme(themeKey);
      themePills.forEach((p) => p.classList.remove('active'));
      pill.classList.add('active');
    });
  });

  btnCamera.addEventListener('click', toggleCameraMode);
  btnBloom.addEventListener('click', toggleBloomLock);
  btnGarland.addEventListener('click', toggleGarland);
  btnSkipGarland.addEventListener('click', () => scene.skipGarland());
  btnSound.addEventListener('click', () => {
    toggleSound();
    showToast(audio.muted ? '🔇 Music: Off' : '🎵 Christmas Music: On');
  });
  btnSong.addEventListener('click', () => {
    songFileInput.click();
  });
  songFileInput.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    audio.loadCustomSong(file);
    syncSoundUI();
    btnSong.classList.add('active');
    const shortName = file.name.length > 26 ? `${file.name.slice(0, 23)}…` : file.name;
    showToast(`🎵 Playing: ${shortName}`);
    songFileInput.value = '';
  });
  function toggleVerticalMode() {
    isVerticalMode = !isVerticalMode;
    document.body.classList.toggle('vertical-mode', isVerticalMode);
    btnAspect.classList.toggle('active', isVerticalMode);
    scene.view.panX = 0;
    scene.view.panY = 0;
    syncViewUI();
    resize();
    showToast(isVerticalMode ? '📱 9:16 Vertical Mode' : '🖥️ Fullscreen Mode');
  }

  btnRec.addEventListener('click', toggleRecording);
  btnAspect.addEventListener('click', toggleVerticalMode);
  btnReset.addEventListener('click', triggerReset);
  btnSnapshot.addEventListener('click', () => {
    pendingSnapshot = true;
  });
  btnHideUi.addEventListener('click', toggleHideUi);
  btnShowUi.addEventListener('click', toggleHideUi);

  // View Popover & Bidirectional Slider Sync
  function syncViewUI() {
    const tiltDeg = Math.round((scene.view.tilt * 180) / Math.PI);
    sliderPan.value = scene.view.panX.toFixed(2);
    sliderScale.value = scene.view.scale.toFixed(2);
    sliderTilt.value = tiltDeg;
    sliderSpin.value = scene.view.spinSpeed.toFixed(2);

    valPan.textContent = `${Math.round(scene.view.panX * 100)}%`;
    valScale.textContent = `${scene.view.scale.toFixed(2)}x`;
    valTilt.textContent = `${tiltDeg}°`;
    valSpin.textContent = `${scene.view.spinSpeed.toFixed(1)}x`;

    presetBtns.forEach((b) => {
      const p = parseFloat(b.getAttribute('data-pan'));
      b.classList.toggle('active', Math.abs(scene.view.panX - p) < 0.03);
    });
  }

  btnView.addEventListener('click', () => {
    const isHidden = viewPopover.classList.toggle('hidden');
    btnView.classList.toggle('active', !isHidden);
    if (!isHidden) {
      gesturesPopover.classList.add('hidden');
      btnGestures.classList.remove('active');
    }
  });

  function toggleGesturesPopover() {
    const isHidden = gesturesPopover.classList.toggle('hidden');
    btnGestures.classList.toggle('active', !isHidden);
    if (!isHidden) {
      viewPopover.classList.add('hidden');
      btnView.classList.remove('active');
    }
  }

  btnGestures.addEventListener('click', toggleGesturesPopover);

  btnToggleUtility.addEventListener('click', () => {
    const nextEnabled = !gestures.utilityEnabled;
    gestures.setUtilityEnabled(nextEnabled);
    btnToggleUtility.textContent = nextEnabled ? 'On' : 'Off';
    btnToggleUtility.classList.toggle('active', nextEnabled);
    btnToggleUtility.setAttribute('aria-pressed', String(nextEnabled));
    showToast(nextEnabled ? '🖐️ Utility Gestures: On' : '🖐️ Utility Gestures: Off');
  });

  presetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      scene.view.panX = parseFloat(btn.getAttribute('data-pan'));
      syncViewUI();
    });
  });

  sliderPan.addEventListener('input', () => {
    scene.view.panX = parseFloat(sliderPan.value);
    syncViewUI();
  });

  sliderScale.addEventListener('input', () => {
    scene.view.scale = parseFloat(sliderScale.value);
    syncViewUI();
  });

  sliderTilt.addEventListener('input', () => {
    scene.view.tilt = (parseFloat(sliderTilt.value) * Math.PI) / 180;
    syncViewUI();
  });

  sliderSpin.addEventListener('input', () => {
    scene.view.spinSpeed = parseFloat(sliderSpin.value);
    syncViewUI();
  });

  if (inputBloomMsg) {
    scene.setBloomMessage(inputBloomMsg.value);
    inputBloomMsg.addEventListener('input', () => {
      scene.setBloomMessage(inputBloomMsg.value);
    });
  }

  btnResetView.addEventListener('click', () => {
    scene.resetView();
    syncViewUI();
  });

  syncViewUI();

  // Mouse & Touch Controls on Canvas
  let dragMode = null; // 'pan' | 'tilt'
  let lastMouseX = 0;
  let lastMouseY = 0;

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  canvas.addEventListener('mousedown', (e) => {
    if (e.button === 2 || (e.button === 0 && e.shiftKey)) {
      dragMode = 'tilt';
    } else if (e.button === 0) {
      dragMode = 'pan';
    }
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
    canvas.classList.add('dragging');
  });

  window.addEventListener('mousemove', (e) => {
    if (!dragMode) return;
    const dx = e.clientX - lastMouseX;
    const dy = e.clientY - lastMouseY;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;

    if (dragMode === 'pan') {
      scene.view.panX = Math.max(-0.45, Math.min(0.45, scene.view.panX + dx / width));
      scene.view.panY = Math.max(-0.4, Math.min(0.4, scene.view.panY + dy / height));
    } else if (dragMode === 'tilt') {
      scene.rotation += dx * 0.008;
      const maxTilt = (25 * Math.PI) / 180;
      scene.view.tilt = Math.max(-maxTilt, Math.min(maxTilt, scene.view.tilt + dy * 0.004));
    }
    syncViewUI();
  });

  window.addEventListener('mouseup', () => {
    dragMode = null;
    canvas.classList.remove('dragging');
  });

  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const delta = -e.deltaY * 0.001;
      scene.view.scale = Math.max(0.4, Math.min(1.8, scene.view.scale + delta));
      syncViewUI();
    },
    { passive: false }
  );

  // Touch: 1-finger drag to move, 2-finger pinch to zoom
  let lastTouchDist = null;
  let lastTouchPos = null;

  canvas.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length === 1) {
        lastTouchPos = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        lastTouchDist = null;
      } else if (e.touches.length === 2) {
        lastTouchDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        lastTouchPos = null;
      }
    },
    { passive: true }
  );

  canvas.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length === 1 && lastTouchPos) {
        e.preventDefault();
        const dx = e.touches[0].clientX - lastTouchPos.x;
        const dy = e.touches[0].clientY - lastTouchPos.y;
        lastTouchPos = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        scene.view.panX = Math.max(-0.45, Math.min(0.45, scene.view.panX + dx / width));
        scene.view.panY = Math.max(-0.4, Math.min(0.4, scene.view.panY + dy / height));
        syncViewUI();
      } else if (e.touches.length === 2 && lastTouchDist) {
        e.preventDefault();
        const dist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        const diff = (dist - lastTouchDist) * 0.004;
        lastTouchDist = dist;
        scene.view.scale = Math.max(0.4, Math.min(1.8, scene.view.scale + diff));
        syncViewUI();
      }
    },
    { passive: false }
  );

  canvas.addEventListener('touchend', () => {
    lastTouchPos = null;
    lastTouchDist = null;
  });

  // Welcome & Interactive Guide Overlay
  const GUIDE_STORAGE_KEY = 'asciiTreeSkipGuide';
  let isGuideOpen = false;
  let guideStep = 0;
  let isTrackingReady = false;

  function renderGuideStep(stepIdx) {
    guideStep = Math.max(0, Math.min(2, stepIdx));
    welcomeSteps.forEach((el, idx) => el.classList.toggle('active', idx === guideStep));
    welcomeDots.forEach((el, idx) => el.classList.toggle('active', idx === guideStep));
    btnGuideBack.classList.toggle('hidden', guideStep === 0);
    btnGuideNext.textContent = guideStep === 2 ? 'Start Magic ✨' : 'Next →';
  }

  function openWelcomeGuide(stepIdx = 0) {
    isGuideOpen = true;
    gestures.setPaused(true);
    gesturesPopover.classList.add('hidden');
    btnGestures.classList.remove('active');
    viewPopover.classList.add('hidden');
    btnView.classList.remove('active');

    try {
      chkSkipGuide.checked = localStorage.getItem(GUIDE_STORAGE_KEY) === '1';
    } catch (e) {
      chkSkipGuide.checked = false;
    }

    renderGuideStep(stepIdx);
    welcomeOverlay.classList.remove('hidden');
  }

  function closeWelcomeGuide() {
    if (!isGuideOpen) return;
    isGuideOpen = false;
    try {
      if (chkSkipGuide.checked) {
        localStorage.setItem(GUIDE_STORAGE_KEY, '1');
      } else {
        localStorage.removeItem(GUIDE_STORAGE_KEY);
      }
    } catch (e) {
      // Ignore storage errors
    }

    welcomeOverlay.classList.add('hidden');
    gestures.setPaused(false);
    if (!isTrackingReady && errorOverlay.classList.contains('hidden')) {
      loadingOverlay.classList.remove('hidden');
    }
  }

  welcomeDots.forEach((dot) => {
    dot.addEventListener('click', () => {
      const idx = parseInt(dot.getAttribute('data-step'), 10);
      if (!Number.isNaN(idx)) renderGuideStep(idx);
    });
  });

  btnGuideBack.addEventListener('click', () => renderGuideStep(guideStep - 1));
  btnGuideNext.addEventListener('click', () => {
    if (guideStep < 2) {
      renderGuideStep(guideStep + 1);
    } else {
      closeWelcomeGuide();
    }
  });
  btnSkipGuide.addEventListener('click', closeWelcomeGuide);
  if (btnReplayGuide) {
    btnReplayGuide.addEventListener('click', () => openWelcomeGuide(0));
  }

  let shouldSkipOnStart = false;
  try {
    shouldSkipOnStart = localStorage.getItem(GUIDE_STORAGE_KEY) === '1';
  } catch (e) {
    shouldSkipOnStart = false;
  }
  if (!shouldSkipOnStart) {
    openWelcomeGuide(0);
  }

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isGuideOpen) {
      e.preventDefault();
      closeWelcomeGuide();
      return;
    }
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (e.key === 'b' || e.key === 'B') {
      toggleBloomLock();
    } else if (e.key === 'r' || e.key === 'R') {
      triggerReset();
    } else if (e.key === 'h' || e.key === 'H') {
      toggleHideUi();
    } else if (e.key === '?') {
      toggleGesturesPopover();
    }
  });

  let lastTime = performance.now();
  function frame(now) {
    const dt = now - lastTime;
    lastTime = now;
    const timeSec = now * 0.001;

    ctx.fillStyle = '#040608';
    ctx.fillRect(0, 0, width, height);

    drawMirroredCamera();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    gestures.updateUtilityHold(now);
    scene.update(dt, timeSec, width, height, gestures);
    scene.render(ctx, timeSec, width, height, gestures, { hideGestureUI: pendingSnapshot });
    audio.updateBloom(scene.bloomIntensity);

    if (pendingSnapshot) {
      pendingSnapshot = false;
      saveSnapshot();
    }

    updateHUD();

    requestAnimationFrame(frame);
  }

  async function startApp() {
    isTrackingReady = false;
    errorOverlay.classList.add('hidden');
    if (isGuideOpen) {
      loadingOverlay.classList.add('hidden');
    } else {
      loadingOverlay.classList.remove('hidden');
    }

    try {
      await gestures.init();
      isTrackingReady = true;
      loadingOverlay.classList.add('hidden');
      if (welcomeCamStatus) {
        welcomeCamStatus.textContent = 'Hand tracking ready ✦';
      }
    } catch (err) {
      loadingOverlay.classList.add('hidden');
      errorOverlay.classList.remove('hidden');
      const isDenied =
        err &&
        (err.name === 'NotAllowedError' ||
          err.name === 'PermissionDeniedError' ||
          /permission|denied/i.test(err.message || ''));
      errorMessage.textContent = isDenied
        ? 'Camera permission was denied. Please allow webcam access in your browser settings and click Retry Camera.'
        : `Unable to initialize webcam or MediaPipe Hands: ${err.message || 'Unknown error'}`;
    }
  }

  btnRetry.addEventListener('click', startApp);

  requestAnimationFrame(frame);
  startApp();
})(window);

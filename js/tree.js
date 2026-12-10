/**
 * tree.js
 * 3D Glowing Particle ASCII Christmas Tree engine:
 * Lush tiered 3D ASCII foliage, double-helix fairy-light garland,
 * glossy bauble ornaments, shooting stars, dreamy bokeh, 3-layer parallax snow,
 * 4 curated themes, View controls, and 2-pass offscreen Bloom post-processing.
 */
(function (global) {
  'use strict';

  const TREE_CHARS = ['*', '·', '✦', '✧', '^', '+', '~'];
  const GARLAND_CHARS = ['·', '•', '✦'];
  const ORNAMENT_CHARS = ['●', '◈', '✦', '❄', '❋'];
  const SNOW_CHARS_MID = ['*', '❄', '·'];
  const SNOW_CHARS_FORE = ['❄', '*', '✦'];

  const STAGES = {
    BUILD: 1,
    GARLAND: 2,
    DECORATE: 3,
    BLOOM: 4,
  };

  const THEMES = {
    classic: {
      name: 'Classic Cozy',
      core: [15, 81, 50],
      mid: [46, 255, 139],
      tip: [199, 255, 234],
      garland: [255, 209, 102],
      star: [255, 235, 165],
      wave: [255, 240, 185],
      ornaments: [
        [255, 42, 109],  // Vivid Ruby
        [255, 209, 102], // Electric Gold
        [0, 210, 255],   // Sapphire Cyan
        [255, 92, 244],  // Neon Magenta
      ],
      bokeh: [
        [255, 209, 102],
        [76, 201, 240],
        [255, 143, 163],
      ],
    },
    frost: {
      name: 'Winter Frost',
      core: [27, 59, 111],
      mid: [114, 239, 221],
      tip: [240, 247, 255],
      garland: [224, 251, 252],
      star: [255, 255, 255],
      wave: [220, 245, 255],
      ornaments: [
        [255, 77, 109],  // Cranberry Ruby
        [255, 209, 102], // Warm Gold
        [157, 78, 221],  // Royal Amethyst
        [255, 159, 28],  // Amber Coral
      ],
      bokeh: [
        [144, 224, 239],
        [224, 251, 252],
        [184, 192, 255],
      ],
    },
    rose: {
      name: 'Rose Champagne',
      core: [89, 29, 53],
      mid: [255, 143, 171],
      tip: [255, 240, 243],
      garland: [255, 214, 165],
      star: [255, 241, 230],
      wave: [255, 228, 210],
      ornaments: [
        [255, 209, 102], // Champagne Gold
        [76, 201, 240],  // Ice Turquoise
        [255, 42, 109],  // Deep Crimson Rose
        [199, 125, 255], // Orchid Violet
      ],
      bokeh: [
        [255, 143, 171],
        [255, 214, 165],
        [255, 240, 243],
      ],
    },
    aurora: {
      name: 'Northern Aurora',
      core: [11, 61, 59],
      mid: [0, 245, 212],
      tip: [181, 23, 158],
      garland: [114, 239, 221],
      star: [224, 251, 252],
      wave: [160, 255, 240],
      ornaments: [
        [255, 209, 102], // Solar Gold
        [255, 64, 129],  // Vivid Pink
        [255, 255, 255], // Starlight White
        [255, 159, 28],  // Amber Spark
      ],
      bokeh: [
        [0, 245, 212],
        [155, 93, 229],
        [0, 187, 249],
      ],
    },
  };

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function lerpRgb(c1, c2, t) {
    return [
      Math.round(lerp(c1[0], c2[0], t)),
      Math.round(lerp(c1[1], c2[1], t)),
      Math.round(lerp(c1[2], c2[2], t)),
    ];
  }

  function rgbStr(c, alpha = 1) {
    if (alpha >= 0.999) return `rgb(${c[0]},${c[1]},${c[2]})`;
    return `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
  }

  function cloneTheme(theme) {
    return {
      core: [...theme.core],
      mid: [...theme.mid],
      tip: [...theme.tip],
      garland: [...theme.garland],
      star: [...theme.star],
      wave: [...theme.wave],
      ornaments: theme.ornaments.map((c) => [...c]),
      bokeh: theme.bokeh.map((c) => [...c]),
    };
  }

  class TreeScene {
    constructor(callbacks) {
      this.callbacks = callbacks || {};
      this.stage = STAGES.BUILD;
      this.buildProgress = 0;
      this.targetBuildProgress = 0;
      this.garlandProgress = 0;
      this.targetGarlandProgress = 0;
      this.showGarland = true;
      this.garlandWaveUntil = 0;
      this.starRevealed = false;

      this.rotation = 0;
      this.bloomIntensity = 0;
      this.lockBloom = false;
      this.bloomMessage = 'Merry Christmas';

      // View & Position Controls
      this.view = {
        panX: 0,
        panY: 0,
        scale: 1.0,
        tilt: 0.06,
        spinSpeed: 1.0,
      };

      this.targetThemeKey = 'classic';
      this.activePalette = cloneTheme(THEMES.classic);

      this.nodes = [];
      this.garlandNodes = [];
      this.trunkNodes = [];
      this.snappedOrnaments = [];
      this.fallingOrnaments = [];
      this.heldOrnament = null;

      this.particles = [];
      this.snow = [];
      this.bokeh = [];
      this.fireflies = [];
      this.shootingStars = [];
      this.nextShootingStarAt = 4 + Math.random() * 4;

      // Half-resolution offscreen bloom buffer
      this.bloomCanvas = document.createElement('canvas');
      this.bloomCtx = this.bloomCanvas.getContext('2d');

      this._initTreeGeometry();
      this._initAtmosphere();
    }

    _ensureBloomSize(width, height) {
      const bw = Math.max(1, Math.floor(width * 0.2));
      const bh = Math.max(1, Math.floor(height * 0.2));
      if (this.bloomCanvas.width !== bw || this.bloomCanvas.height !== bh) {
        this.bloomCanvas.width = bw;
        this.bloomCanvas.height = bh;
      }
      return { bw, bh };
    }

    onResize(width, height) {
      this._ensureBloomSize(width, height);
      for (const flake of this.snow) {
        if (flake.x < 0 || flake.x > 1 || Number.isNaN(flake.x)) flake.x = Math.random();
        if (flake.y < 0 || flake.y > 1 || Number.isNaN(flake.y)) flake.y = Math.random();
      }
      for (const b of this.bokeh) {
        if (b.x < 0 || b.x > 1 || Number.isNaN(b.x)) b.x = Math.random();
        if (b.y < 0 || b.y > 1 || Number.isNaN(b.y)) b.y = Math.random();
      }
      for (const p of this.particles) {
        p.x = clamp(p.x, 0, width);
        p.y = clamp(p.y, 0, height);
      }
      for (const fo of this.fallingOrnaments) {
        fo.x = clamp(fo.x, 0, width);
        fo.y = clamp(fo.y, 0, height);
      }
    }

    skipGarland() {
      if (this.stage === STAGES.GARLAND) {
        this.garlandProgress = 1;
        this.targetGarlandProgress = 1;
        this.stage = STAGES.DECORATE;
      }
    }

    resetView() {
      this.view.panX = 0;
      this.view.panY = 0;
      this.view.scale = 1.0;
      this.view.tilt = 0.06;
      this.view.spinSpeed = 1.0;
    }

    setTheme(key) {
      if (THEMES[key]) {
        this.targetThemeKey = key;
      }
    }

    _lerpPalette(dtScale) {
      const target = THEMES[this.targetThemeKey];
      const rate = clamp(0.06 * dtScale, 0.02, 0.25);
      const cur = this.activePalette;

      cur.core = lerpRgb(cur.core, target.core, rate);
      cur.mid = lerpRgb(cur.mid, target.mid, rate);
      cur.tip = lerpRgb(cur.tip, target.tip, rate);
      cur.garland = lerpRgb(cur.garland, target.garland, rate);
      cur.star = lerpRgb(cur.star, target.star, rate);
      cur.wave = lerpRgb(cur.wave, target.wave, rate);
      for (let i = 0; i < 4; i++) {
        cur.ornaments[i] = lerpRgb(cur.ornaments[i], target.ornaments[i], rate);
      }
      for (let i = 0; i < 3; i++) {
        cur.bokeh[i] = lerpRgb(cur.bokeh[i], target.bokeh[i], rate);
      }
    }

    _initTreeGeometry() {
      this.nodes = [];
      this.garlandNodes = [];
      this.trunkNodes = [];

      // Lush 600-node layered foliage with tiered pine silhouette
      const totalNodes = 600;
      const turns = 11.5;
      for (let i = 0; i < totalNodes; i++) {
        const t = i / (totalNodes - 1);
        const strand = (i % 3) * ((Math.PI * 2) / 3);
        const baseAngle = t * turns * Math.PI * 2 + strand + (Math.random() - 0.5) * 0.28;

        const tierWave = 0.85 + 0.15 * Math.sin(t * 24);
        const coneProfile = Math.pow(1 - t, 0.88) * tierWave;
        const radialDepth = Math.pow(Math.random(), 0.7);
        const radiusFactor = coneProfile * lerp(0.34, 1.05, radialDepth);

        const char = TREE_CHARS[i % TREE_CHARS.length];
        this.nodes.push({
          t,
          baseAngle,
          radiusFactor,
          radialDepth,
          char,
          phase: Math.random() * Math.PI * 2,
          sizeJitter: 0.86 + Math.random() * 0.24,
        });
      }

      // Double-helix fairy-light garland ribbon
      const garlandCount = 210;
      const garlandTurns = 7.5;
      for (let i = 0; i < garlandCount; i++) {
        const t = i / (garlandCount - 1);
        const strand = i % 2;
        const baseAngle = t * garlandTurns * Math.PI * 2 + strand * Math.PI;
        const tierWave = 0.85 + 0.15 * Math.sin(t * 24);
        const radiusFactor = Math.pow(1 - t, 0.88) * tierWave * 1.07;

        this.garlandNodes.push({
          t,
          strand,
          baseAngle,
          radiusFactor,
          char: GARLAND_CHARS[i % GARLAND_CHARS.length],
          phase: i * 0.28,
        });
      }

      // Trunk nodes
      for (let r = 0; r < 18; r++) {
        this.trunkNodes.push({
          t: -0.015 - (r / 18) * 0.075,
          baseAngle: (r / 18) * Math.PI * 2,
          radiusFactor: 0.1,
          char: r % 2 === 0 ? '|' : '#',
          phase: r * 0.5,
        });
      }
    }

    _initAtmosphere() {
      this.bokeh = [];
      for (let i = 0; i < 15; i++) {
        this.bokeh.push({
          x: Math.random(),
          y: Math.random(),
          vx: (Math.random() - 0.5) * 0.00018,
          vy: (Math.random() - 0.5) * 0.00014,
          radius: 48 + Math.random() * 82,
          alpha: 0.04 + Math.random() * 0.055,
          colorIdx: i % 3,
          phase: Math.random() * Math.PI * 2,
        });
      }

      this.snow = [];
      for (let i = 0; i < 115; i++) {
        const layerRoll = Math.random();
        let layer = 1;
        if (layerRoll < 0.42) layer = 0;
        else if (layerRoll > 0.84) layer = 2;

        this.snow.push({
          layer,
          x: Math.random(),
          y: Math.random(),
          speedY: layer === 0 ? 0.00022 : layer === 1 ? 0.00058 : 0.00095,
          driftPhase: Math.random() * Math.PI * 2,
          driftAmp: layer === 0 ? 0.00008 : layer === 1 ? 0.0003 : 0.00065,
          char:
            layer === 0
              ? '·'
              : layer === 1
                ? SNOW_CHARS_MID[i % SNOW_CHARS_MID.length]
                : SNOW_CHARS_FORE[i % SNOW_CHARS_FORE.length],
          alpha: layer === 0 ? 0.16 + Math.random() * 0.16 : layer === 1 ? 0.3 + Math.random() * 0.3 : 0.48 + Math.random() * 0.3,
          size: layer === 0 ? 9 + Math.random() * 3 : layer === 1 ? 12 + Math.random() * 4 : 17 + Math.random() * 5,
        });
      }

      this.fireflies = [];
      for (let i = 0; i < 18; i++) {
        this.fireflies.push({
          t: 0.08 + Math.random() * 0.86,
          angle: Math.random() * Math.PI * 2,
          orbitSpeed: (0.004 + Math.random() * 0.007) * (Math.random() > 0.5 ? 1 : -1),
          radiusMult: 1.15 + Math.random() * 0.35,
          bobPhase: Math.random() * Math.PI * 2,
          phase: Math.random() * Math.PI * 2,
        });
      }
    }

    setBloomMessage(msg) {
      this.bloomMessage = typeof msg === 'string' ? msg.trim() : '';
    }

    getTreeMetrics(width, height) {
      const isPortrait = width < height * 0.85;
      const treeHeight = height * (isPortrait ? 0.58 : 0.72) * this.view.scale;
      const maxRadius = Math.min(
        width * (isPortrait ? 0.32 : 0.25) * this.view.scale,
        treeHeight * 0.44
      );
      const centerX = width * (0.5 + this.view.panX);
      const midY = height * ((isPortrait ? 0.455 : 0.485) + this.view.panY);
      const topY = midY - treeHeight * 0.5;
      const bottomY = midY + treeHeight * 0.5;
      return { width, height, centerX, midY, topY, bottomY, treeHeight, maxRadius };
    }

    projectPoint(t, angle, radiusFactor, metrics) {
      const r = radiusFactor * metrics.maxRadius;
      const x3d = Math.cos(angle) * r;
      const z0 = Math.sin(angle) * r;
      const yLocal = lerp(metrics.treeHeight * 0.5, -metrics.treeHeight * 0.5, t);

      const cosT = Math.cos(this.view.tilt);
      const sinT = Math.sin(this.view.tilt);
      const yTilted = yLocal * cosT - z0 * sinT;
      const zTilted = yLocal * sinT + z0 * cosT;

      const cameraDist = 780;
      const scale = cameraDist / Math.max(120, cameraDist - zTilted);
      const screenX = metrics.centerX + x3d * scale;
      const screenY = metrics.midY + yTilted * scale;

      const depthNorm = clamp((z0 + metrics.maxRadius) / (2 * metrics.maxRadius || 1), 0, 1);
      return { x: screenX, y: screenY, z: zTilted, scale, depthNorm };
    }

    spawnBurst(x, y, colorCss, count, speedScale = 1, chars = ['✦', '*', '·', '+']) {
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = (1.2 + Math.random() * 3.8) * speedScale;
        this.particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.5 * speedScale,
          gravity: 0.045,
          life: 1,
          decay: 0.016 + Math.random() * 0.02,
          char: chars[i % chars.length],
          color: colorCss,
          size: 12 + Math.random() * 7,
          glow: true,
        });
      }
    }

    spawnTrail(x, y) {
      const chars = ['✦', '·', '*'];
      const gColor = rgbStr(this.activePalette.garland);
      for (let i = 0; i < 2; i++) {
        this.particles.push({
          x: x + (Math.random() - 0.5) * 14,
          y: y + (Math.random() - 0.5) * 14,
          vx: (Math.random() - 0.5) * 0.85,
          vy: (Math.random() - 0.5) * 0.85 - 0.35,
          gravity: 0.01,
          life: 1,
          decay: 0.03 + Math.random() * 0.02,
          char: chars[Math.floor(Math.random() * chars.length)],
          color: Math.random() > 0.3 ? gColor : '#fff6d6',
          size: 12 + Math.random() * 6,
          glow: true,
        });
      }
    }

    spawnEmber(metrics) {
      const t = Math.random() * 0.96;
      const angle = Math.random() * Math.PI * 2;
      const pos = this.projectPoint(t, angle, Math.pow(1 - t, 0.88), metrics);
      const c =
        Math.random() > 0.3
          ? this.activePalette.garland
          : this.activePalette.ornaments[Math.floor(Math.random() * 4)];
      this.particles.push({
        x: pos.x + (Math.random() - 0.5) * 32,
        y: pos.y,
        vx: (Math.random() - 0.5) * 1.6,
        vy: -1.4 - Math.random() * 2.3,
        gravity: -0.02,
        life: 1,
        decay: 0.012 + Math.random() * 0.014,
        char: Math.random() > 0.35 ? '✦' : '·',
        color: rgbStr(c),
        size: 12 + Math.random() * 8,
        glow: true,
      });
    }

    scatterReset(width, height) {
      const metrics = this.getTreeMetrics(width, height);

      for (let i = 0; i < this.nodes.length; i += 3) {
        const node = this.nodes[i];
        if (node.t > this.buildProgress) continue;
        const pos = this.projectPoint(node.t, node.baseAngle + this.rotation, node.radiusFactor, metrics);
        const dx = pos.x - metrics.centerX;
        const dy = pos.y - metrics.midY;
        const len = Math.max(20, Math.hypot(dx, dy));
        const speed = 2.5 + Math.random() * 4.5;
        this.particles.push({
          x: pos.x,
          y: pos.y,
          vx: (dx / len) * speed + (Math.random() - 0.5) * 2,
          vy: (dy / len) * speed - 1.2,
          gravity: 0.08,
          life: 1,
          decay: 0.015 + Math.random() * 0.012,
          char: node.char,
          color: rgbStr(this.activePalette.mid),
          size: 13,
          glow: true,
        });
      }

      for (const orn of this.snappedOrnaments) {
        const pos = this.projectPoint(orn.t, orn.baseAngle + this.rotation, orn.radiusFactor, metrics);
        this.spawnBurst(pos.x, pos.y, rgbStr(this.activePalette.ornaments[orn.paletteIdx]), 8, 1.3);
      }

      this.stage = STAGES.BUILD;
      this.buildProgress = 0;
      this.targetBuildProgress = 0;
      this.garlandProgress = 0;
      this.targetGarlandProgress = 0;
      this.showGarland = true;
      this.garlandWaveUntil = 0;
      this.starRevealed = false;
      this.snappedOrnaments = [];
      this.fallingOrnaments = [];
      this.heldOrnament = null;
      this.lockBloom = false;
      this.bloomIntensity = 0;
    }

    update(dt, time, width, height, gestures) {
      const dtScale = clamp(dt / 16.667, 0.2, 2.5);
      const metrics = this.getTreeMetrics(width, height);

      this._lerpPalette(dtScale);

      this.rotation += (0.01 + this.bloomIntensity * 0.007) * this.view.spinSpeed * dtScale;

      for (const b of this.bokeh) {
        b.x += b.vx * dtScale;
        b.y += b.vy * dtScale;
        if (b.x < -0.15) b.x = 1.15;
        if (b.x > 1.15) b.x = -0.15;
        if (b.y < -0.15) b.y = 1.15;
        if (b.y > 1.15) b.y = -0.15;
      }

      const windX = gestures.hasHand ? clamp(gestures.handVelocity.x * 0.45, -0.004, 0.004) : 0;
      const windY = gestures.hasHand ? clamp(gestures.handVelocity.y * 0.25, -0.002, 0.003) : 0;

      for (const flake of this.snow) {
        const layerWind = flake.layer === 0 ? 0.2 : flake.layer === 1 ? 0.7 : 1.25;
        flake.y += (flake.speedY + windY * layerWind) * dtScale;
        flake.x +=
          (Math.sin(time * (0.7 + flake.layer * 0.25) + flake.driftPhase) * flake.driftAmp +
            windX * layerWind) *
          dtScale;
        if (flake.y > 1.03) {
          flake.y = -0.03;
          flake.x = Math.random();
        }
        if (flake.x > 1.03) flake.x = -0.03;
        if (flake.x < -0.03) flake.x = 1.03;
      }

      if (time >= this.nextShootingStarAt) {
        this.nextShootingStarAt = time + 6 + Math.random() * 4;
        const fromLeft = Math.random() > 0.35;
        this.shootingStars.push({
          x: fromLeft ? width * (0.05 + Math.random() * 0.35) : width * (0.6 + Math.random() * 0.35),
          y: height * (0.04 + Math.random() * 0.22),
          vx: (fromLeft ? 1 : -1) * (9 + Math.random() * 5),
          vy: 2.2 + Math.random() * 2.5,
          life: 1,
          decay: 0.022 + Math.random() * 0.01,
        });
      }

      for (let i = this.shootingStars.length - 1; i >= 0; i--) {
        const s = this.shootingStars[i];
        s.x += s.vx * dtScale;
        s.y += s.vy * dtScale;
        s.life -= s.decay * dtScale;
        if (s.life <= 0) this.shootingStars.splice(i, 1);
      }

      if (this.starRevealed) {
        for (const f of this.fireflies) {
          f.angle += f.orbitSpeed * dtScale;
        }
      }

      gestures.isDraggingOrnament = !!this.heldOrnament;

      // Stage 1: Swirl to Build
      if (this.stage === STAGES.BUILD) {
        if (gestures.hasHand && gestures.isPointing && !gestures.detectedUtilityPose && !gestures.utilityPose) {
          const tipX = gestures.indexTip.x * width;
          const tipY = gestures.indexTip.y * height;
          this.spawnTrail(tipX, tipY);

          if (gestures.swirlEnergy > 0.015) {
            this.targetBuildProgress = clamp(
              this.targetBuildProgress + gestures.swirlEnergy * 0.032 * dtScale,
              0,
              1
            );
          }
        }

        this.buildProgress = lerp(this.buildProgress, this.targetBuildProgress, 0.14 * dtScale);

        if (this.buildProgress >= 0.992 && !this.starRevealed) {
          this.buildProgress = 1;
          this.targetBuildProgress = 1;
          this.starRevealed = true;
          this.stage = STAGES.GARLAND;

          const starPos = this.projectPoint(1.045, 0, 0, metrics);
          this.spawnBurst(starPos.x, starPos.y, rgbStr(this.activePalette.star), 40, 1.5, ['★', '✦', '*', '+']);
          this.callbacks.onStarReveal && this.callbacks.onStarReveal();
        }
      } else if (this.stage === STAGES.GARLAND) {
        // Stage 2: Swirl to Wrap Garland
        if (gestures.hasHand && gestures.isPointing && !gestures.detectedUtilityPose && !gestures.utilityPose) {
          const tipX = gestures.indexTip.x * width;
          const tipY = gestures.indexTip.y * height;
          this.spawnTrail(tipX, tipY);

          if (gestures.swirlEnergy > 0.015) {
            this.targetGarlandProgress = clamp(
              this.targetGarlandProgress + gestures.swirlEnergy * 0.036 * dtScale,
              0,
              1
            );
          }
        }

        this.garlandProgress = lerp(this.garlandProgress, this.targetGarlandProgress, 0.14 * dtScale);

        // Allow pinching early to jump straight to ornaments
        if (gestures.hasHand && gestures.isPinching && !gestures.isOpenPalm) {
          this.stage = STAGES.DECORATE;
        } else if (this.garlandProgress >= 0.992) {
          this.garlandProgress = 1;
          this.targetGarlandProgress = 1;
          this.garlandWaveUntil = time + 2.0;
          this.stage = STAGES.DECORATE;
          this.callbacks.onOrnamentSnap && this.callbacks.onOrnamentSnap();
        }
      } else {
        // Stage 3 & 4: Decorate & Bloom
        if (gestures.hasHand && gestures.isPinching && !gestures.isOpenPalm) {
          const px = gestures.pinchMid.x * width;
          const py = gestures.pinchMid.y * height;
          if (!this.heldOrnament) {
            this.heldOrnament = {
              x: px,
              y: py,
              char: ORNAMENT_CHARS[Math.floor(Math.random() * ORNAMENT_CHARS.length)],
              paletteIdx: Math.floor(Math.random() * 4),
            };
          } else {
            this.heldOrnament.x = lerp(this.heldOrnament.x, px, 0.45);
            this.heldOrnament.y = lerp(this.heldOrnament.y, py, 0.45);
          }
        } else if (this.heldOrnament) {
          const ox = this.heldOrnament.x;
          const oy = this.heldOrnament.y;
          const nearX = Math.abs(ox - metrics.centerX) < metrics.maxRadius * 1.45 + 75;
          const nearY = oy >= metrics.topY - 75 && oy <= metrics.bottomY + 75;
          const ornColor = rgbStr(this.activePalette.ornaments[this.heldOrnament.paletteIdx]);

          if (nearX && nearY) {
            let bestNode = this.nodes[0];
            let bestDist = Infinity;
            for (const node of this.nodes) {
              if (node.radialDepth < 0.55) continue;
              const p = this.projectPoint(node.t, node.baseAngle + this.rotation, node.radiusFactor, metrics);
              const d = Math.hypot(p.x - ox, p.y - oy);
              if (d < bestDist) {
                bestDist = d;
                bestNode = node;
              }
            }

            this.fallingOrnaments.push({
              x: ox,
              y: oy,
              vx: (metrics.centerX - ox) * 0.02,
              vy: 1.5,
              char: this.heldOrnament.char,
              paletteIdx: this.heldOrnament.paletteIdx,
              targetNode: bestNode,
              progress: 0,
            });
          } else {
            this.spawnBurst(ox, oy, ornColor, 6, 0.6);
          }
          this.heldOrnament = null;
        }

        for (let i = this.fallingOrnaments.length - 1; i >= 0; i--) {
          const fo = this.fallingOrnaments[i];
          const targetPos = this.projectPoint(
            fo.targetNode.t,
            fo.targetNode.baseAngle + this.rotation,
            fo.targetNode.radiusFactor,
            metrics
          );

          fo.vy += 0.28 * dtScale;
          fo.x += fo.vx * dtScale;
          fo.y += fo.vy * dtScale;

          fo.progress = Math.min(1, fo.progress + 0.075 * dtScale);
          fo.x = lerp(fo.x, targetPos.x, 0.16 * dtScale + fo.progress * 0.25);
          fo.y = lerp(fo.y, targetPos.y, 0.16 * dtScale + fo.progress * 0.25);

          const distToTarget = Math.hypot(fo.x - targetPos.x, fo.y - targetPos.y);
          if (distToTarget < 10 || fo.progress >= 0.98) {
            this.snappedOrnaments.push({
              t: fo.targetNode.t,
              baseAngle: fo.targetNode.baseAngle,
              radiusFactor: fo.targetNode.radiusFactor * 1.07,
              char: fo.char,
              paletteIdx: fo.paletteIdx,
              phase: Math.random() * Math.PI * 2,
            });
            const ornColor = rgbStr(this.activePalette.ornaments[fo.paletteIdx]);
            this.spawnBurst(targetPos.x, targetPos.y, ornColor, 14, 0.9, ['✦', '·', '*']);
            this.callbacks.onOrnamentSnap && this.callbacks.onOrnamentSnap();
            this.fallingOrnaments.splice(i, 1);
          }
        }

        // Stage 3: Bloom & Super-Glow (2-hand spread or Lock Bloom)
        const targetBloom = this.lockBloom ? 1 : gestures.twoHandBloom;
        this.bloomIntensity = lerp(this.bloomIntensity, targetBloom, 0.09 * dtScale);
        if (this.bloomIntensity < 0.005) this.bloomIntensity = 0;

        this.stage = this.bloomIntensity > 0.12 ? STAGES.BLOOM : STAGES.DECORATE;

        // Rising golden embers during Bloom
        if (this.bloomIntensity > 0.15) {
          const spawnChance = this.bloomIntensity * 1.2;
          if (Math.random() < spawnChance) this.spawnEmber(metrics);
          if (spawnChance > 0.8 && Math.random() < 0.4) this.spawnEmber(metrics);
        }
      }

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.x += p.vx * dtScale;
        p.y += p.vy * dtScale;
        p.vy += p.gravity * dtScale;
        p.life -= p.decay * dtScale;
        if (p.life <= 0) this.particles.splice(i, 1);
      }
    }

    _drawBauble(ctx, x, y, size, char, colorRgb, alpha, bloom, isBloomPass = false) {
      const colorCss = rgbStr(colorRgb);
      const haloRadius = size * (0.95 + bloom * 0.4);

      const halo = ctx.createRadialGradient(x, y, 1, x, y, haloRadius);
      halo.addColorStop(0, rgbStr(colorRgb, (0.45 + bloom * 0.3) * alpha));
      halo.addColorStop(0.55, rgbStr(colorRgb, (0.16 + bloom * 0.2) * alpha));
      halo.addColorStop(1, rgbStr(colorRgb, 0));
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(x, y, haloRadius, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = clamp(alpha * (1 + bloom * 0.22), 0, 1);
      ctx.fillStyle = colorCss;
      if (!isBloomPass) {
        ctx.shadowColor = colorCss;
        ctx.shadowBlur = 24 + bloom * 16;
      } else {
        ctx.shadowBlur = 0;
      }
      ctx.font = `700 ${Math.round(size)}px "JetBrains Mono", "Courier New", monospace`;
      ctx.fillText(char, x, y);

      if (!isBloomPass) {
        ctx.shadowBlur = 0;
        ctx.globalAlpha = clamp(alpha * 0.92, 0, 1);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(x - size * 0.17, y - size * 0.17, Math.max(1.4, size * 0.085), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    _renderBloomBuffer(bCtx, time, metrics, drawList, bloom, pal) {
      bCtx.textAlign = 'center';
      bCtx.textBaseline = 'middle';
      bCtx.shadowBlur = 0;

      const baseFoliageSize = 14 * this.view.scale;
      const baseBaubleSize = 31 * this.view.scale;

      // Draw only ornaments, bright garland points, and star onto 20%-res bloomCanvas
      for (const item of drawList) {
        if (item.kind === 'ornament') {
          bCtx.globalAlpha = item.alpha;
          bCtx.fillStyle = rgbStr(item.colorRgb);
          bCtx.font = `700 ${Math.round(Math.max(18, baseBaubleSize * item.scale))}px "JetBrains Mono", "Courier New", monospace`;
          bCtx.fillText(item.char, item.x, item.y);
        } else if (item.kind === 'garland' && item.depthNorm > 0.42) {
          bCtx.globalAlpha = item.alpha;
          bCtx.fillStyle = item.color;
          bCtx.font = `${Math.max(8, Math.round(baseFoliageSize * item.scale))}px "JetBrains Mono", "Courier New", monospace`;
          bCtx.fillText(item.char, item.x, item.y);
        }
      }

      if (this.starRevealed) {
        const starPos = this.projectPoint(1.045, 0, 0, metrics);
        const pulse = 1 + 0.12 * Math.sin(time * (3.2 + bloom * 4));
        bCtx.globalAlpha = 1;
        bCtx.fillStyle = rgbStr(pal.star);
        bCtx.font = `700 ${Math.round(28 * pulse * this.view.scale)}px "JetBrains Mono", "Courier New", monospace`;
        bCtx.fillText('★', starPos.x, starPos.y);
      }

      this._drawBloomMessage(bCtx, metrics, bloom, pal, true);
    }

    _drawBloomMessage(targetCtx, metrics, bloom, pal, isBloomPass = false) {
      const text = this.bloomMessage;
      if (!text || bloom <= 0.15) return;

      const w = metrics.width || 800;
      const h = metrics.height || 600;
      const rawT = Math.min(1, (bloom - 0.15) / 0.65);
      const ease = 1 - Math.pow(1 - rawT, 3);
      const yFloat = (1 - ease) * 10;

      const trunkBaseY = this.projectPoint(-0.095, 0, 0, metrics).y;
      const baseBottom = trunkBaseY + 32;
      const msgY = Math.min(h - 24, baseBottom) + yFloat;

      const isPortrait = w < h * 0.85;
      const baseSize = isPortrait ? w * 0.044 : w * 0.022;
      const fontSize = Math.round(Math.max(15, Math.min(28, baseSize * Math.max(0.82, this.view.scale))));

      // Warm champagne gold / soft white blended with active theme star color
      const r = Math.round(lerp(255, pal.star[0], 0.55));
      const g = Math.round(lerp(246, pal.star[1], 0.55));
      const b = Math.round(lerp(224, pal.star[2], 0.55));

      targetCtx.save();
      targetCtx.textAlign = 'center';
      targetCtx.textBaseline = 'middle';
      targetCtx.font = `400 ${fontSize}px Georgia, "Playfair Display", serif`;
      if ('letterSpacing' in targetCtx) {
        targetCtx.letterSpacing = `${(2 + ease * 4.5).toFixed(2)}px`;
      }

      targetCtx.globalAlpha = isBloomPass ? ease * 0.85 : ease * 0.96;
      targetCtx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      if (!isBloomPass) {
        targetCtx.shadowColor = `rgba(${r}, ${g}, ${b}, ${(0.45 * ease).toFixed(2)})`;
        targetCtx.shadowBlur = 12 * ease;
      } else {
        targetCtx.shadowBlur = 0;
      }

      targetCtx.fillText(`✦  ${text}  ✦`, metrics.centerX, msgY);
      targetCtx.restore();
    }

    _renderLuminousElements(targetCtx, time, metrics, drawList, bloom, pal) {
      targetCtx.textAlign = 'center';
      targetCtx.textBaseline = 'middle';

      const baseFoliageSize = 14 * this.view.scale;
      const baseBaubleSize = 31 * this.view.scale;

      // Avoid setting shadowBlur on individual foliage characters for locked 60 FPS
      targetCtx.shadowBlur = 0;

      for (const item of drawList) {
        if (item.kind === 'ornament') {
          this._drawBauble(
            targetCtx,
            item.x,
            item.y,
            Math.max(18, baseBaubleSize * item.scale),
            item.char,
            item.colorRgb,
            item.alpha,
            bloom,
            false
          );
          targetCtx.shadowBlur = 0;
          continue;
        }

        targetCtx.globalAlpha = item.alpha;
        targetCtx.fillStyle = item.color;
        const fontSize = Math.max(8, Math.round(baseFoliageSize * item.scale));
        targetCtx.font = `${fontSize}px "JetBrains Mono", "Courier New", monospace`;
        targetCtx.fillText(item.char, item.x, item.y);
      }

      // Refined Crystal Star Topper (50% smaller outer halo + thin crisp cross-flare)
      if (this.starRevealed) {
        const starPos = this.projectPoint(1.045, 0, 0, metrics);
        const pulse = 1 + 0.12 * Math.sin(time * (3.2 + bloom * 4));
        const haloRadius = (17 + bloom * 22) * pulse * this.view.scale;
        const starRgb = pal.star;

        const grad = targetCtx.createRadialGradient(
          starPos.x,
          starPos.y,
          1,
          starPos.x,
          starPos.y,
          haloRadius
        );
        grad.addColorStop(0, rgbStr(starRgb, 0.72 + bloom * 0.2));
        grad.addColorStop(0.5, rgbStr(pal.garland, 0.22 + bloom * 0.25));
        grad.addColorStop(1, rgbStr(pal.garland, 0));

        targetCtx.globalAlpha = 1;
        targetCtx.fillStyle = grad;
        targetCtx.shadowBlur = 0;
        targetCtx.beginPath();
        targetCtx.arc(starPos.x, starPos.y, haloRadius, 0, Math.PI * 2);
        targetCtx.fill();

        // Thin rotating 4-point crystal flare
        targetCtx.save();
        targetCtx.translate(starPos.x, starPos.y);
        targetCtx.rotate(time * 0.45);
        const flareLen = (18 + bloom * 22) * pulse * this.view.scale;
        targetCtx.strokeStyle = rgbStr(starRgb, 0.5 + bloom * 0.35);
        targetCtx.lineWidth = 1.1;
        targetCtx.beginPath();
        targetCtx.moveTo(-flareLen, 0);
        targetCtx.lineTo(flareLen, 0);
        targetCtx.moveTo(0, -flareLen);
        targetCtx.lineTo(0, flareLen);
        targetCtx.stroke();
        targetCtx.restore();

        // Thin crisp cross-flare streaks during Bloom
        if (bloom > 0.04) {
          const hLen = (38 + bloom * 85) * pulse * this.view.scale;
          const vLen = (28 + bloom * 58) * pulse * this.view.scale;

          const hGrad = targetCtx.createLinearGradient(starPos.x - hLen, starPos.y, starPos.x + hLen, starPos.y);
          hGrad.addColorStop(0, rgbStr(pal.garland, 0));
          hGrad.addColorStop(0.5, rgbStr(starRgb, 0.7 * bloom));
          hGrad.addColorStop(1, rgbStr(pal.garland, 0));
          targetCtx.strokeStyle = hGrad;
          targetCtx.lineWidth = 1.25;
          targetCtx.beginPath();
          targetCtx.moveTo(starPos.x - hLen, starPos.y);
          targetCtx.lineTo(starPos.x + hLen, starPos.y);
          targetCtx.stroke();

          const vGrad = targetCtx.createLinearGradient(starPos.x, starPos.y - vLen, starPos.x, starPos.y + vLen);
          vGrad.addColorStop(0, rgbStr(pal.garland, 0));
          vGrad.addColorStop(0.5, rgbStr(starRgb, 0.58 * bloom));
          vGrad.addColorStop(1, rgbStr(pal.garland, 0));
          targetCtx.strokeStyle = vGrad;
          targetCtx.lineWidth = 1.15;
          targetCtx.beginPath();
          targetCtx.moveTo(starPos.x, starPos.y - vLen);
          targetCtx.lineTo(starPos.x, starPos.y + vLen);
          targetCtx.stroke();
        }

        targetCtx.fillStyle = '#ffffff';
        targetCtx.shadowColor = rgbStr(starRgb);
        targetCtx.shadowBlur = 12 + bloom * 14;
        targetCtx.font = `700 ${Math.round(25 * pulse * this.view.scale)}px "JetBrains Mono", "Courier New", monospace`;
        targetCtx.fillText('★', starPos.x, starPos.y);
        targetCtx.shadowBlur = 0;
      }
    }

    render(ctx, time, width, height, gestures, options = {}) {
      const metrics = this.getTreeMetrics(width, height);
      const bloom = this.bloomIntensity;
      const pal = this.activePalette;

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // 1. Dreamy Bokeh Background
      ctx.save();
      ctx.shadowBlur = 0;
      for (const b of this.bokeh) {
        const bx = b.x * width;
        const by = b.y * height;
        const c = pal.bokeh[b.colorIdx];
        const pulseAlpha = b.alpha * (0.82 + 0.18 * Math.sin(time * 0.6 + b.phase)) * (1 + bloom * 0.5);
        const grad = ctx.createRadialGradient(bx, by, 0, bx, by, b.radius);
        grad.addColorStop(0, rgbStr(c, pulseAlpha));
        grad.addColorStop(0.55, rgbStr(c, pulseAlpha * 0.45));
        grad.addColorStop(1, rgbStr(c, 0));
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(bx, by, b.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 2. Soft Warm Radial Aura & Subtle Translucent Light Rays Behind Tree (max opacity 0.06)
      if (bloom > 0.02) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        const auraRadius = Math.max(metrics.treeHeight * 0.65, metrics.maxRadius * 1.9);
        const treeAura = ctx.createRadialGradient(
          metrics.centerX,
          metrics.midY,
          12,
          metrics.centerX,
          metrics.midY,
          auraRadius
        );
        treeAura.addColorStop(0, rgbStr(pal.garland, 0.09 * bloom));
        treeAura.addColorStop(0.5, rgbStr(pal.mid, 0.05 * bloom));
        treeAura.addColorStop(1, rgbStr(pal.core, 0));
        ctx.fillStyle = treeAura;
        ctx.beginPath();
        ctx.arc(metrics.centerX, metrics.midY, auraRadius, 0, Math.PI * 2);
        ctx.fill();

        const rayCount = 7;
        const maxRayLen = Math.max(width, height) * 0.55;
        for (let i = 0; i < rayCount; i++) {
          const angle = (i / rayCount) * Math.PI * 2 + time * 0.06;
          const spread = 0.14;
          const grad = ctx.createRadialGradient(
            metrics.centerX,
            metrics.midY,
            16,
            metrics.centerX,
            metrics.midY,
            maxRayLen
          );
          grad.addColorStop(0, rgbStr(pal.wave, 0.06 * bloom));
          grad.addColorStop(0.45, rgbStr(pal.wave, 0.025 * bloom));
          grad.addColorStop(1, rgbStr(pal.wave, 0));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(metrics.centerX, metrics.midY);
          ctx.arc(metrics.centerX, metrics.midY, maxRayLen, angle - spread, angle + spread);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      // 3. Shooting Stars
      if (this.shootingStars.length > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (const s of this.shootingStars) {
          const tailX = s.x - s.vx * 6.5;
          const tailY = s.y - s.vy * 6.5;
          const grad = ctx.createLinearGradient(s.x, s.y, tailX, tailY);
          grad.addColorStop(0, rgbStr(pal.star, 0.9 * s.life));
          grad.addColorStop(1, rgbStr(pal.star, 0));
          ctx.strokeStyle = grad;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(s.x, s.y);
          ctx.lineTo(tailX, tailY);
          ctx.stroke();

          ctx.fillStyle = rgbStr(pal.star, s.life);
          ctx.font = '12px "JetBrains Mono", monospace';
          ctx.fillText('✦', s.x, s.y);
        }
        ctx.restore();
      }

      // 4. Layered Parallax Snow (Layers 0 & 1 behind tree)
      ctx.save();
      ctx.shadowBlur = 0;
      for (const flake of this.snow) {
        if (flake.layer === 2) continue;
        ctx.globalAlpha = flake.alpha;
        ctx.fillStyle = '#d8ecff';
        ctx.font = `${Math.round(flake.size)}px "JetBrains Mono", "Courier New", monospace`;
        ctx.fillText(flake.char, flake.x * width, flake.y * height);
      }
      ctx.restore();

      // 5. Glowing Base Snow-Mist Aura & Ground Reflection
      if (this.buildProgress > 0.05) {
        const baseAlpha = clamp((this.buildProgress - 0.05) * 2.5, 0, 1);
        const basePos = this.projectPoint(-0.095, 0, 0, metrics);
        const auraR = metrics.maxRadius * (1.28 + bloom * 0.28);

        ctx.save();
        ctx.translate(basePos.x, basePos.y);
        ctx.scale(1, 0.24);
        const auraGrad = ctx.createRadialGradient(0, 0, 4, 0, 0, auraR);
        auraGrad.addColorStop(0, rgbStr(pal.mid, (0.18 + bloom * 0.22) * baseAlpha));
        auraGrad.addColorStop(0.5, rgbStr(pal.garland, (0.07 + bloom * 0.12) * baseAlpha));
        auraGrad.addColorStop(1, rgbStr(pal.core, 0));
        ctx.fillStyle = auraGrad;
        ctx.beginPath();
        ctx.arc(0, 0, auraR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 16; i++) {
          const rx = basePos.x + Math.sin(i * 1.7 + this.rotation * 0.6) * metrics.maxRadius * 0.72;
          const ry = basePos.y + 4 + (i % 3) * 6;
          const rAlpha = (0.08 + bloom * 0.14) * baseAlpha * (0.6 + 0.4 * Math.sin(time * 2 + i));
          ctx.globalAlpha = rAlpha;
          ctx.fillStyle = i % 2 === 0 ? rgbStr(pal.garland) : rgbStr(pal.mid);
          ctx.font = '10px "JetBrains Mono", monospace';
          ctx.fillText('·', rx, ry);
        }
        ctx.restore();
      }

      // 6. Collect Depth-Sorted Drawables
      const drawList = [];

      if (this.buildProgress > 0.04) {
        const trunkAlpha = clamp((this.buildProgress - 0.04) * 5, 0, 1);
        for (const tn of this.trunkNodes) {
          const p = this.projectPoint(tn.t, tn.baseAngle + this.rotation, tn.radiusFactor, metrics);
          drawList.push({
            kind: 'trunk',
            x: p.x,
            y: p.y,
            z: p.z,
            scale: p.scale,
            depthNorm: p.depthNorm,
            char: tn.char,
            color: '#9e7047',
            alpha: trunkAlpha * (0.22 + p.depthNorm * 0.55),
          });
        }
      }

      for (const node of this.nodes) {
        if (node.t > this.buildProgress) continue;
        const p = this.projectPoint(node.t, node.baseAngle + this.rotation, node.radiusFactor, metrics);

        const frontierDist = this.buildProgress - node.t;
        const isFrontier = this.stage === STAGES.BUILD && frontierDist < 0.065;

        let wave = 0;
        if (bloom > 0.02) {
          const wavePhase = node.t * 2.6 - time * 2.2;
          wave = Math.pow(Math.max(0, Math.sin(wavePhase * Math.PI)), 3.2) * bloom;
        }

        let baseRgb;
        if (node.radialDepth < 0.52) {
          baseRgb = lerpRgb(pal.core, pal.mid, node.radialDepth / 0.52);
        } else {
          baseRgb = lerpRgb(pal.mid, pal.tip, (node.radialDepth - 0.52) / 0.48);
        }

        if (isFrontier) {
          baseRgb = lerpRgb(baseRgb, pal.garland, 0.85);
        } else if (wave > 0.05) {
          baseRgb = lerpRgb(baseRgb, pal.wave, clamp(wave * 1.1, 0, 1));
        }

        const shimmer = 0.86 + 0.14 * Math.sin(time * (2.4 + bloom * 4) + node.phase);
        const depthAlpha =
          p.depthNorm < 0.45
            ? lerp(0.14, 0.30, p.depthNorm / 0.45)
            : lerp(0.36, 0.96, (p.depthNorm - 0.45) / 0.55);
        const frontSizeBoost = p.depthNorm > 0.5 ? 1 + (p.depthNorm - 0.5) * 0.28 : 0.86;

        drawList.push({
          kind: 'tree',
          x: p.x,
          y: p.y,
          z: p.z,
          scale: p.scale * node.sizeJitter * frontSizeBoost * (isFrontier ? 1.24 : 1 + wave * 0.2),
          depthNorm: p.depthNorm,
          char: node.char,
          color: rgbStr(baseRgb),
          alpha: clamp(depthAlpha * shimmer + wave * 0.35, 0.12, 1),
          wave,
          isFrontier,
        });
      }

      if (this.showGarland && this.garlandProgress > 0.005) {
        const waveActive = time < this.garlandWaveUntil;
        const waveHead = waveActive ? 1 - (this.garlandWaveUntil - time) / 2.0 : -1;

        for (const gn of this.garlandNodes) {
          if (gn.t > this.garlandProgress) continue;
          const p = this.projectPoint(gn.t, gn.baseAngle + this.rotation, gn.radiusFactor, metrics);
          const twinkle = 0.65 + 0.35 * Math.sin(time * (4.2 + bloom * 6) + gn.phase);

          let waveBoost = 0;
          if (waveActive) {
            const distToWave = Math.abs(gn.t - waveHead);
            if (distToWave < 0.14) {
              waveBoost = 1 - distToWave / 0.14;
            }
          }

          const gColor =
            waveBoost > 0.1
              ? lerpRgb(pal.garland, [255, 255, 255], waveBoost * 0.85)
              : bloom > 0.3
                ? lerpRgb(pal.garland, pal.wave, bloom * 0.45)
                : pal.garland;

          drawList.push({
            kind: 'garland',
            x: p.x,
            y: p.y,
            z: p.z + 3,
            scale: p.scale * (0.95 + bloom * 0.22 + waveBoost * 0.35),
            depthNorm: p.depthNorm,
            char: gn.char,
            color: rgbStr(gColor),
            alpha: clamp((0.22 + p.depthNorm * 0.78) * twinkle + waveBoost * 0.4, 0.16, 1),
          });
        }
      }

      for (const orn of this.snappedOrnaments) {
        const p = this.projectPoint(orn.t, orn.baseAngle + this.rotation, orn.radiusFactor, metrics);
        const bobY = Math.sin(time * 2.2 + orn.phase) * 2.2;
        const twinkle = 0.82 + 0.18 * Math.sin(time * (3.0 + bloom * 6.5) + orn.phase);
        const ornRgb = pal.ornaments[orn.paletteIdx];
        drawList.push({
          kind: 'ornament',
          x: p.x,
          y: p.y + bobY,
          z: p.z + 22,
          scale: p.scale * (1.0 + bloom * 0.14),
          depthNorm: p.depthNorm,
          char: orn.char,
          colorRgb: ornRgb,
          alpha: clamp((0.45 + p.depthNorm * 0.55) * twinkle, 0.35, 1),
        });
      }

      if (this.starRevealed) {
        for (const f of this.fireflies) {
          const bobT = f.t + Math.sin(time * 1.4 + f.bobPhase) * 0.025;
          const rFactor = Math.pow(1 - clamp(bobT, 0.05, 0.95), 0.88) * f.radiusMult;
          const p = this.projectPoint(bobT, f.angle, rFactor, metrics);
          const pulse = 0.35 + 0.65 * Math.pow(Math.sin(time * 2.2 + f.phase) * 0.5 + 0.5, 2);
          drawList.push({
            kind: 'firefly',
            x: p.x,
            y: p.y,
            z: p.z,
            scale: p.scale * 0.95,
            depthNorm: p.depthNorm,
            char: pulse > 0.75 ? '✦' : '·',
            color: rgbStr(pal.garland),
            alpha: pulse * (0.4 + p.depthNorm * 0.6),
          });
        }
      }

      drawList.sort((a, b) => a.z - b.z);

      // 7. Render Depth-Sorted Scene to Main Canvas
      ctx.save();
      if (bloom > 0.02) {
        ctx.globalCompositeOperation = 'lighter';
      }

      this._renderLuminousElements(ctx, time, metrics, drawList, bloom, pal);

      // 8. Falling & Held Bauble Ornaments
      for (const fo of this.fallingOrnaments) {
        this._drawBauble(
          ctx,
          fo.x,
          fo.y,
          Math.max(22, 30 * this.view.scale),
          fo.char,
          pal.ornaments[fo.paletteIdx],
          1,
          bloom,
          false
        );
      }

      if (this.heldOrnament) {
        const ho = this.heldOrnament;
        this._drawBauble(
          ctx,
          ho.x,
          ho.y,
          Math.max(26, 34 * this.view.scale),
          ho.char,
          pal.ornaments[ho.paletteIdx],
          1,
          bloom,
          false
        );
      }

      // 9. Particles (no shadowBlur for smooth 60 FPS)
      ctx.shadowBlur = 0;
      for (const p of this.particles) {
        ctx.globalAlpha = clamp(p.life, 0, 1);
        ctx.fillStyle = p.color;
        ctx.font = `${Math.round(p.size)}px "JetBrains Mono", "Courier New", monospace`;
        ctx.fillText(p.char, p.x, p.y);
      }

      ctx.restore();

      this._drawBloomMessage(ctx, metrics, bloom, pal, false);

      // 10. Zero-Lag 20%-Resolution Bilinear Offscreen Bloom (no ctx.filter blur)
      if (bloom > 0.01) {
        const { bw, bh } = this._ensureBloomSize(width, height);
        const bCtx = this.bloomCtx;
        bCtx.clearRect(0, 0, bw, bh);
        bCtx.save();
        bCtx.scale(0.2, 0.2);
        this._renderBloomBuffer(bCtx, time, metrics, drawList, bloom, pal);
        bCtx.restore();

        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.38 * bloom;
        ctx.drawImage(this.bloomCanvas, 0, 0, width, height);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        ctx.restore();
      }

      // 11. Foreground Swaying Snow (Layer 2)
      ctx.save();
      ctx.shadowBlur = 0;
      for (const flake of this.snow) {
        if (flake.layer !== 2) continue;
        ctx.globalAlpha = flake.alpha;
        ctx.fillStyle = '#eaf4ff';
        ctx.font = `${Math.round(flake.size)}px "JetBrains Mono", "Courier New", monospace`;
        ctx.fillText(flake.char, flake.x * width, flake.y * height);
      }
      ctx.restore();

      // 12. Hand Cursor / Fist Reset Countdown
      if (gestures.hasHand && !options.hideGestureUI) {
        this._renderHandFeedback(ctx, width, height, gestures);
      }
    }

    _renderHandFeedback(ctx, width, height, gestures) {
      ctx.save();

      // Subtle glowing energy arc between 2 hands during Spread-to-Bloom
      if (this.stage !== STAGES.BUILD && gestures.hasTwoHands) {
        const ax = gestures.twoHandPosA.x * width;
        const ay = gestures.twoHandPosA.y * height;
        const bx = gestures.twoHandPosB.x * width;
        const by = gestures.twoHandPosB.y * height;
        const gColor = rgbStr(this.activePalette.garland);
        const level = gestures.twoHandBloom;

        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = rgbStr(this.activePalette.garland, 0.25 + level * 0.45);
        ctx.lineWidth = 1.5 + level * 1.5;
        ctx.setLineDash([4, 6]);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = gColor;
        ctx.font = '700 16px "JetBrains Mono", monospace';
        ctx.fillText('✦', ax, ay);
        ctx.fillText('✦', bx, by);

        const midX = (ax + bx) * 0.5;
        const midY = (ay + by) * 0.5 - 14;
        ctx.font = '600 11px "Inter", sans-serif';
        ctx.fillText(`BLOOM ${Math.round(level * 100)}%`, midX, midY);
      }

      if ((this.stage === STAGES.BUILD || this.stage === STAGES.GARLAND) && gestures.isPointing && !gestures.detectedUtilityPose && !gestures.utilityPose) {
        const x = gestures.indexTip.x * width;
        const y = gestures.indexTip.y * height;
        const gColor = rgbStr(this.activePalette.garland);
        ctx.fillStyle = gColor;
        ctx.shadowColor = gColor;
        ctx.shadowBlur = 14;
        ctx.font = '700 18px "JetBrains Mono", "Courier New", monospace';
        ctx.fillText('✦', x, y);
      }

      const isUtilityFlashing = performance.now() < gestures.utilityFlashUntil && gestures.utilityFlashPose;
      const activeUtilityPose = isUtilityFlashing ? gestures.utilityFlashPose : gestures.utilityPose;

      if (activeUtilityPose) {
        const metaMap = {
          snapshot: { icon: '📸', label: 'SNAPSHOT', color: '#ffd166' },
          sound: { icon: '🎵', label: 'MUSIC', color: '#4cc9f0' },
          camera: { icon: '📷', label: 'CAMERA', color: '#52f7a0' },
          hideUi: { icon: '👁️', label: 'UI', color: '#c7b8ff' },
          record: { icon: '🔴', label: 'RECORD', color: '#ff4d6d' },
        };
        const meta = metaMap[activeUtilityPose];
        if (meta) {
          const anchor = gestures.middleMcp || gestures.palmCenter;
          const cx = anchor.x * width;
          const cy = anchor.y * height;
          const radius = isUtilityFlashing ? 37 : 34;
          const progress = isUtilityFlashing ? 1 : gestures.utilityHoldProgress;
          const ringColor = isUtilityFlashing ? '#fff6cc' : meta.color;

          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';

          ctx.beginPath();
          ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          ctx.fillStyle = isUtilityFlashing ? 'rgba(255, 215, 110, 0.28)' : 'rgba(10, 14, 24, 0.65)';
          ctx.fill();
          ctx.strokeStyle = isUtilityFlashing ? 'rgba(255, 246, 204, 0.7)' : 'rgba(255, 255, 255, 0.28)';
          ctx.lineWidth = 3;
          ctx.stroke();

          if (progress > 0.01) {
            ctx.beginPath();
            ctx.arc(
              cx,
              cy,
              radius,
              -Math.PI / 2,
              -Math.PI / 2 + Math.PI * 2 * progress
            );
            ctx.strokeStyle = ringColor;
            ctx.shadowColor = isUtilityFlashing ? '#ffd166' : meta.color;
            ctx.shadowBlur = isUtilityFlashing ? 26 : 16;
            ctx.lineWidth = isUtilityFlashing ? 5 : 4;
            ctx.lineCap = 'round';
            ctx.stroke();
          }

          ctx.shadowBlur = 0;
          ctx.font = '21px "Inter", sans-serif';
          ctx.fillText(meta.icon, cx, cy + 1);

          ctx.fillStyle = ringColor;
          ctx.font = '600 10.5px "Inter", sans-serif';
          ctx.fillText(meta.label, cx, cy + radius + 15);
        }
      }

      if (gestures.fistHoldProgress > 0.04) {
        const cx = gestures.palmCenter.x * width;
        const cy = gestures.palmCenter.y * height;
        const radius = 34;

        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 77, 109, 0.25)';
        ctx.lineWidth = 3;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(
          cx,
          cy,
          radius,
          -Math.PI / 2,
          -Math.PI / 2 + Math.PI * 2 * gestures.fistHoldProgress
        );
        ctx.strokeStyle = '#ff4d6d';
        ctx.shadowColor = '#ff4d6d';
        ctx.shadowBlur = 12;
        ctx.lineWidth = 3.5;
        ctx.stroke();

        ctx.fillStyle = '#ff4d6d';
        ctx.font = '600 11px "Inter", sans-serif';
        ctx.fillText('RESETTING', cx, cy + radius + 16);
      }

      ctx.restore();
    }
  }

  global.TreeScene = TreeScene;
  global.TREE_STAGES = STAGES;
})(window);

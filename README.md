# 🎄 3D Gesture ASCII Christmas Tree

An interactive, 60 FPS 3D ASCII Christmas tree sculpted and decorated entirely with real-time webcam hand gestures via MediaPipe Hands and HTML5 Canvas. Features procedural Web Audio Christmas music, hands-free canvas video recording, 9:16 vertical Reels/Shorts export, and zero-lag offscreen bloom.

🔗 **Live Demo:** [https://sayantani-aiml.github.io/ascii-christmas-tree/](https://sayantani-aiml.github.io/ascii-christmas-tree/)

---

## ✨ Key Features

- **4-Stage Gesture Flow:** Build the 3D ASCII foliage, wrap the glowing fairy-light garland, pinch-and-drop ornaments onto branches, and spread both hands to trigger Bloom.
- **Hands-Free Utility Shortcuts (0.35s Hold):** Take clean PNG snapshots, start/stop video recording with audio, toggle music, cycle camera backgrounds, and hide/show the HUD without touching your keyboard.
- **9:16 Vertical Mode (Reels/Shorts):** Switches `<canvas>` to a crisp centered 9:16 frame with no-stretch webcam center-cropping (`cover`), matching landmark projection, and auto-fitted tree proportions.
- **Custom Glowing Bloom Message:** Edit your message inside the `View` popover (`Merry Christmas` by default); it fades in beneath the tree with upward float, expanding letter-spacing, and matching 20%-res bloom glow.
- **4 Curated Themes:** Smoothly transition between *Classic Cozy*, *Winter Frost*, *Rose Champagne*, and *Northern Aurora*.
- **Cozy Web Audio Music Box & Custom MP3:** Built-in celesta/music-box synthesizer playing *"We Wish You a Merry Christmas"* and *"Jingle Bells"* with soft reverb decay, plus an optional local `.mp3` loader—all routed into `MediaRecorder`.
- **Skippable Welcome Guide:** Frosted-glass 3-step walkthrough over live drifting ASCII snow while MediaPipe initializes quietly in the background, with `Skip Guide`, `Esc`, `Don't show next time`, and `Replay Guide` support.

---

## 🖐️ Hand Gestures

### Tree Creation Flow
| Gesture | Action | Details |
| :--- | :--- | :--- |
| ☝️ **Point & Swirl** | Build Tree | Wind stardust into the 3D ASCII tree |
| ✨ **Point & Swirl Again** | Wrap Garland | Drape glowing fairy lights around the branches |
| 🤏 **Pinch & Release** | Drop Ornaments | Grab and hang glowing baubles onto the tree |
| 🙌 **Spread 2 Hands** | Bloom & Reveal Message | Ignite the tree's aura, wave shimmer, and Bloom Message |
| ✊ **Hold Fist (1.5s)** | Reset Tree | Scatter-reset the tree back to Stage 1 |

### Hands-Free Utility Gestures *(Hold 0.35s)*
| Gesture | Action | Details |
| :--- | :--- | :--- |
| ✌️ **Peace Sign** | Clean Snapshot | Exports a PNG frame without the gesture UI ring |
| 🤙 **Shaka** | Start / Stop Video Recording | Records `<canvas>` + Web Audio as `ascii-christmas-tree.webm` |
| 🤘 **Rock On** | Christmas Music On/Off | Toggles the music-box/custom song and chimes |
| 👍 **Thumbs Up** | Cycle Camera Background | Switches webcam backdrop between `Dim`, `Hidden`, and `Visible` |
| 🤟 **3 Fingers Up** | Hide / Show UI | Toggles the floating HUD for clean recording |

---

## 🎛️ Controls & Keyboard Shortcuts

- **Mouse / Touch:** Drag to reposition the tree, scroll (or pinch) to zoom, right-drag (or `Shift` + drag) to tilt in 3D.
- **`B`** — Lock / Unlock Bloom
- **`H`** — Hide / Show UI
- **`R`** — Reset Tree
- **`?`** — Toggle Gestures Cheat Sheet
- **`Esc`** — Skip Welcome Guide

---

## 📁 Project Structure

```text
├── index.html      # App layout, floating frosted-glass HUD, View/Gestures popovers, and Welcome Guide modal
├── styles.css      # Frosted-glass styling, 9:16 vertical stage backdrop, REC indicator, and modal animations
└── js/
    ├── main.js     # 60 FPS render loop, 9:16/Full resize logic, MediaRecorder video capture, and UI bindings
    ├── tree.js     # 3D ASCII tree projection, garlands, ornaments, snow, 20%-res bloom buffer, and Bloom Message
    ├── gestures.js # MediaPipe Hands setup, cover-matched landmark mapping, smoothing, and 0.35s utility holds
    └── audio.js    # Web Audio celesta/music-box synth, reverb, bloom pad, chimes, custom MP3, and stream output
```

---

## 🚀 Run Locally

> **Note:** Webcam access requires a secure context (`localhost` or `HTTPS`).

1. **Clone the repository:**
   ```bash
   git clone https://github.com/sayantani-aiml/ascii-christmas-tree.git
   cd ascii-christmas-tree
   ```
2. **Start a local server** using either:
   - **VS Code Live Server:** Right-click `index.html` → **Open with Live Server**
   - **Node (`serve`):**
     ```bash
     npx serve .
     ```
3. Open the `http://localhost:...` URL in your browser and allow webcam permissions.

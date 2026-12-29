(() => {
  "use strict";

  const canvas = document.getElementById("gameCanvas");
  if (!canvas) {
    console.error("Catching Chain: #gameCanvas element not found.");
    return;
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    console.error("Catching Chain: Could not initialize 2D canvas context.");
    return;
  }

  const GAME_STATES = Object.freeze({
    START: "start",
    PLAYING: "playing",
    PAUSED: "paused",
    LEVEL_COMPLETE: "level_complete",
    WIN: "win",
    LOSE: "lose",
  });

  const MAX_DT = 0.05; // Cap frame delta at 50ms to prevent skips after inactive tabs
  const RING_ROTATION_SPEED = 0.9; // radians per second (frame-rate independent)
  const MAX_LEVEL = 3;
  const CATCHER_SPEED = 560; // px/s for keyboard movement
  const CATCHER_POINTER_SMOOTHING = 16; // exponential smoothing factor for mouse/touch
  const CATCHER_KEYBOARD_SMOOTHING = 18; // smooth acceleration/deceleration for keyboard
  const BASE_ORB_POINTS = 100;
  const MAX_MULTIPLIER = 5;
  const SWITCH_EFFECT_DURATION = 6.0; // seconds
  const SWITCH_COOLDOWN = 8.0; // seconds
  const SLOW_FACTOR = 0.5;

  const LEVEL_CONFIG = {
    1: { orbSpeed: 125, spawnInterval: 1.3, maxNumber: 5, sequenceLength: 4, targetScore: 500, timeLimit: 50, lives: 3, catchCap: null },
    2: { orbSpeed: 235, spawnInterval: 0.72, maxNumber: 8, sequenceLength: 5, targetScore: 1200, timeLimit: 50, lives: 3, catchCap: 10 },
    3: { orbSpeed: 270, spawnInterval: 0.7, maxNumber: 9, sequenceLength: 6, targetScore: 2000, timeLimit: 60, lives: 3, catchCap: null },
  };

  const ORB_COLORS = [
    { fill: "#38bdf8", dark: "#0369a1", glow: "rgba(56, 189, 248, 0.45)" },
    { fill: "#34d399", dark: "#047857", glow: "rgba(52, 211, 153, 0.45)" },
    { fill: "#fbbf24", dark: "#b45309", glow: "rgba(251, 191, 36, 0.45)" },
    { fill: "#fb7185", dark: "#be123c", glow: "rgba(251, 113, 133, 0.45)" },
    { fill: "#a78bfa", dark: "#6d28d9", glow: "rgba(167, 139, 250, 0.45)" },
    { fill: "#fb923c", dark: "#c2410c", glow: "rgba(251, 146, 60, 0.45)" },
    { fill: "#2dd4bf", dark: "#0f766e", glow: "rgba(45, 212, 191, 0.45)" },
  ];

  function getLevelConfig(level) {
    return LEVEL_CONFIG[level] || LEVEL_CONFIG[MAX_LEVEL];
  }

  const ui = {
    hud: document.getElementById("hudOverlay"),
    hudLevel: document.getElementById("hudLevel"),
    hudMaxLevel: document.getElementById("hudMaxLevel"),
    hudScore: document.getElementById("hudScore"),
    hudTargetScore: document.getElementById("hudTargetScore"),
    hudMultiplier: document.getElementById("hudMultiplier"),
    hudNextTarget: document.getElementById("hudNextTarget"),
    hudCatchesWrap: document.getElementById("hudCatchesWrap"),
    hudCatches: document.getElementById("hudCatches"),
    hudLives: document.getElementById("hudLives"),
    hudTimer: document.getElementById("hudTimer"),
    hudSequence: document.getElementById("hudSequence"),
    tutorialPrompt: document.getElementById("tutorialPrompt"),
    activeEffects: document.getElementById("activeEffects"),
    levelCompleteText: document.getElementById("levelCompleteText"),
    loseText: document.getElementById("loseText"),
    screens: {
      [GAME_STATES.START]: document.getElementById("screenStart"),
      [GAME_STATES.PAUSED]: document.getElementById("screenPaused"),
      [GAME_STATES.LEVEL_COMPLETE]: document.getElementById("screenLevelComplete"),
      [GAME_STATES.WIN]: document.getElementById("screenWin"),
      [GAME_STATES.LOSE]: document.getElementById("screenLose"),
    },
    buttons: {
      start: document.getElementById("btnStart"),
      mute: document.getElementById("btnMute"),
      pause: document.getElementById("btnPause"),
      resume: document.getElementById("btnResume"),
      restartFromPause: document.getElementById("btnRestartFromPause"),
      menuFromPause: document.getElementById("btnMenuFromPause"),
      nextLevel: document.getElementById("btnNextLevel"),
      restartFromLevel: document.getElementById("btnRestartFromLevel"),
      menuFromLevel: document.getElementById("btnMenuFromLevel"),
      playAgain: document.getElementById("btnPlayAgain"),
      menuFromWin: document.getElementById("btnMenuFromWin"),
      tryAgain: document.getElementById("btnTryAgain"),
      menuFromLose: document.getElementById("btnMenuFromLose"),
    },
  };

  const state = {
    gameState: GAME_STATES.START,
    level: 1,
    maxLevel: MAX_LEVEL,
    width: 0,
    height: 0,
    dpr: 1,
    resizeRafId: null,
    lastTimestamp: null,
    elapsed: 0,
    lastDt: 0,
    fps: 0,
    ringAngle: -Math.PI / 2,
    loopRafId: null,
    keys: {
      left: false,
      right: false,
    },
    pointer: {
      active: false,
      targetX: null,
    },
    catcher: {
      x: 0,
      y: 0,
      width: 110,
      height: 20,
      vx: 0,
    },
    orbs: [],
    caughtOrbs: [],
    missedOrbs: [],
    caughtCount: 0,
    missedCount: 0,
    score: 0,
    lives: 3,
    catchesLeft: null,
    timeRemaining: 45,
    loseReason: "",
    tutorialActive: false,
    tutorialBannerTimer: 0,
    switches: [],
    reverseTimer: 0,
    slowTimer: 0,
    particles: [],
    floatingTexts: [],
    shakeTime: 0,
    shakeIntensity: 0,
    muted: false,
    audioCtx: null,
    chainStreak: 0,
    multiplier: 1,
    sequence: [1, 2, 3, 4],
    chainIndex: 0,
    spawnsSinceTarget: 0,
    spawnTimer: 0,
    nextOrbId: 1,
  };

  function setGameState(nextState) {
    if (!Object.values(GAME_STATES).includes(nextState)) {
      console.warn(`Catching Chain: Unknown game state "${nextState}".`);
      return;
    }

    state.gameState = nextState;
    state.lastTimestamp = null; // Prevent dt jump across state transitions

    syncScreens();
    render();
  }

  function syncScreens() {
    if (ui.hud) {
      ui.hud.hidden = state.gameState !== GAME_STATES.PLAYING;
    }
    if (ui.hudLevel) {
      ui.hudLevel.textContent = String(state.level);
    }
    if (ui.hudMaxLevel) {
      ui.hudMaxLevel.textContent = String(state.maxLevel);
    }
    syncScoreUI();
    syncSequenceUI();
    if (ui.levelCompleteText) {
      ui.levelCompleteText.textContent =
        state.level < state.maxLevel
          ? `Score: ${state.score} — ready for Level ${state.level + 1}?`
          : `Great job clearing Level ${state.level} with ${state.score} pts!`;
    }
    if (ui.loseText) {
      ui.loseText.textContent = state.loseReason || "You lost this run. Want to try again?";
    }
    syncTutorialUI();

    Object.entries(ui.screens).forEach(([screenState, el]) => {
      if (el) {
        el.hidden = screenState !== state.gameState;
      }
    });
  }

  function syncTutorialUI() {
    if (!ui.tutorialPrompt) {
      return;
    }
    if (state.gameState !== GAME_STATES.PLAYING) {
      ui.tutorialPrompt.hidden = true;
      return;
    }
    if (state.tutorialActive) {
      let msg = "Move with Arrows, A/D, mouse or touch — catch 1!";
      if (state.chainIndex === 1) {
        msg = "Nice! Follow the catch order above — catch 2!";
      } else if (state.chainIndex === 2) {
        msg = "Chains raise your multiplier (2x, 3x…) — catch 3!";
      }
      ui.tutorialPrompt.textContent = msg;
      ui.tutorialPrompt.hidden = false;
      return;
    }
    if (state.tutorialBannerTimer > 0) {
      ui.tutorialPrompt.textContent = "Practice complete! Timer started — good luck!";
      ui.tutorialPrompt.hidden = false;
      return;
    }
    ui.tutorialPrompt.hidden = true;
  }

  function getActiveConfig() {
    const base = getLevelConfig(state.level);
    if (state.tutorialActive) {
      return {
        ...base,
        orbSpeed: 95,
        spawnInterval: 1.35,
        maxNumber: 3,
        sequenceLength: 3,
      };
    }
    return base;
  }

  function generateSequence(level) {
    const config = state.tutorialActive ? getActiveConfig() : getLevelConfig(level);
    const seq = [];
    for (let i = 1; i <= config.sequenceLength; i += 1) {
      seq.push(i);
    }
    state.sequence = seq;
    state.chainIndex = 0;
    state.spawnsSinceTarget = 0;
  }

  function getNextTarget() {
    if (state.chainIndex >= state.sequence.length) {
      return null;
    }
    return state.sequence[state.chainIndex];
  }

  function syncSequenceUI() {
    if (!ui.hudSequence) {
      return;
    }
    ui.hudSequence.innerHTML = "";
    state.sequence.forEach((num, idx) => {
      const pill = document.createElement("span");
      pill.className = "seq-item";
      if (idx < state.chainIndex) {
        pill.classList.add("seq-done");
      } else if (idx === state.chainIndex) {
        pill.classList.add("seq-target");
      }
      pill.textContent = String(num);
      ui.hudSequence.appendChild(pill);
    });
  }

  function unlockAudio() {
    if (!state.audioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        state.audioCtx = new AudioCtx();
      }
    }
    if (state.audioCtx && state.audioCtx.state === "suspended") {
      state.audioCtx.resume().catch(() => {});
    }
  }

  function playTone(freq, duration, type, volume, endFreq) {
    if (state.muted || !state.audioCtx || state.audioCtx.state !== "running") {
      return;
    }
    const now = state.audioCtx.currentTime;
    const osc = state.audioCtx.createOscillator();
    const gain = state.audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
    }
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(state.audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  function playCatchSound(multiplier) {
    const base = 420 + (multiplier - 1) * 85;
    playTone(base, 0.14, "sine", 0.14, base * 1.35);
  }

  function playMistakeSound() {
    playTone(190, 0.22, "sawtooth", 0.11, 110);
  }

  function spawnParticles(x, y, color, count) {
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const speed = 90 + Math.random() * 140;
      state.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius: 2.5 + Math.random() * 3,
        color,
        life: 0.45 + Math.random() * 0.2,
        maxLife: 0.65,
      });
    }
  }

  function spawnFloatingText(x, y, text, color) {
    state.floatingTexts.push({
      x,
      y,
      text,
      color,
      life: 0.75,
      maxLife: 0.75,
    });
  }

  function triggerShake(duration, intensity) {
    state.shakeTime = Math.max(state.shakeTime, duration);
    state.shakeIntensity = Math.max(state.shakeIntensity, intensity);
  }

  function updateEffects(dt) {
    if (state.shakeTime > 0) {
      state.shakeTime = Math.max(0, state.shakeTime - dt);
      if (state.shakeTime === 0) {
        state.shakeIntensity = 0;
      }
    }

    for (let i = state.particles.length - 1; i >= 0; i -= 1) {
      const p = state.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 180 * dt;
      p.life -= dt;
      if (p.life <= 0) {
        state.particles.splice(i, 1);
      }
    }

    for (let i = state.floatingTexts.length - 1; i >= 0; i -= 1) {
      const ft = state.floatingTexts[i];
      ft.y -= 55 * dt;
      ft.life -= dt;
      if (ft.life <= 0) {
        state.floatingTexts.splice(i, 1);
      }
    }
  }

  function drawParticlesAndTexts() {
    ctx.save();
    for (let i = 0; i < state.particles.length; i += 1) {
      const p = state.particles[i];
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `700 18px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    for (let i = 0; i < state.floatingTexts.length; i += 1) {
      const ft = state.floatingTexts[i];
      ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.restore();
  }

  function resetOrbs() {
    state.orbs = [];
    state.caughtOrbs = [];
    state.missedOrbs = [];
    state.particles = [];
    state.floatingTexts = [];
    state.shakeTime = 0;
    state.shakeIntensity = 0;
    state.caughtCount = 0;
    state.missedCount = 0;
    state.spawnTimer = 0.2;
    generateSequence(state.level);
  }

  function syncScoreUI() {
    const config = getLevelConfig(state.level);
    if (ui.hudScore) {
      ui.hudScore.textContent = String(state.score);
    }
    if (ui.hudTargetScore) {
      ui.hudTargetScore.textContent = String(config.targetScore);
    }
    if (ui.hudMultiplier) {
      ui.hudMultiplier.textContent = `${state.multiplier}x`;
    }
    if (ui.hudLives) {
      ui.hudLives.textContent = String(state.lives);
    }
    if (ui.hudCatchesWrap && ui.hudCatches) {
      if (state.catchesLeft === null) {
        ui.hudCatchesWrap.hidden = true;
      } else {
        ui.hudCatchesWrap.hidden = false;
        ui.hudCatches.textContent = String(state.catchesLeft);
      }
    }
    if (ui.hudTimer) {
      ui.hudTimer.textContent = `${Math.max(0, state.timeRemaining).toFixed(1)}s`;
    }
    if (ui.hudNextTarget) {
      const next = getNextTarget();
      ui.hudNextTarget.textContent = next !== null ? String(next) : "—";
    }
  }

  function initSwitches() {
    state.reverseTimer = 0;
    state.slowTimer = 0;
    if (state.level < 2) {
      state.switches = [];
      syncEffectsUI();
      return;
    }

    const pad = Math.max(12, Math.min(28, Math.round(Math.min(state.width, state.height) * 0.04)));
    const swWidth = 66;
    const swHeight = 28;
    const y = state.catcher.y;

    state.switches = [
      {
        id: "reverse",
        label: "REV ⇄",
        x: pad + swWidth * 0.5 + 8,
        y,
        width: swWidth,
        height: swHeight,
        cooldown: 0,
        color: "#c084fc",
      },
      {
        id: "slow",
        label: "SLOW ↓",
        x: Math.max(pad + swWidth * 0.5 + 8, state.width - pad - swWidth * 0.5 - 8),
        y,
        width: swWidth,
        height: swHeight,
        cooldown: 0,
        color: "#2dd4bf",
      },
    ];
    syncEffectsUI();
  }

  function layoutSwitches() {
    if (state.level < 2 || state.switches.length === 0) {
      return;
    }
    const pad = Math.max(12, Math.min(28, Math.round(Math.min(state.width, state.height) * 0.04)));
    state.switches[0].x = pad + state.switches[0].width * 0.5 + 8;
    state.switches[0].y = state.catcher.y;
    state.switches[1].x = Math.max(
      state.switches[0].x + state.switches[0].width + 24,
      state.width - pad - state.switches[1].width * 0.5 - 8
    );
    state.switches[1].y = state.catcher.y;
  }

  function syncEffectsUI() {
    if (!ui.activeEffects) {
      return;
    }
    if (state.gameState !== GAME_STATES.PLAYING) {
      ui.activeEffects.hidden = true;
      return;
    }

    const pills = [];
    if (state.reverseTimer > 0) {
      pills.push(
        `<span class="effect-pill effect-reverse">CHAIN REVERSED • ${state.reverseTimer.toFixed(1)}s</span>`
      );
    }
    if (state.slowTimer > 0) {
      pills.push(
        `<span class="effect-pill effect-slow">SLOW ORBS (0.5x) • ${state.slowTimer.toFixed(1)}s</span>`
      );
    }

    if (pills.length === 0) {
      ui.activeEffects.hidden = true;
      ui.activeEffects.innerHTML = "";
    } else {
      ui.activeEffects.innerHTML = pills.join("");
      ui.activeEffects.hidden = false;
    }
  }

  function activateSwitch(sw) {
    sw.cooldown = SWITCH_COOLDOWN;

    if (sw.id === "reverse") {
      state.reverseTimer = SWITCH_EFFECT_DURATION;
      state.sequence = [...state.sequence].reverse();
      state.chainIndex = 0;
      state.spawnsSinceTarget = 0;
      syncSequenceUI();
      syncScoreUI();
    } else if (sw.id === "slow") {
      state.slowTimer = SWITCH_EFFECT_DURATION;
    }
    syncEffectsUI();
  }

  function updateSwitches(dt) {
    if (state.reverseTimer > 0) {
      state.reverseTimer = Math.max(0, state.reverseTimer - dt);
      if (state.reverseTimer === 0) {
        // Restore ascending order when reverse effect expires
        state.sequence = [...state.sequence].sort((a, b) => a - b);
        state.chainIndex = 0;
        state.spawnsSinceTarget = 0;
        syncSequenceUI();
        syncScoreUI();
      }
    }

    if (state.slowTimer > 0) {
      state.slowTimer = Math.max(0, state.slowTimer - dt);
    }

    if (state.level >= 2 && state.switches.length > 0) {
      const cLeft = state.catcher.x - state.catcher.width * 0.5;
      const cRight = state.catcher.x + state.catcher.width * 0.5;

      for (let i = 0; i < state.switches.length; i += 1) {
        const sw = state.switches[i];
        if (sw.cooldown > 0) {
          sw.cooldown = Math.max(0, sw.cooldown - dt);
          continue;
        }
        const sLeft = sw.x - sw.width * 0.5;
        const sRight = sw.x + sw.width * 0.5;
        if (cRight >= sLeft && cLeft <= sRight) {
          activateSwitch(sw);
        }
      }
    }

    syncEffectsUI();
  }

  function drawSwitches() {
    if (state.level < 2 || state.switches.length === 0) {
      return;
    }
    const isPlaying = state.gameState === GAME_STATES.PLAYING;

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.globalAlpha = isPlaying ? 1 : 0.45;

    for (let i = 0; i < state.switches.length; i += 1) {
      const sw = state.switches[i];
      const ready = sw.cooldown <= 0;
      const halfW = sw.width * 0.5;
      const halfH = sw.height * 0.5;

      ctx.save();
      ctx.fillStyle = ready ? "rgba(15, 23, 42, 0.9)" : "rgba(15, 23, 42, 0.5)";
      ctx.strokeStyle = ready ? sw.color : "rgba(148, 163, 184, 0.35)";
      ctx.lineWidth = ready ? 2.5 : 1.5;
      if (ready && isPlaying) {
        ctx.shadowColor = sw.color;
        ctx.shadowBlur = 14;
      }
      ctx.beginPath();
      ctx.roundRect(sw.x - halfW, sw.y - halfH, sw.width, sw.height, 8);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = ready ? sw.color : "#94a3b8";
      ctx.font = `700 11px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
      ctx.fillText(ready ? sw.label : `${sw.cooldown.toFixed(0)}s`, sw.x, sw.y + 0.5);
    }

    ctx.restore();
  }

  function resetLevelRules() {
    const config = getLevelConfig(state.level);
    state.lives = config.lives;
    state.catchesLeft = config.catchCap;
    state.timeRemaining = config.timeLimit;
    state.loseReason = "";
    state.tutorialActive = state.level === 1;
    state.tutorialBannerTimer = 0;
    initSwitches();
    syncScoreUI();
    syncTutorialUI();
    syncEffectsUI();
  }

  function resetScoreAndChain() {
    state.score = 0;
    state.chainStreak = 0;
    state.multiplier = 1;
    resetLevelRules();
  }

  function breakChain() {
    state.chainIndex = 0;
    state.chainStreak = 0;
    state.multiplier = 1;
    state.spawnsSinceTarget = 0;
    syncScoreUI();
    syncSequenceUI();
  }

  function startNewGame() {
    state.level = 1;
    state.elapsed = 0;
    state.ringAngle = -Math.PI / 2;
    resetScoreAndChain();
    resetOrbs();
    resetCatcherPosition();
    setGameState(GAME_STATES.PLAYING);
  }

  function restartLevel() {
    state.elapsed = 0;
    state.ringAngle = -Math.PI / 2;
    resetScoreAndChain();
    resetOrbs();
    resetCatcherPosition();
    setGameState(GAME_STATES.PLAYING);
  }

  function advanceLevel() {
    if (state.level >= state.maxLevel) {
      setGameState(GAME_STATES.WIN);
      return;
    }
    state.level += 1;
    state.elapsed = 0;
    state.ringAngle = -Math.PI / 2;
    resetLevelRules();
    resetOrbs();
    resetCatcherPosition();
    setGameState(GAME_STATES.PLAYING);
  }

  function getCatcherBounds() {
    const pad = Math.max(12, Math.min(28, Math.round(Math.min(state.width, state.height) * 0.04)));
    const halfW = state.catcher.width * 0.5;
    return {
      minX: pad + halfW,
      maxX: Math.max(pad + halfW, state.width - pad - halfW),
    };
  }

  function clampCatcher() {
    const { minX, maxX } = getCatcherBounds();
    state.catcher.x = Math.min(Math.max(state.catcher.x, minX), maxX);
  }

  function layoutCatcher(centerHorizontally) {
    if (state.level === 1) {
      state.catcher.width = Math.max(104, Math.min(160, Math.round(state.width * 0.22)));
    } else {
      state.catcher.width = Math.max(84, Math.min(132, Math.round(state.width * 0.18)));
    }
    state.catcher.height = 20;
    const bottomMargin = Math.max(54, Math.min(82, Math.round(state.height * 0.1)));
    state.catcher.y = state.height - bottomMargin;
    if (centerHorizontally || state.catcher.x === 0) {
      state.catcher.x = state.width * 0.5;
    }
    clampCatcher();
  }

  function resetCatcherPosition() {
    state.catcher.vx = 0;
    state.pointer.active = false;
    state.pointer.targetX = null;
    layoutCatcher(true);
  }

  function getViewportSize() {
    if (window.visualViewport) {
      return {
        width: Math.max(1, Math.round(window.visualViewport.width)),
        height: Math.max(1, Math.round(window.visualViewport.height)),
      };
    }
    return {
      width: Math.max(1, window.innerWidth || document.documentElement.clientWidth),
      height: Math.max(1, window.innerHeight || document.documentElement.clientHeight),
    };
  }

  function resizeCanvas() {
    const { width, height } = getViewportSize();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    state.width = width;
    state.height = height;
    state.dpr = dpr;

    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    layoutCatcher(false);
    layoutSwitches();
    render();
  }

  function updateCatcher(dt) {
    const moveDir = (state.keys.right ? 1 : 0) - (state.keys.left ? 1 : 0);
    const prevX = state.catcher.x;

    if (moveDir !== 0) {
      // Smooth keyboard acceleration/deceleration
      state.pointer.active = false;
      const targetVx = moveDir * CATCHER_SPEED;
      const blend = 1 - Math.exp(-CATCHER_KEYBOARD_SMOOTHING * dt);
      state.catcher.vx += (targetVx - state.catcher.vx) * blend;
      state.catcher.x += state.catcher.vx * dt;
    } else if (state.pointer.active && state.pointer.targetX !== null) {
      // Smooth mouse/touch follow
      const blend = 1 - Math.exp(-CATCHER_POINTER_SMOOTHING * dt);
      state.catcher.x += (state.pointer.targetX - state.catcher.x) * blend;
      state.catcher.vx = dt > 0 ? (state.catcher.x - prevX) / dt : 0;
    } else {
      // Smoothly damp to a stop when no input is active
      const blend = 1 - Math.exp(-CATCHER_KEYBOARD_SMOOTHING * dt);
      state.catcher.vx += (0 - state.catcher.vx) * blend;
      if (Math.abs(state.catcher.vx) < 1) {
        state.catcher.vx = 0;
      }
      state.catcher.x += state.catcher.vx * dt;
    }

    clampCatcher();
  }

  function update(dt) {
    state.lastDt = dt;

    if (dt > 0) {
      const instantFps = 1 / dt;
      state.fps = state.fps === 0 ? instantFps : state.fps * 0.9 + instantFps * 0.1;
    }

    // Only advance gameplay state while actively playing
    if (state.gameState !== GAME_STATES.PLAYING) {
      return;
    }

    state.elapsed += dt;
    state.ringAngle = (state.ringAngle + RING_ROTATION_SPEED * dt) % (Math.PI * 2);

    if (state.tutorialBannerTimer > 0) {
      state.tutorialBannerTimer = Math.max(0, state.tutorialBannerTimer - dt);
      if (state.tutorialBannerTimer === 0) {
        syncTutorialUI();
      }
    }

    // Hold the countdown timer until the Level 1 practice chain is complete
    if (!state.tutorialActive) {
      state.timeRemaining = Math.max(0, state.timeRemaining - dt);
      if (ui.hudTimer) {
        ui.hudTimer.textContent = `${state.timeRemaining.toFixed(1)}s`;
      }
      if (state.timeRemaining <= 0) {
        state.loseReason = "Time ran out!";
        setGameState(GAME_STATES.LOSE);
        return;
      }
    } else if (ui.hudTimer) {
      ui.hudTimer.textContent = "READY";
    }

    updateCatcher(dt);
    updateSwitches(dt);
    updateOrbs(dt);
    updateEffects(dt);
  }

  function spawnOrb() {
    const config = getActiveConfig();
    const minDim = Math.min(state.width, state.height);
    const pad = Math.max(12, Math.min(28, Math.round(minDim * 0.04)));
    const radius = Math.max(18, Math.min(26, Math.round(minDim * 0.042)));
    const minX = pad + radius;
    const maxX = Math.max(minX, state.width - pad - radius);

    const target = getNextTarget();
    const targetOnScreen =
      target !== null && state.orbs.some((orb) => orb.number === target);
    const shouldForceTarget =
      target !== null &&
      ((!targetOnScreen && state.spawnsSinceTarget >= 2) || Math.random() < 0.45);

    const number = shouldForceTarget
      ? target
      : 1 + Math.floor(Math.random() * config.maxNumber);

    if (target !== null && number === target) {
      state.spawnsSinceTarget = 0;
    } else {
      state.spawnsSinceTarget += 1;
    }

    const color = ORB_COLORS[(number - 1) % ORB_COLORS.length];

    state.orbs.push({
      id: state.nextOrbId++,
      x: minX + Math.random() * (maxX - minX),
      y: -radius,
      radius,
      number,
      color,
      speed: config.orbSpeed,
      handled: false,
    });
  }

  function isOrbCaught(orb, catcher) {
    const left = catcher.x - catcher.width * 0.5;
    const right = catcher.x + catcher.width * 0.5;
    const top = catcher.y - catcher.height * 0.5;
    const bottom = catcher.y + catcher.height * 0.5;

    const closestX = Math.max(left, Math.min(orb.x, right));
    const closestY = Math.max(top, Math.min(orb.y, bottom));
    const dx = orb.x - closestX;
    const dy = orb.y - closestY;

    return dx * dx + dy * dy <= orb.radius * orb.radius;
  }

  function updateOrbs(dt) {
    const config = getActiveConfig();
    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0) {
      spawnOrb();
      state.spawnTimer = config.spawnInterval;
    }

    for (let i = state.orbs.length - 1; i >= 0; i -= 1) {
      const orb = state.orbs[i];
      if (orb.handled) {
        state.orbs.splice(i, 1);
        continue;
      }

      const speedMultiplier = state.slowTimer > 0 ? SLOW_FACTOR : 1;
      orb.y += orb.speed * speedMultiplier * dt;

      if (isOrbCaught(orb, state.catcher)) {
        orb.handled = true;
        state.caughtCount += 1;
        state.caughtOrbs.push(orb.number);
        state.orbs.splice(i, 1);

        if (state.catchesLeft !== null) {
          state.catchesLeft = Math.max(0, state.catchesLeft - 1);
          syncScoreUI();
        }

        if (orb.number === getNextTarget()) {
          state.chainStreak += 1;
          state.multiplier = Math.min(MAX_MULTIPLIER, state.chainStreak);
          const earned = BASE_ORB_POINTS * state.multiplier;
          state.score += earned;
          state.chainIndex += 1;
          state.spawnsSinceTarget = 0;
          spawnParticles(orb.x, orb.y, orb.color.fill, 12);
          spawnFloatingText(
            orb.x,
            orb.y - 10,
            state.multiplier > 1 ? `+${earned} (${state.multiplier}x)` : `+${earned}`,
            "#7dd3fc"
          );
          playCatchSound(state.multiplier);
          syncScoreUI();
          syncSequenceUI();
          syncTutorialUI();

          if (state.tutorialActive && state.chainIndex >= state.sequence.length) {
            state.tutorialActive = false;
            state.tutorialBannerTimer = 2.5;
            generateSequence(state.level);
            syncSequenceUI();
            syncScoreUI();
            syncTutorialUI();
            continue;
          }

          if (state.score >= config.targetScore || state.chainIndex >= state.sequence.length) {
            if (state.score >= config.targetScore) {
              if (state.level >= state.maxLevel) {
                setGameState(GAME_STATES.WIN);
              } else {
                setGameState(GAME_STATES.LEVEL_COMPLETE);
              }
              return;
            }
            // If sequence completed before target score, start a fresh sequence to keep playing
            generateSequence(state.level);
            syncSequenceUI();
            syncScoreUI();
          }
        } else {
          // During Level 1 tutorial practice, reset chain gently without losing a life
          if (!state.tutorialActive) {
            state.lives = Math.max(0, state.lives - 1);
          }
          triggerShake(0.22, 7);
          spawnFloatingText(
            orb.x,
            orb.y - 10,
            state.tutorialActive ? "TRY AGAIN" : "-1 LIFE",
            "#fb7185"
          );
          playMistakeSound();
          breakChain();
          syncTutorialUI();
          if (state.lives <= 0) {
            state.loseReason = "You ran out of lives!";
            setGameState(GAME_STATES.LOSE);
            return;
          }
        }

        if (state.catchesLeft === 0 && state.score < config.targetScore) {
          state.loseReason = "Out of catches before reaching the target!";
          setGameState(GAME_STATES.LOSE);
          return;
        }
        continue;
      }

      if (orb.y - orb.radius > state.height) {
        orb.handled = true;
        state.missedCount += 1;
        state.missedOrbs.push(orb.number);
        state.orbs.splice(i, 1);
      }
    }
  }

  function render() {
    ctx.save();
    if (state.shakeTime > 0 && state.shakeIntensity > 0) {
      const sx = (Math.random() - 0.5) * 2 * state.shakeIntensity;
      const sy = (Math.random() - 0.5) * 2 * state.shakeIntensity;
      ctx.translate(sx, sy);
    }
    drawTestBackground();
    drawSwitches();
    drawOrbs();
    drawCatcher();
    drawParticlesAndTexts();
    ctx.restore();
  }

  function drawOrbs() {
    const isPlaying = state.gameState === GAME_STATES.PLAYING;

    ctx.save();
    ctx.globalAlpha = isPlaying ? 1 : 0.45;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    for (let i = 0; i < state.orbs.length; i += 1) {
      const orb = state.orbs[i];

      // Outer glow
      ctx.save();
      ctx.shadowColor = orb.color.glow;
      ctx.shadowBlur = isPlaying ? 14 : 4;

      const grad = ctx.createRadialGradient(
        orb.x - orb.radius * 0.3,
        orb.y - orb.radius * 0.3,
        orb.radius * 0.1,
        orb.x,
        orb.y,
        orb.radius
      );
      grad.addColorStop(0, "#ffffff");
      grad.addColorStop(0.28, orb.color.fill);
      grad.addColorStop(1, orb.color.dark);

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(orb.x, orb.y, orb.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Glowing neon edge
      ctx.save();
      ctx.shadowColor = orb.color.glow;
      ctx.shadowBlur = isPlaying ? 12 : 4;
      ctx.strokeStyle = orb.color.fill;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(orb.x, orb.y, orb.radius - 1, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Centered number label
      ctx.fillStyle = "#0b1220";
      ctx.font = `700 ${Math.round(orb.radius * 0.95)}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
      ctx.fillText(String(orb.number), orb.x, orb.y + 1);
    }

    ctx.restore();
  }

  function drawCatcher() {
    const { x, y, width, height, vx } = state.catcher;
    const halfW = width * 0.5;
    const halfH = height * 0.5;
    const radius = halfH;

    // Subtle tilt based on horizontal velocity
    const tilt = Math.max(-0.08, Math.min(0.08, (vx / CATCHER_SPEED) * 0.06));
    const isPlaying = state.gameState === GAME_STATES.PLAYING;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);
    ctx.globalAlpha = isPlaying ? 1 : 0.45;

    // Soft under-glow
    ctx.shadowColor = "rgba(56, 189, 248, 0.55)";
    ctx.shadowBlur = isPlaying ? 18 : 6;

    // Main body pill shape
    const bodyGrad = ctx.createLinearGradient(0, -halfH, 0, halfH);
    bodyGrad.addColorStop(0, "#7dd3fc");
    bodyGrad.addColorStop(0.45, "#0ea5e9");
    bodyGrad.addColorStop(1, "#1e3a8a");
    ctx.fillStyle = bodyGrad;

    ctx.beginPath();
    ctx.roundRect(-halfW, -halfH, width, height, radius);
    ctx.fill();

    // Bright top rim highlight (catching surface)
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#e0f2fe";
    ctx.beginPath();
    ctx.roundRect(-halfW + 6, -halfH + 2, width - 12, 4, 2);
    ctx.fill();

    // Subtle center notch
    ctx.fillStyle = "rgba(11, 18, 32, 0.45)";
    ctx.beginPath();
    ctx.arc(0, 2, 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawTestBackground() {
    const { width, height, dpr } = state;
    const minDim = Math.min(width, height);

    // Deep midnight city sky gradient
    const bgGradient = ctx.createLinearGradient(0, 0, 0, height);
    bgGradient.addColorStop(0, "#050812");
    bgGradient.addColorStop(0.55, "#0b1326");
    bgGradient.addColorStop(1, "#090f20");
    ctx.fillStyle = bgGradient;
    ctx.fillRect(0, 0, width, height);

    // Subtle neon horizon glow (cyan + magenta)
    const centerX = width * 0.5;
    const centerY = height * 0.48;
    const glowRadius = Math.max(width, height) * 0.65;
    const radialGlow = ctx.createRadialGradient(
      centerX,
      height * 0.78,
      0,
      centerX,
      height * 0.78,
      glowRadius
    );
    radialGlow.addColorStop(0, "rgba(236, 72, 153, 0.12)");
    radialGlow.addColorStop(0.35, "rgba(56, 189, 248, 0.10)");
    radialGlow.addColorStop(1, "rgba(5, 8, 18, 0)");
    ctx.fillStyle = radialGlow;
    ctx.fillRect(0, 0, width, height);

    // Subtle distant city skyline silhouette
    const horizonY = height * 0.78;
    const buildingCount = Math.max(12, Math.floor(width / 70));
    const bw = width / buildingCount;
    ctx.save();
    ctx.fillStyle = "rgba(10, 16, 32, 0.72)";
    for (let i = 0; i < buildingCount; i += 1) {
      const hFactor = 0.08 + ((i * 37) % 13) * 0.014;
      const bh = height * hFactor;
      const bx = i * bw;
      const by = horizonY - bh;
      ctx.fillRect(bx + 2, by, bw - 4, bh + height - horizonY);

      // Tiny subtle neon window accents
      if (i % 2 === 0) {
        ctx.fillStyle = i % 4 === 0 ? "rgba(56, 189, 248, 0.14)" : "rgba(232, 121, 249, 0.12)";
        ctx.fillRect(bx + bw * 0.3, by + 10, bw * 0.4, 2);
        ctx.fillStyle = "rgba(10, 16, 32, 0.72)";
      }
    }
    ctx.restore();

    // Subtle city grid
    const gridSize = Math.max(36, Math.min(68, Math.round(minDim / 11)));
    ctx.save();
    ctx.strokeStyle = "rgba(56, 189, 248, 0.07)";
    ctx.lineWidth = 1;
    ctx.beginPath();

    for (let x = centerX % gridSize; x < width; x += gridSize) {
      const px = Math.round(x) + 0.5;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, height);
    }

    for (let y = centerY % gridSize; y < height; y += gridSize) {
      const py = Math.round(y) + 0.5;
      ctx.moveTo(0, py);
      ctx.lineTo(width, py);
    }
    ctx.stroke();

    // Faint magenta horizon line
    ctx.strokeStyle = "rgba(232, 121, 249, 0.18)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    ctx.lineTo(width, horizonY);
    ctx.stroke();
    ctx.restore();

    // Inset frame & corner marks
    const pad = Math.max(12, Math.min(28, Math.round(minDim * 0.04)));
    const cornerLen = Math.max(16, Math.min(34, Math.round(minDim * 0.06)));
    ctx.save();
    ctx.strokeStyle = "rgba(56, 189, 248, 0.22)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(pad, pad, width - pad * 2, height - pad * 2);

    ctx.strokeStyle = "rgba(56, 189, 248, 0.78)";
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(pad, pad + cornerLen);
    ctx.lineTo(pad, pad);
    ctx.lineTo(pad + cornerLen, pad);

    ctx.moveTo(width - pad - cornerLen, pad);
    ctx.lineTo(width - pad, pad);
    ctx.lineTo(width - pad, pad + cornerLen);

    ctx.moveTo(pad, height - pad - cornerLen);
    ctx.lineTo(pad, height - pad);
    ctx.lineTo(pad + cornerLen, height - pad);

    ctx.moveTo(width - pad - cornerLen, height - pad);
    ctx.lineTo(width - pad, height - pad);
    ctx.lineTo(width - pad, height - pad - cornerLen);
    ctx.stroke();
    ctx.restore();

    // Decorative ambient chain ring around center (animates only in PLAYING state)
    const ringRadius = Math.max(46, Math.min(130, minDim * 0.2));
    ctx.save();
    ctx.strokeStyle = "rgba(125, 211, 252, 0.14)";
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.arc(centerX, centerY, ringRadius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    const dotCount = 3;
    for (let i = 0; i < dotCount; i += 1) {
      const angle = state.ringAngle + (i * Math.PI * 2) / dotCount;
      const dx = centerX + Math.cos(angle) * ringRadius;
      const dy = centerY + Math.sin(angle) * ringRadius;
      ctx.fillStyle =
        state.gameState === GAME_STATES.PLAYING
          ? "rgba(56, 189, 248, 0.9)"
          : "rgba(148, 163, 184, 0.45)";
      ctx.beginPath();
      ctx.arc(dx, dy, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Status text readout on canvas
    const titleSize = Math.max(24, Math.min(54, Math.round(minDim * 0.085)));
    const subtitleSize = Math.max(12, Math.min(18, Math.round(minDim * 0.032)));
    const metaSize = Math.max(11, Math.min(14, Math.round(minDim * 0.025)));

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    if (state.gameState === GAME_STATES.PLAYING) {
      // Keep the center play area clear; primary stats live in the top HUD.
      ctx.fillStyle = "rgba(203, 213, 225, 0.55)";
      ctx.font = `400 ${metaSize}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
      ctx.fillText(
        `Missed: ${state.missedCount}  |  ${width} × ${height}  |  FPS: ${Math.round(state.fps)}`,
        centerX,
        height - pad - metaSize * 1.4
      );
      ctx.restore();
      return;
    }

    ctx.fillStyle = "rgba(203, 213, 225, 0.75)";
    ctx.font = `400 ${metaSize}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
    ctx.fillText(
      `State: ${state.gameState}  |  ${width} × ${height}  |  DPR: ${dpr.toFixed(2)}  |  dt: ${(state.lastDt * 1000).toFixed(1)}ms  |  FPS: ${Math.round(state.fps)}`,
      centerX,
      height - pad - metaSize * 1.4
    );
    ctx.restore();
  }

  function gameLoop(timestamp) {
    if (state.lastTimestamp === null) {
      state.lastTimestamp = timestamp;
    }

    const rawDt = (timestamp - state.lastTimestamp) / 1000;
    state.lastTimestamp = timestamp;
    const dt = Math.min(Math.max(rawDt, 0), MAX_DT);

    update(dt);
    render();

    state.loopRafId = window.requestAnimationFrame(gameLoop);
  }

  function bindControls() {
    ui.buttons.start?.addEventListener("click", () => {
      unlockAudio();
      startNewGame();
    });
    ui.buttons.mute?.addEventListener("click", () => {
      unlockAudio();
      state.muted = !state.muted;
      ui.buttons.mute.textContent = state.muted ? "Muted" : "SFX On";
      ui.buttons.mute.setAttribute("aria-pressed", String(state.muted));
    });
    ui.buttons.pause?.addEventListener("click", () => setGameState(GAME_STATES.PAUSED));
    ui.buttons.resume?.addEventListener("click", () => setGameState(GAME_STATES.PLAYING));
    ui.buttons.restartFromPause?.addEventListener("click", restartLevel);
    ui.buttons.menuFromPause?.addEventListener("click", () => setGameState(GAME_STATES.START));
    ui.buttons.nextLevel?.addEventListener("click", advanceLevel);
    ui.buttons.restartFromLevel?.addEventListener("click", restartLevel);
    ui.buttons.menuFromLevel?.addEventListener("click", () => setGameState(GAME_STATES.START));
    ui.buttons.playAgain?.addEventListener("click", startNewGame);
    ui.buttons.menuFromWin?.addEventListener("click", () => setGameState(GAME_STATES.START));
    ui.buttons.tryAgain?.addEventListener("click", startNewGame);
    ui.buttons.menuFromLose?.addEventListener("click", () => setGameState(GAME_STATES.START));

    window.addEventListener("keydown", (event) => {
      if (event.key === "ArrowLeft" || event.key.toLowerCase() === "a") {
        state.keys.left = true;
      } else if (event.key === "ArrowRight" || event.key.toLowerCase() === "d") {
        state.keys.right = true;
      } else if (event.key === "Escape" || event.key.toLowerCase() === "p") {
        if (state.gameState === GAME_STATES.PLAYING) {
          setGameState(GAME_STATES.PAUSED);
        } else if (state.gameState === GAME_STATES.PAUSED) {
          setGameState(GAME_STATES.PLAYING);
        }
      }
    });

    window.addEventListener("keyup", (event) => {
      if (event.key === "ArrowLeft" || event.key.toLowerCase() === "a") {
        state.keys.left = false;
      } else if (event.key === "ArrowRight" || event.key.toLowerCase() === "d") {
        state.keys.right = false;
      }
    });

    function updatePointerTarget(event) {
      const rect = canvas.getBoundingClientRect();
      state.pointer.active = true;
      state.pointer.targetX = event.clientX - rect.left;
    }

    canvas.addEventListener("pointerdown", (event) => {
      if (state.gameState !== GAME_STATES.PLAYING) {
        return;
      }
      updatePointerTarget(event);
    });

    canvas.addEventListener("pointermove", (event) => {
      if (state.gameState !== GAME_STATES.PLAYING) {
        return;
      }
      updatePointerTarget(event);
    });

    window.addEventListener("blur", () => {
      state.keys.left = false;
      state.keys.right = false;
    });
  }

  function scheduleResize() {
    if (state.resizeRafId !== null) {
      return;
    }
    state.resizeRafId = window.requestAnimationFrame(() => {
      state.resizeRafId = null;
      resizeCanvas();
    });
  }

  function handleVisibilityChange() {
    if (!document.hidden) {
      state.lastTimestamp = null;
    }
  }

  // Expose minimal read/transition API for debugging and future phases
  window.CatchingChain = {
    STATES: GAME_STATES,
    getState: () => state.gameState,
    setState: setGameState,
  };

  window.addEventListener("resize", scheduleResize);
  window.addEventListener("orientationchange", scheduleResize);
  document.addEventListener("visibilitychange", handleVisibilityChange);
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", scheduleResize);
  }

  function startLoop() {
    if (state.loopRafId !== null) {
      return;
    }
    state.lastTimestamp = null;
    state.loopRafId = window.requestAnimationFrame(gameLoop);
  }

  bindControls();
  syncScreens();
  resizeCanvas();
  startLoop();
  console.info(
    `Catching Chain initialized (${state.width}x${state.height} @ ${state.dpr}x DPR) — state: ${state.gameState}.`
  );
})();

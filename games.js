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

  const MAX_DT = 0.05; // Cap frame delta at 50ms to prevent skips after inactive tabs
  const RING_ROTATION_SPEED = 0.9; // radians per second (frame-rate independent)

  const state = {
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
  };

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

    // Draw in CSS pixel coordinates while keeping backing buffer crisp on HiDPI screens.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    render();
  }

  function update(dt) {
    state.lastDt = dt;
    state.elapsed += dt;
    state.ringAngle = (state.ringAngle + RING_ROTATION_SPEED * dt) % (Math.PI * 2);

    if (dt > 0) {
      const instantFps = 1 / dt;
      state.fps = state.fps === 0 ? instantFps : state.fps * 0.9 + instantFps * 0.1;
    }
  }

  function render() {
    drawTestBackground();
  }

  function drawTestBackground() {
    const { width, height, dpr } = state;
    const minDim = Math.min(width, height);

    // Base vertical gradient
    const bgGradient = ctx.createLinearGradient(0, 0, 0, height);
    bgGradient.addColorStop(0, "#0b1220");
    bgGradient.addColorStop(0.55, "#111f38");
    bgGradient.addColorStop(1, "#0a1628");
    ctx.fillStyle = bgGradient;
    ctx.fillRect(0, 0, width, height);

    // Subtle radial spotlight glow in center
    const centerX = width * 0.5;
    const centerY = height * 0.48;
    const glowRadius = Math.max(width, height) * 0.6;
    const radialGlow = ctx.createRadialGradient(
      centerX,
      centerY,
      0,
      centerX,
      centerY,
      glowRadius
    );
    radialGlow.addColorStop(0, "rgba(56, 189, 248, 0.16)");
    radialGlow.addColorStop(0.45, "rgba(99, 102, 241, 0.08)");
    radialGlow.addColorStop(1, "rgba(11, 18, 32, 0)");
    ctx.fillStyle = radialGlow;
    ctx.fillRect(0, 0, width, height);

    // Subtle responsive background grid
    const gridSize = Math.max(32, Math.min(64, Math.round(minDim / 12)));
    ctx.save();
    ctx.strokeStyle = "rgba(148, 163, 184, 0.09)";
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
    ctx.restore();

    // Inset frame & corner marks to verify clean full-screen fit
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
    // Top-left
    ctx.moveTo(pad, pad + cornerLen);
    ctx.lineTo(pad, pad);
    ctx.lineTo(pad + cornerLen, pad);
    // Top-right
    ctx.moveTo(width - pad - cornerLen, pad);
    ctx.lineTo(width - pad, pad);
    ctx.lineTo(width - pad, pad + cornerLen);
    // Bottom-left
    ctx.moveTo(pad, height - pad - cornerLen);
    ctx.lineTo(pad, height - pad);
    ctx.lineTo(pad + cornerLen, height - pad);
    // Bottom-right
    ctx.moveTo(width - pad - cornerLen, height - pad);
    ctx.lineTo(width - pad, height - pad);
    ctx.lineTo(width - pad, height - pad - cornerLen);
    ctx.stroke();
    ctx.restore();

    // Decorative ambient chain rings around center (visual test element)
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
      ctx.fillStyle = "rgba(56, 189, 248, 0.85)";
      ctx.beginPath();
      ctx.arc(dx, dy, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Center title & responsive status readout
    const titleSize = Math.max(24, Math.min(54, Math.round(minDim * 0.085)));
    const subtitleSize = Math.max(12, Math.min(18, Math.round(minDim * 0.032)));
    const metaSize = Math.max(11, Math.min(14, Math.round(minDim * 0.025)));

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    ctx.fillStyle = "#f1f5f9";
    ctx.font = `700 ${titleSize}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.fillText("Catching Chain", centerX, centerY - subtitleSize * 0.8);

    ctx.fillStyle = "#7dd3fc";
    ctx.font = `500 ${subtitleSize}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.fillText("Phase 2 • Game Loop Active", centerX, centerY + titleSize * 0.45);

    ctx.fillStyle = "rgba(203, 213, 225, 0.75)";
    ctx.font = `400 ${metaSize}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
    ctx.fillText(
      `Viewport: ${width} × ${height}  |  DPR: ${dpr.toFixed(2)}  |  dt: ${(state.lastDt * 1000).toFixed(1)}ms  |  FPS: ${Math.round(state.fps)}`,
      centerX,
      height - pad - metaSize * 1.4
    );
    ctx.restore();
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

  function handleVisibilityChange() {
    if (!document.hidden) {
      // Reset timestamp on return so returning from an inactive tab doesn't jump
      state.lastTimestamp = null;
    }
  }

  window.addEventListener("resize", scheduleResize);
  window.addEventListener("orientationchange", scheduleResize);
  document.addEventListener("visibilitychange", handleVisibilityChange);
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", scheduleResize);
  }

  resizeCanvas();
  state.loopRafId = window.requestAnimationFrame(gameLoop);
  console.info(
    `Catching Chain initialized (${state.width}x${state.height} @ ${state.dpr}x DPR) — game loop started.`
  );
})();

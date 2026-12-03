(() => {
  const canvas = document.getElementById("artCanvas");
  const ctx = canvas.getContext("2d", { alpha: false });
  const nextBtn = document.getElementById("nextBtn");
  const choiceGroup = document.getElementById("choiceGroup");
  const yesBtn = document.getElementById("yesBtn");
  const noBtn = document.getElementById("noBtn");

  const FRAME_RATIO = 0.8; // Uniform 4:5 frame for all 3 photos
  const PHOTO_FOCAL = [
    { fx: 0.68, fy: 0.50 }, // Photo 1: sunlit eye
    { fx: 0.50, fy: 0.45 }, // Photo 2: smiling portrait
    { fx: 0.50, fy: 0.42 }, // Photo 3: hand shading eyes
  ];

  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let viewW = window.innerWidth;
  let viewH = window.innerHeight;

  let images = [null, null, null];
  let imagesReady = false;

  // Steps:
  // 0 = Photo 1, 1 = Photo 2, 2 = Photo 3, 3 = All 3 aligned,
  // 4 = I LOVE U SHOUMIK, 5 = DO YOU LOVE ME (Yes/No), 6 = THANK YOU, I LOVE YOU TOO
  let currentStep = 0;

  let particles = [];
  let activeFrames = [];
  let cellSize = 9;

  let ambientParticles = [];
  let animStartTime = 0;
  let lastFrameTime = performance.now();
  let rafId = null;
  let pointer = { x: -9999, y: -9999, active: false };

  function easeOutQuint(t) {
    return 1 - Math.pow(1 - t, 5);
  }

  function initAmbient() {
    ambientParticles = [];
    const count = viewW < 600 ? 45 : 80;
    const palette = [
      "255, 224, 198",
      "255, 182, 193",
      "255, 240, 220",
      "235, 165, 185",
    ];
    for (let i = 0; i < count; i++) {
      ambientParticles.push({
        x: Math.random() * viewW,
        y: Math.random() * viewH,
        vx: (Math.random() - 0.5) * 10,
        vy: -8 - Math.random() * 16,
        size: 7 + Math.random() * 5,
        alpha: 0.08 + Math.random() * 0.22,
        isBit: Math.random() > 0.35,
        char: Math.random() > 0.5 ? "1" : "0",
        color: palette[Math.floor(Math.random() * palette.length)],
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  function drawRoundedRectPath(x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  function sampleImageIntoFrame(img, frameX, frameY, frameW, frameH, stepCellSize, focal, delayOffset) {
    const cols = Math.max(12, Math.floor(frameW / stepCellSize));
    const rows = Math.max(15, Math.floor(frameH / stepCellSize));

    const offscreen = document.createElement("canvas");
    offscreen.width = cols;
    offscreen.height = rows;
    const offCtx = offscreen.getContext("2d", { willReadFrequently: true });

    const imgRatio = img.naturalWidth / img.naturalHeight;
    const frameRatio = cols / rows;

    let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
    if (imgRatio > frameRatio) {
      sw = img.naturalHeight * frameRatio;
      sx = Math.max(0, Math.min(img.naturalWidth - sw, (img.naturalWidth - sw) * focal.fx));
    } else {
      sh = img.naturalWidth / frameRatio;
      sy = Math.max(0, Math.min(img.naturalHeight - sh, (img.naturalHeight - sh) * focal.fy));
    }

    offCtx.drawImage(img, sx, sy, sw, sh, 0, 0, cols, rows);
    const imgData = offCtx.getImageData(0, 0, cols, rows).data;

    const centerX = frameX + frameW / 2;
    const centerY = frameY + frameH / 2;
    const maxDist = Math.hypot(frameW / 2, frameH / 2) || 1;

    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const idx = (row * cols + col) * 4;
        const r = imgData[idx];
        const g = imgData[idx + 1];
        const b = imgData[idx + 2];
        const a = imgData[idx + 3];

        if (a < 20) continue;

        const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        const tone = Math.pow(lum, 1.12);
        if (tone < 0.065) continue;

        const tx = frameX + (col + 0.5) * (frameW / cols);
        const ty = frameY + (row + 0.5) * (frameH / rows);

        const dist = Math.hypot(tx - centerX, ty - centerY) / maxDist;
        const angle = Math.atan2(ty - centerY, tx - centerX);
        const spread = 110 + Math.random() * 240;

        const boost = 1.08;
        const cr = Math.min(255, Math.round(r * boost));
        const cg = Math.min(255, Math.round(g * boost));
        const cb = Math.min(255, Math.round(b * boost));

        particles.push({
          tx,
          ty,
          sx: tx + Math.cos(angle) * spread + (Math.random() - 0.5) * 120,
          sy: ty + Math.sin(angle) * spread - 90 - Math.random() * 160,
          rgb: `${cr},${cg},${cb}`,
          tone,
          char: Math.random() > 0.5 ? "1" : "0",
          phase: Math.random() * Math.PI * 2,
          flickerSeed: Math.random(),
          delay: delayOffset + dist * 0.85 + Math.random() * 0.38,
        });
      }
    }
  }

  function buildBinaryTextParticles(lines, yCenterRatio = 0.5) {
    activeFrames = [];
    const boxW = Math.min(viewW * 0.92, 1020);
    const boxH = Math.min(viewH * 0.58, 440);
    const stepSize = viewW < 640 ? 5 : 7;
    cellSize = stepSize;

    const cols = Math.max(44, Math.floor(boxW / stepSize));
    const rows = Math.max(24, Math.floor(boxH / stepSize));

    const offscreen = document.createElement("canvas");
    offscreen.width = cols;
    offscreen.height = rows;
    const offCtx = offscreen.getContext("2d", { willReadFrequently: true });

    offCtx.clearRect(0, 0, cols, rows);
    offCtx.textAlign = "center";
    offCtx.textBaseline = "middle";

    const grad = offCtx.createLinearGradient(0, rows * 0.15, cols, rows * 0.85);
    grad.addColorStop(0, "#ff7aa2");
    grad.addColorStop(0.5, "#ffd1dc");
    grad.addColorStop(1, "#ffbe88");
    offCtx.fillStyle = grad;

    const lineCount = lines.length;
    lines.forEach((line, idx) => {
      let fontPx = Math.max(11, Math.floor(rows * (line.scale || 0.24)));
      offCtx.font = `800 ${fontPx}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
      // Ensure text fits comfortably inside canvas width
      const measured = offCtx.measureText(line.text).width;
      if (measured > cols * 0.92) {
        fontPx = Math.max(9, Math.floor(fontPx * ((cols * 0.92) / measured)));
        offCtx.font = `800 ${fontPx}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
      }
      const yFrac = lineCount === 1 ? 0.5 : idx === 0 ? 0.35 : 0.67;
      offCtx.fillText(line.text, cols / 2, rows * yFrac);
    });

    const imgData = offCtx.getImageData(0, 0, cols, rows).data;
    const offsetX = (viewW - boxW) / 2;
    const offsetY = viewH * yCenterRatio - boxH / 2;
    const centerX = viewW / 2;
    const centerY = viewH * yCenterRatio;
    const maxDist = Math.hypot(boxW / 2, boxH / 2) || 1;

    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const idx = (row * cols + col) * 4;
        const r = imgData[idx];
        const g = imgData[idx + 1];
        const b = imgData[idx + 2];
        const a = imgData[idx + 3];

        if (a < 45) continue;

        const tx = offsetX + (col + 0.5) * (boxW / cols);
        const ty = offsetY + (row + 0.5) * (boxH / rows);

        const dist = Math.hypot(tx - centerX, ty - centerY) / maxDist;
        const angle = Math.atan2(ty - centerY, tx - centerX);
        const spread = 140 + Math.random() * 260;

        particles.push({
          tx,
          ty,
          sx: tx + Math.cos(angle) * spread + (Math.random() - 0.5) * 140,
          sy: ty + Math.sin(angle) * spread - 80 - Math.random() * 140,
          rgb: `${r},${g},${b}`,
          tone: Math.min(1, (a / 255) * 1.05),
          char: Math.random() > 0.5 ? "1" : "0",
          phase: Math.random() * Math.PI * 2,
          flickerSeed: Math.random(),
          delay: dist * 0.85 + Math.random() * 0.35,
        });
      }
    }
  }

  function resetNoButtonPosition() {
    if (noBtn.parentElement !== choiceGroup) {
      choiceGroup.appendChild(noBtn);
    }
    noBtn.style.position = "";
    noBtn.style.left = "";
    noBtn.style.top = "";
  }

  function dodgeNoButton(e) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (currentStep !== 5) return;

    const rect = noBtn.getBoundingClientRect();
    if (noBtn.parentElement !== document.body) {
      // Set initial fixed coords at its current visual spot before reparenting
      // so CSS transition animates smoothly from where it was
      noBtn.style.position = "fixed";
      noBtn.style.left = `${Math.round(rect.left)}px`;
      noBtn.style.top = `${Math.round(rect.top)}px`;
      document.body.appendChild(noBtn);
      // Force reflow so the browser registers the starting position
      void noBtn.offsetWidth;
    }

    const yesRect = yesBtn.getBoundingClientRect();
    const pad = 28;
    const minLeft = pad;
    const minTop = pad;
    const maxLeft = Math.max(pad, viewW - rect.width - pad);
    const maxTop = Math.max(pad, viewH - rect.height - pad);

    let nextLeft = minLeft;
    let nextTop = minTop;

    for (let attempt = 0; attempt < 25; attempt++) {
      const candLeft = minLeft + Math.random() * (maxLeft - minLeft);
      const candTop = minTop + Math.random() * (maxTop - minTop);

      const farFromCurrent =
        Math.hypot(candLeft - rect.left, candTop - rect.top) > 100;
      const overlapsYes =
        candLeft < yesRect.right + 24 &&
        candLeft + rect.width > yesRect.left - 24 &&
        candTop < yesRect.bottom + 24 &&
        candTop + rect.height > yesRect.top - 24;

      nextLeft = candLeft;
      nextTop = candTop;
      if (farFromCurrent && !overlapsYes) break;
    }

    noBtn.style.position = "fixed";
    noBtn.style.left = `${Math.round(nextLeft)}px`;
    noBtn.style.top = `${Math.round(nextTop)}px`;
  }

  function buildScene() {
    particles = [];
    activeFrames = [];
    choiceGroup.classList.add("hidden");
    resetNoButtonPosition();

    if (!imagesReady) return;

    if (currentStep >= 0 && currentStep <= 2) {
      const maxH = viewH * 0.72;
      const maxW = viewW * 0.84;
      let frameH = Math.min(maxH, maxW / FRAME_RATIO);
      let frameW = frameH * FRAME_RATIO;

      const frameX = (viewW - frameW) / 2;
      const frameY = (viewH - frameH) / 2 - 14;

      cellSize = viewW < 600 ? 7 : 8;
      activeFrames.push({ x: frameX, y: frameY, w: frameW, h: frameH });
      sampleImageIntoFrame(
        images[currentStep],
        frameX,
        frameY,
        frameW,
        frameH,
        cellSize,
        PHOTO_FOCAL[currentStep],
        0
      );
      nextBtn.classList.remove("hidden");
    } else if (currentStep === 3) {
      const gap = Math.max(12, Math.min(32, viewW * 0.025));
      const availW = viewW * 0.92;
      const availH = viewH * 0.66;

      let frameW = (availW - gap * 2) / 3;
      let frameH = frameW / FRAME_RATIO;

      if (frameH > availH) {
        frameH = availH;
        frameW = frameH * FRAME_RATIO;
      }

      const totalW = frameW * 3 + gap * 2;
      const startX = (viewW - totalW) / 2;
      const frameY = (viewH - frameH) / 2 - 14;

      cellSize = Math.max(4, Math.min(7, Math.round(frameW / 44)));

      for (let i = 0; i < 3; i++) {
        const fx = startX + i * (frameW + gap);
        activeFrames.push({ x: fx, y: frameY, w: frameW, h: frameH });
        sampleImageIntoFrame(
          images[i],
          fx,
          frameY,
          frameW,
          frameH,
          cellSize,
          PHOTO_FOCAL[i],
          i * 0.25
        );
      }
      nextBtn.classList.remove("hidden");
    } else if (currentStep === 4) {
      buildBinaryTextParticles(
        [
          { text: "I LOVE U", scale: 0.25 },
          { text: "SHOUMIK", scale: 0.30 },
        ],
        0.48
      );
      nextBtn.classList.remove("hidden");
    } else if (currentStep === 5) {
      buildBinaryTextParticles(
        [
          { text: "DO YOU", scale: 0.24 },
          { text: "LOVE ME?", scale: 0.27 },
        ],
        0.42
      );
      nextBtn.classList.add("hidden");
      choiceGroup.classList.remove("hidden");
    } else if (currentStep === 6) {
      buildBinaryTextParticles(
        [
          { text: "THANK YOU,", scale: 0.22 },
          { text: "I LOVE YOU TOO", scale: 0.24 },
        ],
        0.50
      );
      nextBtn.classList.add("hidden");
    }
  }

  function resizeCanvas() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    viewW = window.innerWidth;
    viewH = window.innerHeight;
    canvas.width = Math.floor(viewW * dpr);
    canvas.height = Math.floor(viewH * dpr);
    canvas.style.width = viewW + "px";
    canvas.style.height = viewH + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    initAmbient();
    if (imagesReady) {
      buildScene();
      startAnimation();
    }
  }

  function startAnimation() {
    if (rafId) cancelAnimationFrame(rafId);
    animStartTime = performance.now();
    lastFrameTime = animStartTime;
    rafId = requestAnimationFrame(renderFrame);
  }

  function renderFrame(now) {
    const elapsed = (now - animStartTime) / 1000;
    const dt = Math.min(0.05, (now - lastFrameTime) / 1000);
    lastFrameTime = now;

    ctx.fillStyle = "#030305";
    ctx.fillRect(0, 0, viewW, viewH);

    const bgGlow = ctx.createRadialGradient(
      viewW / 2,
      viewH / 2,
      10,
      viewW / 2,
      viewH / 2,
      Math.max(viewW, viewH) * 0.55
    );
    bgGlow.addColorStop(
      0,
      currentStep >= 4 ? "rgba(255, 110, 150, 0.085)" : "rgba(255, 195, 145, 0.06)"
    );
    bgGlow.addColorStop(1, "rgba(3, 3, 5, 0)");
    ctx.fillStyle = bgGlow;
    ctx.fillRect(0, 0, viewW, viewH);

    // 1. Ambient floating 0/1 bits & soft sparkles
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let i = 0; i < ambientParticles.length; i++) {
      const ap = ambientParticles[i];
      ap.x += ap.vx * dt;
      ap.y += ap.vy * dt;

      if (ap.y < -20) {
        ap.y = viewH + 20;
        ap.x = Math.random() * viewW;
      }
      if (ap.x < -20) ap.x = viewW + 20;
      if (ap.x > viewW + 20) ap.x = -20;

      const twinkle = 0.65 + 0.35 * Math.sin(elapsed * 1.8 + ap.phase);
      const a = ap.alpha * twinkle;

      ctx.fillStyle = `rgba(${ap.color},${a.toFixed(3)})`;
      if (ap.isBit) {
        ctx.font = `500 ${Math.round(ap.size)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        ctx.fillText(ap.char, ap.x, ap.y);
      } else {
        ctx.beginPath();
        ctx.arc(ap.x, ap.y, ap.size * 0.16, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 2. Uniform glowing frames
    if (activeFrames.length > 0) {
      const frameFade = Math.min(1, elapsed / 1.1);
      for (let i = 0; i < activeFrames.length; i++) {
        const f = activeFrames[i];
        ctx.save();
        drawRoundedRectPath(f.x - 4, f.y - 4, f.w + 8, f.h + 8, 14);
        ctx.fillStyle = `rgba(8, 6, 12, ${(0.42 * frameFade).toFixed(3)})`;
        ctx.fill();
        ctx.lineWidth = 1.25;
        ctx.strokeStyle = `rgba(255, 222, 194, ${(0.24 * frameFade).toFixed(3)})`;
        ctx.stroke();
        ctx.restore();
      }
    }

    // 3. Main binary 0/1 portrait / text particles
    const fontSize = Math.max(5, Math.round(cellSize * 1.06));
    ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;

    const duration = 1.65;

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const localT = Math.max(0, Math.min(1, (elapsed - p.delay) / duration));
      if (localT <= 0) continue;

      const ease = easeOutQuint(localT);
      let x = p.sx + (p.tx - p.sx) * ease;
      let y = p.sy + (p.ty - p.sy) * ease;
      let alpha = p.tone * Math.min(1, localT * 1.6);
      const scale = 1 + (1 - ease) * 0.45;
      const settled = localT >= 1;

      let displayChar = p.char;
      if (!settled && Math.random() < 0.08) {
        displayChar = Math.random() > 0.5 ? "1" : "0";
      } else if (settled) {
        const pulse = Math.sin(elapsed * 2.2 + p.phase) * 0.07;
        alpha = Math.max(0.05, Math.min(1, alpha + pulse));
        if (p.flickerSeed > 0.78 && Math.floor(elapsed * 4 + p.phase) % 7 === 0) {
          displayChar = p.char === "1" ? "0" : "1";
        }
      }

      if (pointer.active) {
        const dx = x - pointer.x;
        const dy = y - pointer.y;
        const d2 = dx * dx + dy * dy;
        const radius = 85;
        if (d2 < radius * radius) {
          const d = Math.sqrt(d2);
          const force = 1 - d / radius;
          x += (dx / (d || 1)) * force * 6;
          y += (dy / (d || 1)) * force * 6;
          alpha = Math.min(1, alpha + force * 0.35);
          if (force > 0.35 && Math.random() < 0.15) {
            displayChar = Math.random() > 0.5 ? "1" : "0";
          }
        }
      }

      ctx.fillStyle = `rgba(${p.rgb},${alpha.toFixed(3)})`;
      if (scale !== 1) {
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(scale, scale);
        ctx.fillText(displayChar, 0, 0);
        ctx.restore();
      } else {
        ctx.fillText(displayChar, x, y);
      }

      if (p.tone > 0.72 && settled) {
        ctx.fillStyle = `rgba(${p.rgb},${(alpha * 0.22).toFixed(3)})`;
        ctx.fillText(displayChar, x + 0.6, y + 0.6);
      }
    }

    rafId = requestAnimationFrame(renderFrame);
  }

  nextBtn.addEventListener("click", () => {
    if (currentStep < 5) {
      currentStep++;
      buildScene();
      startAnimation();
    }
  });

  yesBtn.addEventListener("click", () => {
    currentStep = 6;
    buildScene();
    startAnimation();
  });

  noBtn.addEventListener("mouseenter", dodgeNoButton);
  noBtn.addEventListener("pointerdown", dodgeNoButton);
  noBtn.addEventListener("touchstart", dodgeNoButton, { passive: false });
  noBtn.addEventListener("click", dodgeNoButton);

  window.addEventListener("resize", resizeCanvas);

  canvas.addEventListener("mousemove", (e) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.active = true;
  });

  canvas.addEventListener("mouseleave", () => {
    pointer.active = false;
  });

  canvas.addEventListener(
    "touchmove",
    (e) => {
      if (e.touches && e.touches[0]) {
        pointer.x = e.touches[0].clientX;
        pointer.y = e.touches[0].clientY;
        pointer.active = true;
      }
    },
    { passive: true }
  );

  canvas.addEventListener("touchend", () => {
    pointer.active = false;
  });

  const sources =
    Array.isArray(window.STORY_IMAGES) && window.STORY_IMAGES.length === 3
      ? window.STORY_IMAGES
      : ["source.jpg", "photo2.jpg", "photo3.jpg"];

  let loadedCount = 0;
  sources.forEach((src, i) => {
    const img = new Image();
    img.onload = () => {
      images[i] = img;
      loadedCount++;
      if (loadedCount === 3) {
        imagesReady = true;
        buildScene();
        startAnimation();
      }
    };
    img.src = src;
  });

  resizeCanvas();
})();

(() => {
  "use strict";

  const root = document.documentElement;
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const finePointer = matchMedia("(hover: hover) and (pointer: fine)");
  const compact = matchMedia("(max-width: 1120px), (hover: none), (pointer: coarse)");

  let preference;
  try {
    preference = localStorage.getItem("bccl-motion");
  } catch {
    /* Private browsing may disable storage. */
  }
  let motionEnabled =
    preference === null || preference === undefined
      ? !reduceMotion.matches
      : preference === "on";

  let soundPref;
  try {
    soundPref = localStorage.getItem("bccl-sound");
  } catch {
    /* Ignore storage failures. */
  }
  let soundEnabled = soundPref === null || soundPref === undefined ? true : soundPref === "on";

  const toast = document.querySelector("#toast");
  let toastTimer;
  const notify = (message) => {
    if (!toast) return;
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.add("visible");
    toastTimer = setTimeout(() => toast.classList.remove("visible"), 3200);
  };

  /* =========================================================
     Tactile Haptics & Subtle Web Audio Glass Sound Engine
     ========================================================= */
  const haptics = (() => {
    let audioCtx = null;

    const getCtx = () => {
      if (!soundEnabled) return null;
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return null;
      if (!audioCtx) {
        try {
          audioCtx = new AudioCtor();
        } catch {
          return null;
        }
      }
      if (audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
      }
      return audioCtx;
    };

    const vibrate = (pattern) => {
      if (!motionEnabled) return;
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        try {
          navigator.vibrate(pattern);
        } catch {
          /* Ignore unsupported devices. */
        }
      }
    };

    const tone = ({
      freqStart,
      freqEnd,
      duration = 0.028,
      gain = 0.036,
      type = "sine",
      delay = 0,
    }) => {
      const ctx = getCtx();
      if (!ctx) return;
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now);
      if (freqEnd && freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
      }
      amp.gain.setValueAtTime(0.0001, now);
      amp.gain.linearRampToValueAtTime(gain, now + Math.min(0.004, duration * 0.25));
      amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(amp);
      amp.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.005);
    };

    const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];

    return {
      press() {
        vibrate(7);
        tone({ freqStart: 195, freqEnd: 92, duration: 0.024, gain: 0.042, type: "triangle" });
      },
      release() {
        tone({ freqStart: 420, freqEnd: 640, duration: 0.018, gain: 0.024, type: "sine" });
      },
      tick() {
        vibrate(5);
        tone({ freqStart: 760, freqEnd: 520, duration: 0.014, gain: 0.02, type: "sine" });
      },
      chime(hue = 216) {
        vibrate(9);
        const idx = Math.abs(Math.round(hue / 60)) % pentatonic.length;
        const base = pentatonic[idx];
        tone({ freqStart: base, freqEnd: base * 1.02, duration: 0.065, gain: 0.028, type: "sine" });
        tone({ freqStart: base * 1.5, freqEnd: base * 1.52, duration: 0.08, gain: 0.016, type: "sine", delay: 0.026 });
      },
      open() {
        vibrate(7);
        tone({ freqStart: 320, freqEnd: 520, duration: 0.042, gain: 0.024, type: "sine" });
      },
      close() {
        vibrate(5);
        tone({ freqStart: 460, freqEnd: 260, duration: 0.036, gain: 0.02, type: "sine" });
      },
      confirm() {
        vibrate([10, 26, 16]);
        tone({ freqStart: 587.33, freqEnd: 620, duration: 0.055, gain: 0.03, type: "sine" });
        tone({ freqStart: 880, freqEnd: 920, duration: 0.085, gain: 0.032, type: "sine", delay: 0.055 });
      },
      shockwave() {
        vibrate([14, 22, 10]);
        tone({ freqStart: 148, freqEnd: 52, duration: 0.11, gain: 0.055, type: "sine" });
        tone({ freqStart: 520, freqEnd: 240, duration: 0.05, gain: 0.018, type: "triangle" });
      },
    };
  })();

  const syncSoundUI = () => {
    document.querySelectorAll(".sound-toggle").forEach((button) => {
      button.setAttribute("aria-pressed", String(soundEnabled));
      const label = soundEnabled ? "关闭触感音效" : "开启触感音效";
      button.setAttribute("aria-label", label);
      button.title = soundEnabled ? "触感音效已开启（点击静音）" : "触感音效已静音（点击开启）";
    });
  };

  document.querySelectorAll(".sound-toggle").forEach((button) => {
    button.addEventListener("click", () => {
      soundEnabled = !soundEnabled;
      try {
        localStorage.setItem("bccl-sound", soundEnabled ? "on" : "off");
      } catch {}
      syncSoundUI();
      if (soundEnabled) {
        haptics.confirm();
        notify("触感音效已开启，轻触按钮与 3D 舞台体验物理回弹。");
      } else {
        notify("触感音效已静音。");
      }
    });
  });
  syncSoundUI();

  /* =========================================================
     Liquid Glass Click Ripple Utility
     ========================================================= */
  const spawnRipple = (element, event) => {
    if (!motionEnabled || !element) return;
    const rect = element.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height) * 1.9;
    const x = event && typeof event.clientX === "number" ? event.clientX - rect.left : rect.width / 2;
    const y = event && typeof event.clientY === "number" ? event.clientY - rect.top : rect.height / 2;

    const ripple = document.createElement("span");
    ripple.className = "tactile-ripple";
    ripple.style.width = `${size}px`;
    ripple.style.height = `${size}px`;
    ripple.style.left = `${x}px`;
    ripple.style.top = `${y}px`;
    element.append(ripple);
    ripple.addEventListener("animationend", () => ripple.remove(), { once: true });
    setTimeout(() => ripple.remove(), 750);
  };

  let heroEngine = null;

  const syncMotion = () => {
    root.classList.toggle("motion-off", !motionEnabled);
    root.classList.toggle("motion-on", motionEnabled);
    document.querySelectorAll(".motion-toggle").forEach((button) => {
      button.setAttribute("aria-pressed", String(motionEnabled));
      const label = motionEnabled ? "关闭动态效果" : "开启动态效果";
      if (button.classList.contains("icon-button")) {
        button.setAttribute("aria-label", label);
        button.title = label;
      }
      const text = button.querySelector(".motion-label");
      if (text)
        text.textContent = `动态效果已${motionEnabled ? "开启" : "关闭"}`;
    });
    if (heroEngine) heroEngine.syncRunState();
  };

  document.querySelectorAll(".motion-toggle").forEach((button) =>
    button.addEventListener("click", () => {
      motionEnabled = !motionEnabled;
      preference = motionEnabled ? "on" : "off";
      try {
        localStorage.setItem("bccl-motion", preference);
      } catch {
        /* Keep the current session preference. */
      }
      syncMotion();
      haptics.tick();
    }),
  );

  reduceMotion.addEventListener("change", () => {
    if (preference === null || preference === undefined) {
      motionEnabled = !reduceMotion.matches;
      syncMotion();
    }
  });
  syncMotion();

  /* =========================================================
     Visibility, Scroll Progress & 3D Staggered Reveal
     ========================================================= */
  let heroVisible = true;
  const syncVisibility = () => {
    root.classList.toggle("page-hidden", document.hidden);
    if (heroEngine) heroEngine.syncRunState();
  };
  document.addEventListener("visibilitychange", syncVisibility);
  syncVisibility();

  const header = document.querySelector("#site-header");
  const progressBar = document.querySelector("#scroll-progress");
  const auroraEl = document.querySelector(".ambient-aurora");
  const heroSectionEl = document.querySelector(".hero");
  const heroContentEl = document.querySelector(".hero-content");
  const heroVisualEl = document.querySelector(".hero-visual");
  const parallaxTargets = [
    ...document.querySelectorAll(".feature-showcase .launcher-preview, .download-card .app-icon-pedestal"),
  ];
  const momentumPanels = [
    ...document.querySelectorAll(".feature-showcase, .extra-card"),
  ];

  // Assign gentle stagger delays to sibling reveal cards & FAQ items
  [".advantages-grid", ".reading-previews", ".downloads-extras"].forEach((selector) => {
    const container = document.querySelector(selector);
    if (!container) return;
    container.querySelectorAll(".reveal").forEach((el, idx) => {
      el.style.setProperty("--reveal-delay", `${Math.min(idx * 90, 360)}ms`);
    });
  });

  document.querySelectorAll(".faq-list details").forEach((el, idx) => {
    el.style.setProperty("--item-delay", `${Math.min(idx * 65, 420)}ms`);
  });

  if ("IntersectionObserver" in window) {
    const revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            revealObserver.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: "0px 0px -36px 0px" },
    );
    document
      .querySelectorAll(".reveal, .faq-list details")
      .forEach((item) => revealObserver.observe(item));
    root.classList.add("js");

    if (heroSectionEl) {
      new IntersectionObserver(([entry]) => {
        heroVisible = entry.isIntersecting;
        root.classList.toggle("hero-outside", !heroVisible);
        if (heroEngine) heroEngine.syncRunState();
      }).observe(heroSectionEl);
    }
  }

  /* =========================================================
     Scroll-Driven Spatial Choreography & Momentum Engine
     ========================================================= */
  let scrollChoreoRaf = 0;
  let lastScrollRawY = window.scrollY || 0;
  let smoothScrollY = lastScrollRawY;
  let scrollVelocity = 0;
  let scrollUpTimer = 0;

  const applyScrollChoreography = () => {
    scrollChoreoRaf = 0;
    const rawY = window.scrollY || 0;
    const vh = Math.max(1, window.innerHeight);

    if (header) header.classList.toggle("is-scrolled", rawY > 18);

    // Smooth scroll interpolation & damped momentum
    const delta = rawY - smoothScrollY;
    const parallax = motionEnabled && !compact.matches;
    if (parallax) {
      smoothScrollY += delta * 0.22;
      scrollVelocity = scrollVelocity * 0.84 + (rawY - lastScrollRawY) * 0.16;
    } else {
      smoothScrollY = rawY;
      scrollVelocity = 0;
    }
    lastScrollRawY = rawY;

    const scrollable = document.documentElement.scrollHeight - vh;
    const totalProgress = scrollable > 0 ? Math.min(1, Math.max(0, rawY / scrollable)) : 0;

    if (progressBar) {
      progressBar.style.transform = `scaleX(${totalProgress})`;
      if (parallax) {
        const glowBoost = 1 + Math.min(2.2, Math.abs(scrollVelocity) * 0.045);
        progressBar.style.setProperty("--progress-glow", glowBoost.toFixed(2));
      }
    }

    if (!parallax) return;

    // 1. Aurora layered depth drift
    if (auroraEl) {
      auroraEl.style.setProperty("--aurora-shift-1", `${(-totalProgress * 90).toFixed(1)}px`);
      auroraEl.style.setProperty("--aurora-shift-2", `${(totalProgress * 115).toFixed(1)}px`);
      auroraEl.style.setProperty("--aurora-shift-3", `${(-totalProgress * 65).toFixed(1)}px`);
    }

    // 2. Hero scroll-exit 3D depth parallax & 3D Canvas fly-through
    if (heroSectionEl) {
      const heroProgress = Math.min(1.2, Math.max(0, smoothScrollY / (vh * 0.92)));
      const clamped = Math.min(1, heroProgress);
      if (heroContentEl) {
        heroContentEl.style.setProperty("--hero-text-y", `${(-clamped * 76).toFixed(1)}px`);
        heroContentEl.style.setProperty("--hero-text-scale", (1 - clamped * 0.055).toFixed(4));
        heroContentEl.style.setProperty("--hero-text-opacity", Math.max(0, 1 - clamped * 1.18).toFixed(3));
      }
      if (heroVisualEl) {
        heroVisualEl.style.setProperty("--hero-visual-y", `${(clamped * 42).toFixed(1)}px`);
        heroVisualEl.style.setProperty("--hero-visual-scale", (1 - clamped * 0.075).toFixed(4));
        heroVisualEl.style.setProperty("--hero-visual-opacity", Math.max(0, 1 - clamped * 1.05).toFixed(3));
      }
      heroSectionEl.style.setProperty("--hero-cue-opacity", Math.max(0, 1 - smoothScrollY / 110).toFixed(3));
      if (heroEngine) {
        heroEngine.setScrollState(clamped, scrollVelocity);
      }
    }

    // 3. Subtle inner parallax for showcase & download art
    for (const el of parallaxTargets) {
      const rect = el.getBoundingClientRect();
      if (rect.bottom < -60 || rect.top > vh + 60) continue;
      const centerNorm = (rect.top + rect.height * 0.5 - vh * 0.5) / vh;
      const shift = Math.max(-16, Math.min(16, centerNorm * 26));
      el.style.setProperty("--scroll-parallax", `${shift.toFixed(1)}px`);
    }

    // 4. Liquid scroll momentum micro-tilt on major glass panels
    const momentumRx = Math.max(-3.2, Math.min(3.2, scrollVelocity * 0.065));
    for (const panel of momentumPanels) {
      panel.style.setProperty("--scroll-momentum-rx", `${momentumRx.toFixed(2)}deg`);
    }

    if (Math.abs(rawY - smoothScrollY) > 0.35 || Math.abs(scrollVelocity) > 0.08) {
      scrollChoreoRaf = requestAnimationFrame(applyScrollChoreography);
    } else {
      smoothScrollY = rawY;
      scrollVelocity = 0;
      for (const panel of momentumPanels) {
        panel.style.setProperty("--scroll-momentum-rx", "0deg");
      }
    }
  };

  let prevEventScrollY = window.scrollY || 0;
  window.addEventListener(
    "scroll",
    () => {
      const nowY = window.scrollY || 0;
      const goingUp = nowY < prevEventScrollY - 4 && nowY > 120;
      prevEventScrollY = nowY;
      if (header && header.classList.contains("edge-dock") && motionEnabled && !compact.matches) {
        if (goingUp) {
          header.classList.add("is-scroll-up");
          clearTimeout(scrollUpTimer);
          scrollUpTimer = setTimeout(() => header.classList.remove("is-scroll-up"), 900);
        } else if (nowY > 20) {
          header.classList.remove("is-scroll-up");
        }
      }
      if (!scrollChoreoRaf) {
        scrollChoreoRaf = requestAnimationFrame(applyScrollChoreography);
      }
    },
    { passive: true },
  );
  compact.addEventListener("change", () => {
    if (compact.matches) {
      heroEngine?.setScrollState(0, 0);
      progressBar?.style.removeProperty("--progress-glow");
      for (const el of parallaxTargets) el.style.removeProperty("--scroll-parallax");
      for (const panel of momentumPanels) panel.style.removeProperty("--scroll-momentum-rx");
    }
    if (!scrollChoreoRaf) applyScrollChoreography();
  });
  applyScrollChoreography();

  /* =========================================================
     True 3D Perspective Voxel Canvas + Force Field & Shockwaves
     ========================================================= */
  const initHero3D = () => {
    const canvas = document.querySelector("#hero-3d-canvas");
    if (!canvas) return null;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    const CUBE_VERTS = [
      [-1, -1, -1],
      [1, -1, -1],
      [1, 1, -1],
      [-1, 1, -1],
      [-1, -1, 1],
      [1, -1, 1],
      [1, 1, 1],
      [-1, 1, 1],
    ];

    const CUBE_FACES = [
      [4, 5, 6, 7],
      [1, 0, 3, 2],
      [5, 1, 2, 6],
      [0, 4, 7, 3],
      [3, 7, 6, 2],
      [0, 1, 5, 4],
    ];

    const LIGHT = (() => {
      const lx = -0.35;
      const ly = -0.75;
      const lz = 0.56;
      const len = Math.hypot(lx, ly, lz);
      return [lx / len, ly / len, lz / len];
    })();

    let seed = 150213;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const cubes = Array.from({ length: 24 }, (_, idx) => {
      const side = idx % 2 === 0 ? -1 : 1;
      const spreadX = (0.16 + rand() * 0.86) * side;
      return {
        nx: spreadX,
        ny: (rand() - 0.5) * 1.45,
        z: 180 + rand() * 640,
        size: 16 + rand() * 26,
        rx: rand() * Math.PI * 2,
        ry: rand() * Math.PI * 2,
        rz: rand() * Math.PI * 2,
        vrx: (rand() - 0.5) * 0.42,
        vry: (rand() - 0.5) * 0.52,
        vrz: (rand() - 0.5) * 0.28,
        bobPhase: rand() * Math.PI * 2,
        bobAmp: 8 + rand() * 14,
        bobSpeed: 0.45 + rand() * 0.55,
        accentKind: idx % 5 === 0 ? "warm" : idx % 3 === 0 ? "secondary" : "primary",
        wireOnly: idx % 6 === 0,
        // Interactive physics state
        ox: 0,
        oy: 0,
        vx: 0,
        vy: 0,
        spinBoost: 0,
        glowBoost: 0,
      };
    });

    const motes = Array.from({ length: 36 }, () => ({
      x: rand(),
      y: rand(),
      r: 1.1 + rand() * 2.1,
      vy: 0.012 + rand() * 0.025,
      sway: rand() * Math.PI * 2,
      alpha: 0.22 + rand() * 0.5,
      warm: rand() > 0.72,
    }));

    const shockwaves = [];

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = 0;
    let lastTime = 0;
    let elapsed = 0;

    let pointerX = 0;
    let pointerY = 0;
    let pointerPxX = -9999;
    let pointerPxY = -9999;
    let pointerActive = false;
    let camX = 0;
    let camY = 0;
    let scrollProgress = 0;
    let scrollSpeedBoost = 0;

    const setScrollState = (progress, velocity) => {
      scrollProgress = Math.max(0, Math.min(1, progress || 0));
      scrollSpeedBoost = Math.min(4, Math.abs(velocity || 0) * 0.045);
    };

    const getPalette = () => {
      const hue = Number(getComputedStyle(root).getPropertyValue("--hue")) || 216;
      const dark = root.dataset.mode === "dark";
      return { hue, hue2: (hue + 38) % 360, warm: 32, dark };
    };
    let palette = getPalette();

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const density = Math.min(window.devicePixelRatio || 1, compact.matches ? 1.25 : 1.5);
      if (width === rect.width && height === rect.height && dpr === density) return;
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      dpr = density;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
      render(0);
    };

    const pulseAt = (clientX, clientY, strength = 1) => {
      if (!motionEnabled) return;
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      shockwaves.push({
        x,
        y,
        radius: 18,
        maxRadius: Math.max(width, height) * 0.48,
        alpha: 0.85,
        strength,
      });

      const cx = width * 0.52;
      const cy = height * 0.48;
      const fov = Math.max(460, Math.min(width * 0.78, 780));
      for (const cube of cubes) {
        const scale = fov / cube.z;
        const sx = cx + (cube.nx * width * 0.58 + cube.ox) * scale;
        const sy = cy + (cube.ny * height * 0.46 + cube.oy) * scale;
        const dx = sx - x;
        const dy = sy - y;
        const dist = Math.hypot(dx, dy) || 1;
        const falloff = Math.max(0, 1 - dist / 520);
        if (falloff > 0.02) {
          const impulse = (380 * falloff * falloff * strength) / Math.max(0.45, scale);
          cube.vx += (dx / dist) * impulse;
          cube.vy += (dy / dist) * impulse;
          cube.spinBoost = Math.min(5.5, cube.spinBoost + 3.2 * falloff * strength);
          cube.glowBoost = Math.min(1, cube.glowBoost + 0.85 * falloff);
        }
      }
      syncRunState();
    };

    const drawPerspectiveGrid = (cx, cy, fov) => {
      const { hue, dark } = palette;
      const floorY = height * 0.42;
      const horizonY = cy + camY * 14 + height * 0.08;
      ctx.save();
      ctx.lineWidth = 1;

      for (let i = 1; i <= 10; i++) {
        const z = 140 + i * 95 - ((elapsed * 26) % 95);
        const scale = fov / z;
        const y = horizonY + floorY * scale;
        if (y > height + 10 || y < horizonY) continue;
        const alpha = Math.max(0, Math.min(1, (1 - i / 11) * (dark ? 0.16 : 0.12)));
        ctx.strokeStyle = `hsla(${hue}, 65%, ${dark ? 68 : 44}%, ${alpha})`;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      const vx = cx - camX * 48;
      const rayCount = 12;
      const grad = ctx.createLinearGradient(0, horizonY, 0, height);
      grad.addColorStop(0, `hsla(${hue}, 70%, ${dark ? 68 : 44}%, 0)`);
      grad.addColorStop(1, `hsla(${hue}, 70%, ${dark ? 68 : 44}%, ${dark ? 0.14 : 0.1})`);
      ctx.strokeStyle = grad;
      ctx.beginPath();
      for (let i = -rayCount; i <= rayCount; i++) {
        const bx = vx + i * 155;
        ctx.moveTo(vx, horizonY);
        ctx.lineTo(bx, height + 20);
      }
      ctx.stroke();
      ctx.restore();
    };

    const render = (dt) => {
      elapsed += dt;
      camX += (pointerX - camX) * Math.min(1, dt * 4.5 + (dt === 0 ? 1 : 0));
      camY += (pointerY - camY) * Math.min(1, dt * 4.5 + (dt === 0 ? 1 : 0));

      ctx.clearRect(0, 0, width, height);

      const cx = width * 0.52;
      const cy = height * 0.48;
      const fov = Math.max(460, Math.min(width * 0.78, 780));
      const { hue, hue2, warm, dark } = palette;

      drawPerspectiveGrid(cx, cy, fov);

      // Draw expanding 3D tactile shockwaves
      for (let i = shockwaves.length - 1; i >= 0; i--) {
        const sw = shockwaves[i];
        if (dt > 0) {
          sw.radius += (560 + sw.strength * 140) * dt;
          sw.alpha = Math.max(0, 1 - sw.radius / sw.maxRadius);
        }
        if (sw.alpha <= 0.01) {
          shockwaves.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
        ctx.lineWidth = 2.2 * sw.alpha + 0.6;
        ctx.strokeStyle = `hsla(${hue}, 88%, ${dark ? 76 : 50}%, ${sw.alpha * 0.55})`;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(sw.x, sw.y, sw.radius * 0.76, 0, Math.PI * 2);
        ctx.lineWidth = 1.1;
        ctx.strokeStyle = `hsla(${warm}, 90%, ${dark ? 72 : 52}%, ${sw.alpha * 0.36})`;
        ctx.stroke();
        ctx.restore();
      }

      // Drifting particles
      for (const m of motes) {
        if (dt > 0) {
          m.y -= m.vy * dt;
          if (m.y < -0.05) m.y = 1.05;
        }
        const mx = (m.x * width + Math.sin(elapsed * 0.8 + m.sway) * 16 - camX * 18 + width) % width;
        const my = m.y * height - camY * 12;
        const h = m.warm ? warm : hue;
        ctx.fillStyle = `hsla(${h}, 85%, ${dark ? 76 : 52}%, ${m.alpha * (dark ? 0.75 : 0.55)})`;
        ctx.beginPath();
        ctx.arc(mx, my, m.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Update cube spring repulsion & Z-sort (with scroll fly-through depth)
      const scrollDepthShift = scrollProgress * 145;
      const scrollVerticalShift = -scrollProgress * height * 0.24;
      const projectedCubes = cubes.map((cube) => {
        const bob = Math.sin(elapsed * cube.bobSpeed + cube.bobPhase) * cube.bobAmp;
        const effDepth = Math.max(95, cube.z - scrollDepthShift);
        const baseX = cube.nx * (width * 0.58) - camX * (320 / effDepth) * 52;
        const baseY = cube.ny * (height * 0.46) + bob + scrollVerticalShift - camY * (320 / effDepth) * 38;

        if (dt > 0) {
          // Soft pointer force field around cursor
          if (pointerActive) {
            const scale = fov / effDepth;
            const screenX = cx + (baseX + cube.ox) * scale;
            const screenY = cy + (baseY + cube.oy) * scale;
            const dx = screenX - pointerPxX;
            const dy = screenY - pointerPxY;
            const dist = Math.hypot(dx, dy);
            const radius = 190;
            if (dist > 1 && dist < radius) {
              const force = (1 - dist / radius) * 540 * dt;
              cube.vx += (dx / dist) * force;
              cube.vy += (dy / dist) * force;
              cube.glowBoost = Math.min(1, cube.glowBoost + dt * 4.5);
              cube.spinBoost = Math.min(3.5, cube.spinBoost + dt * 2.2);
            }
          }

          // Underdamped spring return toward origin
          const springK = 16;
          const damping = 5.2;
          cube.vx += (-cube.ox * springK - cube.vx * damping) * dt;
          cube.vy += (-cube.oy * springK - cube.vy * damping) * dt;
          cube.ox += cube.vx * dt;
          cube.oy += cube.vy * dt;

          const spinFactor = 1 + cube.spinBoost + scrollSpeedBoost;
          cube.rx += cube.vrx * spinFactor * dt;
          cube.ry += cube.vry * spinFactor * dt;
          cube.rz += cube.vrz * spinFactor * dt;
          cube.spinBoost = Math.max(0, cube.spinBoost - dt * 2.6);
          cube.glowBoost = Math.max(0, cube.glowBoost - dt * 2.2);
        }

        return {
          cube,
          worldX: baseX + cube.ox,
          worldY: baseY + cube.oy,
          depth: effDepth,
        };
      });

      projectedCubes.sort((a, b) => b.depth - a.depth);

      for (const item of projectedCubes) {
        const { cube, worldX, worldY, depth } = item;
        const cosX = Math.cos(cube.rx);
        const sinX = Math.sin(cube.rx);
        const cosY = Math.cos(cube.ry);
        const sinY = Math.sin(cube.ry);
        const cosZ = Math.cos(cube.rz);
        const sinZ = Math.sin(cube.rz);

        const transformed = CUBE_VERTS.map(([vx, vy, vz]) => {
          const x0 = vx * cube.size;
          const y0 = vy * cube.size;
          const z0 = vz * cube.size;
          const y1 = y0 * cosX - z0 * sinX;
          const z1 = y0 * sinX + z0 * cosX;
          const x2 = x0 * cosY + z1 * sinY;
          const z2 = -x0 * sinY + z1 * cosY;
          const x3 = x2 * cosZ - y1 * sinZ;
          const y3 = x2 * sinZ + y1 * cosZ;
          const pz = depth + z2;
          const scale = fov / Math.max(80, pz);
          return {
            wx: x3,
            wy: y3,
            wz: z2,
            sx: cx + (worldX + x3) * scale,
            sy: cy + (worldY + y3) * scale,
            pz,
          };
        });

        const baseHue =
          cube.accentKind === "warm"
            ? warm
            : cube.accentKind === "secondary"
              ? hue2
              : hue;
        const depthFade = Math.max(0.22, Math.min(0.95, 1 - (depth - 180) / 760));
        const boost = cube.glowBoost;

        const visibleFaces = [];
        for (const face of CUBE_FACES) {
          const p0 = transformed[face[0]];
          const p1 = transformed[face[1]];
          const p2 = transformed[face[2]];
          const p3 = transformed[face[3]];

          const ax = p1.sx - p0.sx;
          const ay = p1.sy - p0.sy;
          const bx = p2.sx - p0.sx;
          const by = p2.sy - p0.sy;
          const cross = ax * by - ay * bx;

          if (!cube.wireOnly && cross >= 0) continue;

          const e1x = p1.wx - p0.wx;
          const e1y = p1.wy - p0.wy;
          const e1z = p1.wz - p0.wz;
          const e2x = p2.wx - p0.wx;
          const e2y = p2.wy - p0.wy;
          const e2z = p2.wz - p0.wz;
          let nx = e1y * e2z - e1z * e2y;
          let ny = e1z * e2x - e1x * e2z;
          let nz = e1x * e2y - e1y * e2x;
          const nlen = Math.hypot(nx, ny, nz) || 1;
          nx /= nlen;
          ny /= nlen;
          nz /= nlen;
          const shade = Math.max(
            0.15,
            Math.min(1, (nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) * 0.55 + 0.55),
          );
          const avgZ = (p0.pz + p1.pz + p2.pz + p3.pz) * 0.25;

          visibleFaces.push({ pts: [p0, p1, p2, p3], shade, avgZ });
        }

        visibleFaces.sort((a, b) => b.avgZ - a.avgZ);

        for (const f of visibleFaces) {
          ctx.beginPath();
          ctx.moveTo(f.pts[0].sx, f.pts[0].sy);
          ctx.lineTo(f.pts[1].sx, f.pts[1].sy);
          ctx.lineTo(f.pts[2].sx, f.pts[2].sy);
          ctx.lineTo(f.pts[3].sx, f.pts[3].sy);
          ctx.closePath();

          if (!cube.wireOnly) {
            const lightness = dark ? 24 + f.shade * 38 + boost * 14 : 66 + f.shade * 26;
            const alpha = Math.min(0.65, depthFade * (dark ? 0.24 : 0.26) + boost * 0.16);
            ctx.fillStyle = `hsla(${baseHue}, 78%, ${lightness}%, ${alpha})`;
            ctx.fill();
          }

          ctx.lineWidth = (cube.wireOnly ? 1.2 : 1.05) + boost * 0.8;
          ctx.strokeStyle = `hsla(${baseHue}, 92%, ${dark ? 74 + boost * 14 : 46}%, ${Math.min(1, depthFade * (cube.wireOnly ? 0.42 : 0.52) + boost * 0.35)})`;
          ctx.stroke();
        }
      }
    };

    const tick = (now) => {
      rafId = 0;
      if (!motionEnabled || document.hidden || !heroVisible) return;
      rafId = requestAnimationFrame(tick);
      // Only limit the decorative canvas. Touch and drag feedback run at display speed.
      const interval = 1000 / (compact.matches ? 30 : 60);
      if (lastTime && now - lastTime < interval - 1) return;
      const dt = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : 0.016;
      lastTime = now;
      render(dt);
    };

    const syncRunState = () => {
      const shouldRun = motionEnabled && !document.hidden && heroVisible;
      if (shouldRun && !rafId) {
        lastTime = 0;
        rafId = requestAnimationFrame(tick);
      } else if (!shouldRun && rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    window.addEventListener("pointermove", (event) => {
      if (!motionEnabled || !heroVisible || event.pointerType === "touch") return;
      pointerX = (event.clientX / window.innerWidth - 0.5) * 2;
      pointerY = (event.clientY / window.innerHeight - 0.5) * 2;
      const rect = canvas.getBoundingClientRect();
      pointerPxX = event.clientX - rect.left;
      pointerPxY = event.clientY - rect.top;
      pointerActive =
        pointerPxX >= 0 && pointerPxX <= rect.width && pointerPxY >= 0 && pointerPxY <= rect.height;
    }, { passive: true });

    window.addEventListener("pointerleave", () => {
      pointerActive = false;
    });

    const heroSection = document.querySelector(".hero");
    if (heroSection) {
      heroSection.addEventListener("pointerdown", (event) => {
        if (event.target.closest("a, button, #hero-3d-stage")) return;
        pulseAt(event.clientX, event.clientY, 0.85);
        haptics.shockwave();
      });
    }

    if ("ResizeObserver" in window) new ResizeObserver(resize).observe(canvas);
    else window.addEventListener("resize", resize, { passive: true });
    compact.addEventListener("change", resize);
    window.addEventListener("bccl:themechange", (event) => {
      palette = getPalette();
      render(0);
      if (event.detail?.hue !== undefined) {
        haptics.chime(event.detail.hue);
      }
    });

    resize();
    syncRunState();

    return { syncRunState, pulseAt, setScrollState };
  };

  heroEngine = initHero3D();

  /* =========================================================
     Hero 3D Stage: Underdamped Spring Physics + Tactile Orbit
     ========================================================= */
  const heroStage = document.querySelector("#hero-3d-stage");
  if (heroStage) {
    const baseRx = 0;
    const baseRy = 0;

    let rx = baseRx;
    let ry = baseRy;
    let scale = 1;
    let vRx = 0;
    let vRy = 0;
    let vScale = 0;

    let targetRx = baseRx;
    let targetRy = baseRy;
    let targetScale = 1;

    let dragging = false;
    let startX = 0;
    let startY = 0;
    let dragStartRx = baseRx;
    let dragStartRy = baseRy;
    let lastTickStep = 0;
    let stageRaf = 0;
    let lastStageTs = 0;

    const writeStageVars = () => {
      heroStage.style.setProperty("--stage-rx", `${rx.toFixed(2)}deg`);
      heroStage.style.setProperty("--stage-ry", `${ry.toFixed(2)}deg`);
      heroStage.style.setProperty("--stage-scale", scale.toFixed(4));
    };

    const runSpring = (now) => {
      stageRaf = 0;
      if (!motionEnabled || document.hidden) {
        rx = targetRx;
        ry = targetRy;
        scale = targetScale;
        vRx = 0;
        vRy = 0;
        vScale = 0;
        writeStageVars();
        return;
      }
      const dt = lastStageTs ? Math.min(0.032, (now - lastStageTs) / 1000) : 0.016;
      lastStageTs = now;

      const k = dragging ? 340 : 185;
      const d = dragging ? 26 : 13.5;
      const ks = 290;
      const ds = 17;

      vRx += ((targetRx - rx) * k - vRx * d) * dt;
      vRy += ((targetRy - ry) * k - vRy * d) * dt;
      vScale += ((targetScale - scale) * ks - vScale * ds) * dt;

      rx += vRx * dt;
      ry += vRy * dt;
      scale += vScale * dt;
      writeStageVars();

      const settled =
        Math.abs(targetRx - rx) < 0.02 &&
        Math.abs(targetRy - ry) < 0.02 &&
        Math.abs(targetScale - scale) < 0.0005 &&
        Math.abs(vRx) < 0.04 &&
        Math.abs(vRy) < 0.04 &&
        Math.abs(vScale) < 0.004;

      if (!settled || dragging) {
        stageRaf = requestAnimationFrame(runSpring);
      } else {
        rx = targetRx;
        ry = targetRy;
        scale = targetScale;
        writeStageVars();
      }
    };

    const wakeSpring = () => {
      if (!stageRaf) {
        lastStageTs = 0;
        stageRaf = requestAnimationFrame(runSpring);
      }
    };

    const setTarget = (nextRx, nextRy, nextScale = targetScale) => {
      targetRx = Math.max(-30, Math.min(30, nextRx));
      targetRy = Math.max(-38, Math.min(38, nextRy));
      targetScale = nextScale;
      wakeSpring();
    };

    heroStage.addEventListener("pointerdown", (event) => {
      if (!motionEnabled) return;
      dragging = true;
      startX = event.clientX;
      startY = event.clientY;
      dragStartRx = rx;
      dragStartRy = ry;
      lastTickStep = 0;
      heroStage.classList.add("is-dragging", "is-pressed");
      heroStage.setPointerCapture?.(event.pointerId);
      haptics.press();
      setTarget(rx, ry, 0.962);
    });

    heroStage.addEventListener("pointermove", (event) => {
      if (!motionEnabled) return;
      if (dragging) {
        const dx = event.clientX - startX;
        const dy = event.clientY - startY;
        const nextRx = dragStartRx - dy * 0.18;
        const nextRy = dragStartRy + dx * 0.24;
        const step = Math.floor(Math.hypot(dx, dy) / 52);
        if (step !== lastTickStep) {
          lastTickStep = step;
          haptics.tick();
        }
        setTarget(nextRx, nextRy, 0.968);
        return;
      }
      const rect = heroStage.getBoundingClientRect();
      const nx = (event.clientX - rect.left) / rect.width - 0.5;
      const ny = (event.clientY - rect.top) / rect.height - 0.5;
      setTarget(baseRx - ny * 17, baseRy + nx * 23, 1.012);
    });

    const endDrag = (event) => {
      if (!dragging) return;
      const moved = event ? Math.hypot(event.clientX - startX, event.clientY - startY) : 99;
      dragging = false;
      heroStage.classList.remove("is-dragging", "is-pressed");
      if (moved < 9 && event) {
        // Quick tap triggers tactile 3D shockwave + spring bounce!
        vScale += 0.95;
        haptics.shockwave();
        if (heroEngine) heroEngine.pulseAt(event.clientX, event.clientY, 1.15);
      } else {
        haptics.release();
      }
      setTarget(baseRx, baseRy, 1);
    };

    heroStage.addEventListener("pointerup", endDrag);
    heroStage.addEventListener("pointercancel", () => endDrag(null));
    heroStage.addEventListener("pointerleave", () => {
      if (!dragging) setTarget(baseRx, baseRy, 1);
    });
  }

  /* =========================================================
     3D Tilt Cards: Spotlight Glare + Deep Physical Press
     ========================================================= */
  document.querySelectorAll("[data-tilt]").forEach((card) => {
    const maxTilt = Number(card.dataset.tiltMax) || 9;

    card.addEventListener("pointermove", (event) => {
      if (!motionEnabled || !finePointer.matches) return;
      const rect = card.getBoundingClientRect();
      const px = (event.clientX - rect.left) / rect.width;
      const py = (event.clientY - rect.top) / rect.height;
      const rx = (0.5 - py) * maxTilt;
      const ry = (px - 0.5) * maxTilt;
      card.classList.add("is-tilting");
      card.style.setProperty("--rx", `${rx.toFixed(2)}deg`);
      card.style.setProperty("--ry", `${ry.toFixed(2)}deg`);
      card.style.setProperty("--gx", `${(px * 100).toFixed(1)}%`);
      card.style.setProperty("--gy", `${(py * 100).toFixed(1)}%`);
      card.style.setProperty("--glare-opacity", "1");
    });

    card.addEventListener("pointerdown", (event) => {
      if (!motionEnabled) return;
      if (event.target.closest("a, button, summary")) return;
      card.classList.add("is-pressed");
      haptics.press();
    });

    const releaseCard = () => {
      if (card.classList.contains("is-pressed")) {
        card.classList.remove("is-pressed");
        haptics.release();
      }
    };

    card.addEventListener("pointerup", releaseCard);
    card.addEventListener("pointercancel", releaseCard);
    card.addEventListener("pointerleave", () => {
      card.classList.remove("is-tilting", "is-pressed");
      card.style.setProperty("--rx", "0deg");
      card.style.setProperty("--ry", "0deg");
      card.style.setProperty("--glare-opacity", "0");
    });
  });

  /* =========================================================
     Magnetic Pull + Liquid Ripples + Dual-Stage Button Haptics
     ========================================================= */
  const magneticSelector = ".button, .icon-button, .version-pill";
  document.querySelectorAll(magneticSelector).forEach((el) => {
    el.addEventListener("pointermove", (event) => {
      if (!motionEnabled || !finePointer.matches || el.disabled) return;
      const rect = el.getBoundingClientRect();
      const nx = (event.clientX - rect.left) / rect.width - 0.5;
      const ny = (event.clientY - rect.top) / rect.height - 0.5;
      const pull = el.classList.contains("icon-button") ? 5 : 7;
      el.style.setProperty("--mag-x", `${(nx * pull).toFixed(2)}px`);
      el.style.setProperty("--mag-y", `${(ny * pull).toFixed(2)}px`);
    });
    el.addEventListener("pointerleave", () => {
      el.style.setProperty("--mag-x", "0px");
      el.style.setProperty("--mag-y", "0px");
    });
  });

  const rippleSelector =
    ".button, .icon-button, .theme-choice, .feature-tabs button, .download-links a, .download-links button, .footer-links a, .footer-links button, .version-pill, .faq-list summary";

  document.addEventListener("pointerdown", (event) => {
    const target = event.target.closest(rippleSelector);
    if (!target || target.disabled) return;
    target.classList.add("is-pressed");
    spawnRipple(target, event);
    if (!target.matches(".sound-toggle")) {
      haptics.press();
    }
  });

  const clearPressed = (event) => {
    const active = document.querySelectorAll(".is-pressed");
    if (!active.length) return;
    active.forEach((el) => {
      if (el !== heroStage && !el.hasAttribute("data-tilt")) {
        el.classList.remove("is-pressed");
      }
    });
    const target = event?.target?.closest?.(rippleSelector);
    if (target && !target.disabled && !target.matches(".sound-toggle, [data-theme-choice], #copy-hash")) {
      haptics.release();
    }
  };
  document.addEventListener("pointerup", clearPressed);
  document.addEventListener("pointercancel", clearPressed);

  /* =========================================================
     Subtle Liquid Glass Tactile Cursor Ring (Desktop Only)
     ========================================================= */
  if (finePointer.matches) {
    const cursorEl = document.createElement("div");
    cursorEl.className = "tactile-cursor";
    cursorEl.setAttribute("aria-hidden", "true");
    document.body.append(cursorEl);

    let cx = -100;
    let cy = -100;
    let tx = -100;
    let ty = -100;
    let cursorRaf = 0;

    const animateCursor = () => {
      cursorRaf = 0;
      if (!motionEnabled || document.hidden) return;
      cx += (tx - cx) * 0.28;
      cy += (ty - cy) * 0.28;
      cursorEl.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0)`;
      if (Math.hypot(tx - cx, ty - cy) > 0.35) {
        cursorRaf = requestAnimationFrame(animateCursor);
      }
    };

    const interactiveMatch = "a, button, summary, [data-tilt], #hero-3d-stage, select";

    window.addEventListener("pointermove", (event) => {
      if (!motionEnabled || event.pointerType !== "mouse") return;
      tx = event.clientX;
      ty = event.clientY;
      if (!cursorEl.classList.contains("is-visible")) {
        cx = tx;
        cy = ty;
        cursorEl.classList.add("is-visible");
      }
      cursorEl.classList.toggle("is-hovering", Boolean(event.target.closest(interactiveMatch)));
      if (!cursorRaf) cursorRaf = requestAnimationFrame(animateCursor);
    }, { passive: true });

    window.addEventListener("pointerdown", (event) => {
      if (!motionEnabled || event.pointerType !== "mouse") return;
      cursorEl.classList.add("is-down");
      const pulse = document.createElement("span");
      pulse.className = "tactile-cursor-pulse";
      pulse.style.left = `${event.clientX}px`;
      pulse.style.top = `${event.clientY}px`;
      document.body.append(pulse);
      pulse.addEventListener("animationend", () => pulse.remove(), { once: true });
      setTimeout(() => pulse.remove(), 550);
    }, { passive: true });

    window.addEventListener("pointerup", () => {
      cursorEl.classList.remove("is-down");
    }, { passive: true });

    document.addEventListener("mouseleave", () => {
      cursorEl.classList.remove("is-visible", "is-down", "is-hovering");
    });
  }

  /* =========================================================
     Sentient Edge-Collapsed Toolbar (Living Idle Micro-Gestures)
     ========================================================= */
  const initSentientDock = () => {
    const dock = document.querySelector(".site-header.edge-dock");
    if (!dock) return;
    const handle = dock.querySelector("#dock-handle");
    const sensor = dock.querySelector(".dock-sensor");
    const navBar = dock.querySelector(".nav-bar");
    const mobileMenu = dock.querySelector("#mobile-nav");
    const themeDialog = document.querySelector("#theme-dialog");

    let isOpen = false;
    let closeTimer = 0;
    let idleTimer = 0;
    let gestureTimer = 0;
    let pinnedByTap = false;

    const clearGestures = () => {
      clearTimeout(gestureTimer);
      dock.classList.remove("is-peeking", "is-shimmering", "is-blinking");
    };

    const setOpen = (next, withSound = false) => {
      clearTimeout(closeTimer);
      if (next === isOpen) return;
      isOpen = next;
      clearGestures();
      dock.classList.toggle("is-open", isOpen);
      if (handle) {
        handle.setAttribute("aria-expanded", String(isOpen));
        handle.setAttribute("aria-label", isOpen ? "收起工具栏" : "展开工具栏");
      }
      if (withSound) {
        if (isOpen) haptics.tick();
      }
      if (!isOpen) {
        pinnedByTap = false;
        scheduleIdle();
      } else {
        clearTimeout(idleTimer);
      }
    };

    const scheduleClose = (delay = 280) => {
      clearTimeout(closeTimer);
      closeTimer = setTimeout(() => {
        if (pinnedByTap) return;
        if (mobileMenu && !mobileMenu.hidden) return;
        if (themeDialog && themeDialog.open) return;
        if (dock.matches(":hover")) return;
        setOpen(false);
      }, delay);
    };

    const triggerIdleGesture = () => {
      if (isOpen || document.hidden || !motionEnabled) {
        scheduleIdle();
        return;
      }
      clearGestures();
      const roll = Math.random();
      let cls = "is-shimmering";
      let dur = 1200;
      if (roll < 0.42) {
        cls = "is-peeking";
        dur = 950;
      } else if (roll < 0.72) {
        cls = "is-shimmering";
        dur = 1250;
      } else {
        cls = "is-blinking";
        dur = 820;
      }
      dock.classList.add(cls);
      gestureTimer = setTimeout(() => {
        dock.classList.remove(cls);
        scheduleIdle();
      }, dur);
    };

    const scheduleIdle = (customDelay) => {
      clearTimeout(idleTimer);
      const delay =
        typeof customDelay === "number"
          ? customDelay
          : 5200 + Math.random() * 4600;
      idleTimer = setTimeout(triggerIdleGesture, delay);
    };

    // Hover triggers on top sensor, handle, and expanded bar
    [sensor, handle, navBar].forEach((zone) => {
      if (!zone) return;
      zone.addEventListener("pointerenter", (event) => {
        if (event.pointerType === "touch") return;
        setOpen(true, true);
      });
    });

    dock.addEventListener("pointerleave", (event) => {
      if (event.pointerType === "touch") return;
      scheduleClose(280);
    });

    if (handle) {
      handle.addEventListener("click", (event) => {
        event.stopPropagation();
        pinnedByTap = !isOpen;
        setOpen(!isOpen, true);
      });
    }

    // Subtle magnetic anticipation when cursor approaches top edge
    window.addEventListener(
      "pointermove",
      (event) => {
        if (!motionEnabled || !handle || isOpen || event.pointerType !== "mouse") return;
        if (event.clientY < 135) {
          const proximity = 1 - event.clientY / 135;
          const offsetX = Math.max(-28, Math.min(28, (event.clientX - window.innerWidth / 2) * 0.085));
          const offsetY = proximity * 4.5;
          handle.style.setProperty("--dock-nudge-x", `${offsetX.toFixed(1)}px`);
          handle.style.setProperty("--dock-nudge-y", `${offsetY.toFixed(1)}px`);
        } else {
          handle.style.setProperty("--dock-nudge-x", "0px");
          handle.style.setProperty("--dock-nudge-y", "0px");
        }
      },
      { passive: true },
    );

    document.addEventListener("pointerdown", (event) => {
      if (isOpen && !event.target.closest(".site-header")) {
        pinnedByTap = false;
        setOpen(false);
      }
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && isOpen) {
        pinnedByTap = false;
        setOpen(false);
      }
    });

    // Gentle greeting shimmer shortly after load
    scheduleIdle(1400);
  };

  initSentientDock();

  /* =========================================================
     Mobile Navigation Drawer
     ========================================================= */
  const menu = document.querySelector("#mobile-nav");
  const menuToggle = document.querySelector(".menu-toggle");
  if (menu && menuToggle) {
    const closeMenu = () => {
      menu.hidden = true;
      menuToggle.setAttribute("aria-expanded", "false");
      menuToggle.setAttribute("aria-label", "打开导航");
    };
    menuToggle.addEventListener("click", () => {
      const opening = menu.hidden;
      menu.hidden = !opening;
      menuToggle.setAttribute("aria-expanded", String(opening));
      menuToggle.setAttribute("aria-label", opening ? "关闭导航" : "打开导航");
    });
    menu
      .querySelectorAll("a, button")
      .forEach((link) => link.addEventListener("click", closeMenu));
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !menu.hidden) {
        closeMenu();
        menuToggle.focus();
      }
    });
    document.addEventListener("click", (event) => {
      if (!menu.hidden && !event.target.closest(".site-header")) closeMenu();
    });
    matchMedia("(min-width: 961px)").addEventListener("change", (event) => {
      if (event.matches) closeMenu();
    });
  }

  const sponsorDialog = document.querySelector("#sponsor-dialog");
  document.querySelectorAll('[aria-controls="sponsor-dialog"]').forEach((button) => {
    button.addEventListener("click", () => {
      if (menu?.contains(button)) menuToggle.focus();
      sponsorDialog.showModal();
    });
  });

  /* =========================================================
     Feature Showcase Tabs with 3D Depth Transition
     ========================================================= */
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  const preview = document.querySelector(".preview-stage");
  const sideItems = [...document.querySelectorAll(".sidebar-item")];
  if (tabs.length && preview) {
    const selectTab = (tab) => {
      tabs.forEach((item) => {
        const selected = item === tab;
        item.setAttribute("aria-selected", String(selected));
        item.tabIndex = selected ? 0 : -1;
        const panel = document.getElementById(item.getAttribute("aria-controls"));
        if (panel) panel.hidden = !selected;
      });
      const view = tab.id.replace("tab-", "");
      preview.dataset.preview = view;
      sideItems.forEach((item, index) =>
        item.classList.toggle(
          "active",
          index === { launch: 0, multiplayer: 2, theme: 3 }[view],
        ),
      );
      haptics.tick();
      if (motionEnabled && preview.animate) {
        preview
          .querySelectorAll(".mock-view")
          .forEach((item) =>
            item.getAnimations().forEach((animation) => animation.cancel()),
          );
        const activeMock = preview.querySelector(`.mock-${view}`);
        if (activeMock) {
          activeMock.animate(
            [
              { opacity: 0, transform: "perspective(800px) translateY(10px) rotateX(-8deg) scale(0.97)" },
              { opacity: 1, transform: "perspective(800px) translateY(0) rotateX(0deg) scale(1)" },
            ],
            { duration: 320, easing: "cubic-bezier(0.22, 1.2, 0.36, 1)" },
          );
        }
      }
    };
    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => selectTab(tab));
      tab.addEventListener("keydown", (event) => {
        let next;
        if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
        else if (event.key === "ArrowLeft")
          next = (index + tabs.length - 1) % tabs.length;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = tabs.length - 1;
        else return;
        event.preventDefault();
        tabs[next].focus();
        selectTab(tabs[next]);
      });
    });
  }

  /* =========================================================
     Smooth Native <details> Accordions + Tactile Slide Sound
     ========================================================= */
  document.querySelectorAll("details").forEach((details) => {
    const summary = details.querySelector("summary");
    const content = details.querySelector(".accordion-content");
    if (!summary || !content) return;
    let animation = null;
    let intendedOpen = details.open;
    summary.addEventListener("click", (event) => {
      const opening = !intendedOpen;
      if (opening) haptics.open();
      else haptics.close();

      if (!content.animate || !motionEnabled) return;
      event.preventDefault();
      const from = details.open ? content.getBoundingClientRect().height : 0;
      if (animation) {
        animation.cancel();
        animation = null;
      }
      intendedOpen = opening;
      details.open = true;
      const to = intendedOpen ? content.scrollHeight : 0;
      animation = content.animate(
        [
          { height: `${from}px`, opacity: from === 0 ? 0 : 1 },
          { height: `${to}px`, opacity: intendedOpen ? 1 : 0 },
        ],
        { duration: 280, easing: "cubic-bezier(.2,.85,.3,1)" },
      );
      animation.onfinish = () => {
        details.open = intendedOpen;
        animation = null;
      };
    });
    details.addEventListener("toggle", () => {
      if (!animation) intendedOpen = details.open;
    });
  });

  /* =========================================================
     SHA-256 Copy Button with Tactile Confirm Pop
     ========================================================= */
  const copyHashBtn = document.querySelector("#copy-hash");
  if (copyHashBtn) {
    copyHashBtn.addEventListener("click", async (event) => {
      const btn = event.currentTarget;
      const hash = btn.dataset.hash;
      try {
        if (!navigator.clipboard) throw new Error("Clipboard unavailable");
        await navigator.clipboard.writeText(hash);
        btn.classList.remove("is-confirmed");
        void btn.offsetWidth;
        btn.classList.add("is-confirmed");
        setTimeout(() => btn.classList.remove("is-confirmed"), 1400);
        haptics.confirm();
        notify("SHA-256 已复制，可用于核对下载文件。");
      } catch {
        const details = document.querySelector(".release-details");
        if (details) details.open = true;
        const hashEl = document.querySelector(".file-hash");
        if (hashEl) {
          const range = document.createRange();
          range.selectNodeContents(hashEl);
          const selection = getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
        }
        notify("请在展开的文件信息中手动复制 SHA-256。");
      }
    });
  }

  /* =========================================================
     News & Wiki Screenshot Lightbox Viewer
     ========================================================= */
  const viewer = document.querySelector(".shot-viewer");
  if (viewer) {
    document.querySelectorAll(".reading-previews button").forEach((button) => {
      button.addEventListener("click", () => {
        const source = button.querySelector("img");
        const image = viewer.querySelector("img");
        if (!source || !image) return;
        image.parentElement.className = button.className;
        image.src = source.currentSrc || source.src;
        image.alt = source.alt;
        haptics.open();
        viewer.showModal();
      });
    });
    viewer.addEventListener("click", (event) => {
      if (event.target === viewer) {
        haptics.close();
        viewer.close();
      }
    });
  }

  const yearEl = document.querySelector("#year");
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());
})();

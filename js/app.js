/* Runtime/UI port grounded in bools.exe pseudocode.
   Main loop: 0x4a8c0c; TGL scene+eyes: 0x4ab0f3/0x4ab35c;
   hearts: 0x4ab6bc/0x4ab766/0x4ab7d4; table: 0x4aa4ab. */
(function () {
  "use strict";

  const L = window.BoolsLogic;
  const I = window.BoolsI18n;
  const STAGES = Array.from({ length: 8 }, (_, i) => `assets/stage-0${i + 1}.png`);
  const EYES = ["assets/eyes-open.png", "assets/eyes-half.png", "assets/eyes-closed.png"];
  const EFFECTS = ["assets/heart-a.png", "assets/heart-b.png", "assets/heart-c.png"];
  const TITLE_IMAGE = "assets/bools.jpg";
  const FPS_MS = 20; // Graphics mode 0x32 = 50 Hz (FUN_004a7f40 -> FUN_00492d9b)

  const el = {
    screen: document.getElementById("screen"),
    scene: document.getElementById("scene"),
    transition: document.getElementById("transition"),
    eyes: document.getElementById("eyes"),
    panel: document.getElementById("panel"),
    tableChrome: document.getElementById("table-chrome"),
    tableTitle: document.getElementById("table-title"),
    tableB: document.getElementById("table-b"),
    tableC: document.getElementById("table-c"),
    rows: document.getElementById("rows"),
    typed: document.getElementById("typed"),
    message: document.getElementById("message"),
    effects: document.getElementById("effects"),
    result: document.getElementById("result"),
    resultText: document.getElementById("result-text"),
    resultShadow: document.getElementById("result-shadow"),
    resultShadowText: document.getElementById("result-shadow-text"),
    locale: document.getElementById("locale"),
    flash: document.getElementById("flash"),
    title: document.getElementById("title"),
    titleLocale: document.getElementById("title-locale"),
    localeShell: document.getElementById("locale-shell"),
    copyright: document.getElementById("copyright"),
    pad: document.getElementById("pad"),
    padLocale: document.getElementById("pad-locale"),
    padHint: document.getElementById("pad-hint"),
  };

  const query = new URLSearchParams(window.location.search);
  const seed = query.get("seed");
  const autostart = query.get("autostart") === "1";
  // On-screen pad: coarse pointer by default; ?touch=1 / ?touch=0 forces it on/off.
  const touch = query.get("touch") !== null ? query.get("touch") === "1" : window.matchMedia("(pointer: coarse)").matches;
  /** ?lang= override, then navigator.languages in order; zh-* -> zh-CN; unsupported -> en. */
  function detectLocale() {
    const ids = I.locales.map((l) => l.id);
    const match = (tag) => {
      if (!tag) return null;
      const lc = String(tag).toLowerCase();
      const exact = ids.find((id) => id.toLowerCase() === lc);
      if (exact) return exact;
      const base = lc.split("-")[0];
      if (base === "zh") return ids.find((id) => id.toLowerCase().startsWith("zh")) || null;
      return ids.find((id) => id.toLowerCase() === base) || null;
    };
    const forced = match(query.get("lang"));
    if (forced) return forced;
    const tags = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language];
    for (const tag of tags) {
      const m = match(tag);
      if (m) return m;
    }
    return "en";
  }

  const ui = {
    locale: detectLocale(),
    game: null,
    mode: "intro",
    typed: "",
    message: "",
    queue: [],
    queueDone: null,
    displayStage: null,
    fullViewReturn: "play",
    effects: [],
    eyeFrame: 0,
    eyeStamp: 0,
    eyeDelay: 0,
    ambientTimer: 0,
    idleTimer: 0,
    ambientSeed: null,
    idleSeed: null,
    effectTimer: 0,
    flashTimer: 0,
    transitionTimer: 0,
    rng: Math.random,
  };

  // Native seeds from timeGetTime; use wall-clock milliseconds (performance.now() alone is too predictable).
  const hostTick = Math.floor(performance.timeOrigin + performance.now());
  ui.rng = L.createBlitzRng(seed !== null ? Number(seed) : hostTick);
  const t = () => I.t[ui.locale] || I.t.ru;
  const randInt = (min, max) => L.blitzRandInt(max, min, ui.rng);
  const rand = () => Math.min(0.999999999, Math.max(0.000000001, ui.rng()));
  const randomReal = (high, low = 0) => low + (high - low) * rand();
  // Eye animator is constructed before the intro by FUN_004a7f40.
  ui.eyeStamp = performance.now();
  ui.eyeDelay = Math.trunc(-2000 * Math.log(rand()));
  el.eyes.src = EYES[0];

  function placePad(left, top, width, height) {
    Object.assign(el.pad.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  }

  function fit() {
    const w = window.innerWidth, h = window.innerHeight;
    let scale = Math.min(w, h) / 512, cx = w / 2, cy = h / 2;
    if (touch) {
      if (h >= w) { // portrait: square on top, pad underneath, group centred vertically
        const padH = Math.max(200, Math.min(320, h - w));
        scale = Math.min(w, h - padH) / 512;
        const top = (h - (512 * scale + padH)) / 2;
        cy = top + 256 * scale;
        placePad(0, top + 512 * scale, w, padH);
      } else { // landscape: square on the left, pad on the right
        const padW = Math.max(200, Math.min(300, w - h));
        scale = Math.min(w - padW, h) / 512;
        const left = (w - (512 * scale + padW)) / 2;
        cx = left + 256 * scale;
        placePad(left + 512 * scale, 0, padW, h);
      }
      scale = Math.max(0.2, Math.min(scale, 3));
    } else {
      scale = Math.max(0.4, Math.min(scale, 3));
    }
    el.screen.style.transform = `translate(${cx - w / 2}px, ${cy - h / 2}px) scale(${scale})`;
  }

  function wrap(text, width = 38) {
    const words = String(text || "").split(/\s+/u);
    const lines = [];
    let line = "";
    for (const word of words) {
      if (!word) continue;
      if (!line) line = word;
      else if ([...line].length + 1 + [...word].length <= width) line += " " + word;
      else { lines.push(line); line = word; }
    }
    if (line) lines.push(line);
    return lines.join("\n");
  }

  function assetForStage(index) { return STAGES[Math.max(0, Math.min(7, index))]; }
  function stageForDisplay() {
    return ui.displayStage === null ? (ui.game ? ui.game.state.stage : 0) : ui.displayStage;
  }

  function isGameCanvasMode() {
    return ["play", "win-screen", "fail-screen"].includes(ui.mode);
  }
  function isDialogueMode() {
    return ["dialog", "post-win", "loss-count", "loss-dialog", "game-over-dialog", "final-dialog"].includes(ui.mode);
  }
  function showsScene() {
    return !["title", "intro", "ending", "exited"].includes(ui.mode); // ending = plain black screen with the final message
  }

  function setMessage(text, kind) {
    ui.message = String(text || "");
    el.message.textContent = wrap(ui.message);
    el.message.className = "message" + (kind ? ` ${kind}` : "");
  }

  function renderRows() {
    el.rows.textContent = "";
    if (!ui.game || !isGameCanvasMode()) return;
    ui.game.state.history.forEach((row, index) => {
      const line = document.createElement("div");
      line.className = "row";
      line.style.top = `${57 + 36 * index}px`;
      const number = document.createElement("span");
      number.className = "number";
      number.textContent = `${index + 1}>`;
      const guess = document.createElement("span");
      guess.className = "guess";
      guess.textContent = row.guess;
      const score = document.createElement("span");
      score.className = "score";
      score.textContent = `${row.bulls}    ${row.cows}`;
      line.append(number, guess, score);
      el.rows.appendChild(line);
    });
  }

  function render() {
    document.documentElement.lang = ui.locale;
    const stage = stageForDisplay();
    const onTitle = ui.mode === "title";
    el.title.style.display = onTitle ? "" : "none";
    el.copyright.style.display = onTitle ? "" : "none";
    el.titleLocale.style.display = onTitle ? "" : "none";
    const slot = onTitle ? el.titleLocale : (touch ? el.padLocale : el.localeShell);
    if (el.locale.parentNode !== slot) slot.appendChild(el.locale);
    el.localeShell.style.display = onTitle || touch ? "none" : "";
    el.locale.disabled = !["title", "intro", "play"].includes(ui.mode);
    el.pad.hidden = !touch;
    el.pad.dataset.mode = ui.mode === "play" ? "play" : "other";
    el.pad.dataset.title = onTitle ? "1" : "0";
    el.padHint.textContent = t().tapHint || "";
    el.scene.style.display = showsScene() ? "" : "none";
    if (showsScene()) el.scene.src = assetForStage(stage);
    el.eyes.style.display = showsScene() ? "" : "none";
    el.panel.style.display = isGameCanvasMode() || isDialogueMode() ? "" : "none";
    el.tableChrome.style.display = isGameCanvasMode() ? "" : "none";
    el.tableTitle.textContent = t().tableTitle;
    el.tableB.textContent = t().tableB;
    el.tableC.textContent = t().tableC;
    el.rows.style.display = isGameCanvasMode() ? "" : "none";
    // Once the last (9th) guess row is drawn, the prompt line, ">>" and typed input are hidden.
    const tableFull = !!ui.game && ui.game.state.history.length >= ui.game.config.attempts;
    el.tableChrome.classList.toggle("full", tableFull);
    el.typed.style.display = isGameCanvasMode() && !tableFull ? "" : "none";
    el.typed.textContent = ui.typed;
    el.message.style.display = ui.message ? "" : "none";
    el.effects.style.display = showsScene() && ui.mode !== "transition" ? "" : "none";
    el.flash.style.display = ui.mode === "third-flash" ? "" : "none";
    el.screen.style.background = ui.mode === "exited" || ui.mode === "intro" ? "#000" : "#000";

    el.result.hidden = true;
    el.resultShadow.hidden = true;
    if ((ui.mode === "win-screen" || ui.mode === "fail-screen")) {
      const text = ui.mode === "win-screen" ? t().winScreen : t().failScreen;
      el.resultText.textContent = text;
      el.resultShadowText.textContent = text;
      el.result.hidden = false;
      el.resultShadow.hidden = false;
    }

    if (ui.mode === "intro") el.message.className = "message intro";
    if (ui.mode === "ending") el.message.className = "message ending";

    const full = ui.mode === "full-view";
    if (full) {
      el.panel.style.display = "none";
      el.tableChrome.style.display = "none";
      el.rows.style.display = "none";
      el.typed.style.display = "none";
      el.message.style.display = "none";
      el.result.hidden = true;
      el.resultShadow.hidden = true;
    }
    renderRows();
  }

  function tickEyes(now) {
    if (!showsScene() || ui.mode === "exited") return;
    if (ui.eyeDelay < now - ui.eyeStamp) {
      ui.eyeFrame += 1;
      if (ui.eyeFrame === 3) {
        ui.eyeFrame = 0;
        ui.eyeDelay = Math.trunc(-2000 * Math.log(rand())); // open interval: -2000*log(Rnd(1,0))
        ui.eyeStamp = now;
      } else if (ui.eyeFrame === 2) {
        ui.eyeDelay = Math.trunc(50 + randomReal(150, 0)); // closed frame: 50..200ms
        ui.eyeStamp = now;
      } else if (ui.eyeFrame === 1) {
        ui.eyeDelay = Math.trunc(10 + randomReal(40, 0)); // half frame: 10..50ms
        ui.eyeStamp = now;
      }
      el.eyes.src = EYES[ui.eyeFrame];
    }
  }

  function spawnEffect(x, y, type) {
    const clampedType = Math.max(0, Math.min(2, type | 0));
    const node = document.createElement("img");
    node.className = "effect";
    node.src = EFFECTS[clampedType];
    node.style.left = `${x}px`;
    node.style.top = `${y}px`;
    node.style.opacity = "1";
    el.effects.appendChild(node);
    ui.effects.push({ node, x, y, type: clampedType, alpha: 1, born: performance.now() });
  }

  function tickEffects(now) {
    const keep = [];
    for (const effect of ui.effects) {
      if (now - effect.born > 10) {
        effect.alpha *= 0.95; // FUN_004ab7d4, _DAT_0053c0a4
        if (effect.type === 0) {
          effect.x += Math.trunc(5 * effect.alpha * Math.sin(((1 - effect.alpha) * 1360 * Math.PI) / 180));
          effect.y -= 2;
        } else if (effect.type === 1) {
          effect.x += 1;
          effect.y -= 1;
        } else {
          effect.y -= 1;
        }
      }
      if (effect.alpha < 0.05) {
        effect.node.remove();
        continue;
      }
      effect.node.style.left = `${effect.x}px`;
      effect.node.style.top = `${effect.y}px`;
      effect.node.style.opacity = String(effect.alpha);
      keep.push(effect);
    }
    ui.effects = keep;
  }

  function startAmbientEffects() {
    window.clearTimeout(ui.ambientTimer);
    const wait = ui.ambientSeed !== null ? ui.ambientSeed : randInt(1, 20000);
    ui.ambientSeed = null;
    ui.ambientTimer = window.setTimeout(() => {
      // Native order: schedule next event, choose y=Rnd(300,1)+100, then x=Rnd(512,1).
      ui.ambientSeed = randInt(1, 20000);
      if (ui.mode === "play") {
        const y = randInt(1, 300) + 100;
        const x = randInt(1, 512);
        spawnEffect(x, y, 0);
      }
      startAmbientEffects();
    }, wait);
  }

  function startIdlePrompts() {
    window.clearTimeout(ui.idleTimer);
    const wait = 5000 + (ui.idleSeed !== null ? ui.idleSeed : randInt(1, 10000));
    ui.idleSeed = null;
    ui.idleTimer = window.setTimeout(() => {
      if (ui.mode === "play") {
        const choice = randInt(1, 11) - 1;
        const item = t().idleMessages[choice];
        if (item) { setMessage(item.text); spawnEffect(0x1a4, 0x3c, item.effect); render(); }
      }
      startIdlePrompts();
    }, wait);
  }

  function resetIdlePrompts() {
    ui.idleSeed = randInt(1, 10000);
    startIdlePrompts();
  }

  function stopPlayTimers() {
    window.clearTimeout(ui.ambientTimer);
    window.clearTimeout(ui.idleTimer);
  }

  function startTitle() {
    stopPlayTimers();
    ui.game = null;
    ui.mode = "title";
    ui.typed = "";
    ui.queue = [];
    el.title.src = TITLE_IMAGE;
    setMessage("");
    render();
  }

  function startIntro() {
    stopPlayTimers();
    ui.game = null;
    ui.mode = "intro";
    ui.typed = "";
    ui.queue = t().intro.slice(1);
    ui.queueDone = null;
    setMessage(t().intro[0], "intro");
    render();
  }

  function startRound(first) {
    if (!ui.game) {
      if (first) { ui.idleSeed = randInt(1, 10000); ui.ambientSeed = randInt(1, 5000); }
      ui.game = L.createGame({ rng: ui.rng });
      ui.game.start();
    } else {
      ui.ambientSeed = randInt(1, 10000);
      ui.idleSeed = randInt(1, 10000);
      ui.game.nextRound();
    }
    ui.mode = "play";
    tickEyes(performance.now());
    ui.displayStage = null;
    ui.typed = "";
    ui.queue = [];
    setMessage(first ? t().initialMessage : t().initialMessage);
    render();
    startAmbientEffects();
    startIdlePrompts();
  }

  function setDialogue(lines, mode, done) {
    stopPlayTimers();
    ui.mode = mode;
    ui.queue = lines.slice();
    ui.queueDone = done;
    setMessage(ui.queue.shift() || "");
    render();
  }

  function continueDialogue() {
    if (ui.queue.length > 0) {
      setMessage(ui.queue.shift());
      render();
      return;
    }
    const done = ui.queueDone;
    ui.queueDone = null;
    if (done) done();
  }

  function beginWinResolution() {
    const result = ui.game.resolveWin();
    if (result.kind === "final") {
      setDialogue(t().finalWinLines, "final-dialog", () => {
        ui.game.finishWinDialogue();
        ui.mode = "ending";
        setMessage(t().finalGameMessage, "ending");
        render();
      });
      return;
    }
    const lines = t().winLines[result.dialogStage] || [];
    setDialogue(lines, "dialog", () => {
      const oldStage = ui.game.state.stage;
      ui.game.finishWinDialogue();
      const newStage = ui.game.state.stage;
      showSceneTransition(oldStage, newStage, () => {
        setDialogue([t().postWin], "post-win", () => startRound(false));
      });
    });
  }

  function beginLossResolution() {
    const oldStage = ui.game.state.stage;
    const result = ui.game.resolveLoss();
    ui.displayStage = oldStage; // source changes the scene only after fail dialogue
    if (result.kind === "third_loss") {
      setDialogue(t().thirdLossLines.slice(0, -1), "game-over-dialog", () => runThirdLossFlash(() => {
        ui.mode = "ending";
        setMessage(t().thirdLossLines[t().thirdLossLines.length - 1], "ending");
        render();
      }));
      return;
    }

    const quote = t().failQuotes[randInt(0, t().failQuotes.length - 1)];
    setDialogue([t().failPreamble, quote], "loss-dialog", () => {
      if (result.kind === "no_progress") {
        setDialogue(t().noProgressLines, "game-over-dialog", () => {
          ui.mode = "ending";
          setMessage(t().finalGameMessage, "ending");
          render();
        });
        return;
      }
      showSceneTransition(oldStage, ui.game.state.stage, () => {
        ui.displayStage = null;
        const line = result.failedRounds === 1 ? t().afterFirstLoss : t().afterSecondLoss;
        setDialogue([line], "loss-count", () => startRound(false));
      });
    });
  }

  function showSceneTransition(from, to, done) {
    stopPlayTimers();
    ui.mode = "transition";
    ui.displayStage = from;
    el.scene.src = STAGES[from];
    el.transition.src = STAGES[to];
    el.transition.hidden = false;
    el.transition.style.opacity = "0";
    render();
    let frame = 0;
    window.clearInterval(ui.transitionTimer);
    const timer = ui.transitionTimer = window.setInterval(() => {
      frame += 1;
      el.transition.style.opacity = String(Math.min(1, frame / 40)); // 71 x 10ms; denominator 40
      tickEyes(performance.now());
      if (frame >= 71) {
        window.clearInterval(timer);
        ui.displayStage = to;
        el.scene.src = STAGES[to];
        el.transition.hidden = true;
        el.transition.style.opacity = "0";
        if (ui.mode === "exited") return;
        done();
      }
    }, 10);
  }

  function runThirdLossFlash(done) {
    ui.mode = "third-flash";
    setMessage("");
    render();
    let frame = 0;
    window.clearInterval(ui.flashTimer);
    const timer = ui.flashTimer = window.setInterval(() => {
      frame += 1;
      if (frame <= 51) {
        const c = Math.max(0, 255 - (frame - 1) * 5);
        el.flash.style.background = `rgba(255,${c},${c},0.2)`;
      } else {
        const a = Math.min(1, (frame - 51) / 40);
        el.flash.style.background = `rgba(255,0,0,${a})`;
      }
      if (frame >= 92) {
        window.clearInterval(timer);
        el.flash.style.background = "rgba(255,0,0,0)";
        if (ui.mode === "exited") return;
        done();
      }
    }, 10);
  }

  function submitGuess() {
    if (ui.mode !== "play" || ui.typed.length !== ui.game.config.digits) return;
    const guess = ui.typed;
    const attemptIndex = ui.game.state.attemptsUsed;
    const result = ui.game.submit(guess);
    setMessage(t().initialMessage);
    if (!result.accepted) { render(); return; }
    if (result.outcome === L.PHASE.PLAYING) {
      let msg = t().initialMessage;
      if (attemptIndex === 0) msg = t().firstAttempt;
      if (attemptIndex === 7) msg = t().lastAttempt;
      if (result.score.bulls === 3) msg = t().almost;
      if (result.score.bulls + result.score.cows === 4) msg = t().oneOff;
      setMessage(msg);
      ui.typed = "";
      render();
      return;
    }
    if (result.outcome === L.PHASE.WIN_PENDING) ui.mode = "win-screen";
    else ui.mode = "fail-screen";
    render();
  }

  function handlePlayKey(key) {
    if (key === " ") {
      ui.fullViewReturn = "play";
      ui.mode = "full-view";
      render();
      return;
    }
    // Any character message resets the current caption in the native loop.
    setMessage(t().initialMessage);
    resetIdlePrompts();
    if (/^[0-9]$/.test(key)) {
      if (L.acceptDigit(ui.typed, key, ui.game.config)) ui.typed += key;
      render();
      return;
    }
    if (key === "Backspace") {
      if (ui.typed.length > 0) ui.typed = ui.typed.slice(0, -1);
      render();
      return;
    }
    if (key === "Enter") {
      submitGuess();
      return;
    }
    render();
  }

  function exitGame() {
    stopPlayTimers();
    window.clearInterval(ui.transitionTimer);
    window.clearInterval(ui.flashTimer);
    el.transition.hidden = true;
    el.flash.style.background = "rgba(255,0,0,0)";
    ui.mode = "exited";
    if (ui.game) ui.game.exit();
    render();
    try { window.close(); } catch (_) { /* browser may refuse to close a tab */ }
  }

  /** Single input entry point: keyboard, on-screen pad and taps all end up here. */
  function press(key) {
    if (key === "Escape") { exitGame(); return; }
    // A tab can't be closed by script, so Enter/tap on the exit screen returns to the title.
    if (ui.mode === "exited") { if (key === "Enter") startTitle(); return; }
    if (ui.mode === "title") { startIntro(); return; }
    if (ui.mode === "intro") {
      if (ui.queue.length > 0) { setMessage(ui.queue.shift(), "intro"); render(); }
      else startRound(true);
      return;
    }
    if (ui.mode === "full-view") {
      ui.mode = ui.fullViewReturn;
      render();
      return;
    }
    if (ui.mode === "play") { handlePlayKey(key); return; }
    if (ui.mode === "win-screen") { beginWinResolution(); return; }
    if (ui.mode === "fail-screen") { beginLossResolution(); return; }
    if (ui.mode === "dialog" || ui.mode === "loss-dialog" || ui.mode === "game-over-dialog" || ui.mode === "final-dialog" ||
        ui.mode === "post-win" || ui.mode === "loss-count") {
      continueDialogue();
      return;
    }
    if (ui.mode === "ending") exitGame();
  }

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" &&
        (event.repeat || event.ctrlKey || event.metaKey || event.altKey ||
         ["Shift", "Control", "Alt", "Meta", "CapsLock", "Tab"].includes(event.key))) return;
    if (event.target === el.locale) {
      // Let the dropdown keep arrow/typeahead keys; Enter/Space leave it and act as game keys.
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"].includes(event.key)) return;
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); el.locale.blur(); }
    }
    if (event.key === " ") event.preventDefault();
    press(event.key);
  });

  // Native WM_LBUTTONDOWN / WM_MBUTTONDOWN / WM_RBUTTONDOWN -> TEffect types 0/1/2.
  // Touch/pen/mouse share pointer events: in play a tap spawns a heart, elsewhere a primary tap = Enter.
  el.screen.addEventListener("pointerdown", (event) => {
    if (event.target.closest && event.target.closest(".title-locale")) return;
    if (ui.mode !== "play") {
      if (event.button === 0) press("Enter");
      return;
    }
    const rect = el.screen.getBoundingClientRect();
    const scale = rect.width / 512;
    const x = (event.clientX - rect.left) / scale;
    const y = (event.clientY - rect.top) / scale;
    const type = event.button === 0 ? 0 : event.button === 1 ? 1 : 2;
    spawnEffect(x, y, type);
    if (event.button === 2) event.preventDefault();
  });
  el.screen.addEventListener("contextmenu", (event) => event.preventDefault());

  // On-screen pad (touch devices). pointerdown + preventDefault: no focus steal, no click delay.
  el.pad.addEventListener("pointerdown", (event) => {
    const target = event.target;
    const button = target.closest && target.closest(".key");
    if (button) { event.preventDefault(); press(button.dataset.key); return; }
    // Outside play the empty pad area is a big tap-to-advance zone (the dropdown excepted).
    if (ui.mode !== "play" && !(target.closest && target.closest(".pad-locale"))) {
      event.preventDefault();
      press("Enter");
    }
  });
  el.pad.addEventListener("contextmenu", (event) => event.preventDefault());

  function setupLocale() {
    I.locales.forEach((locale) => {
      const o = document.createElement("option");
      o.value = locale.id;
      o.textContent = locale.label;
      el.locale.appendChild(o);
    });
    el.locale.value = ui.locale;
    el.locale.addEventListener("change", () => {
      if (ui.mode !== "title" && ui.mode !== "intro" && ui.mode !== "play") { el.locale.value = ui.locale; el.locale.blur(); return; }
      const introIndex = ui.mode === "intro" ? t().intro.length - ui.queue.length - 1 : -1;
      ui.locale = el.locale.value;
      if (ui.mode === "intro") {
        setMessage(t().intro[Math.max(0, introIndex)], "intro");
        ui.queue = t().intro.slice(introIndex + 1);
      } else if (ui.mode === "play") {
        setMessage(t().initialMessage);
      }
      render();
      el.locale.blur();
    });
  }

  window.addEventListener("resize", fit);
  window.addEventListener("orientationchange", fit);
  if (window.visualViewport) window.visualViewport.addEventListener("resize", fit);
  window.setInterval(() => {
    if (ui.mode === "transition" || ui.mode === "third-flash") return;
    const now = performance.now();
    tickEyes(now);
    tickEffects(now);
  }, FPS_MS);

  setupLocale();
  fit();
  if (autostart) startRound(true);
  else startTitle();
})();

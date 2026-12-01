/**
 * Rules translated directly from bools.exe's Ghidra pseudocode.
 * Primary source: spec/decompiled/functions/0x4a8c0c.c and companion functions.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BoolsLogic = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const DEFAULTS = Object.freeze({ digits: 4, attempts: 9, stages: 8, allowLeadingZero: true, uniqueDigits: true });

  const ERR = Object.freeze({ LENGTH: "length", NOT_DIGITS: "not_digits", DUPLICATE: "duplicate" });
  const PHASE = Object.freeze({
    PLAYING: "playing",
    WIN_PENDING: "win_pending",
    WIN_DIALOG: "win_dialog",
    WIN_POST: "win_post",
    LOSS_PENDING: "loss_pending",
    LOSS_DIALOG: "loss_dialog",
    GAME_OVER: "game_over",
    FINISHED: "finished",
    EXITED: "exited",
  });

  /** BlitzMax RNG recovered from FUN_004899b4; seed is set from timeGetTime by FUN_004a7f40. */
  function createBlitzRng(seed) {
    let state = (Number(seed) >>> 0) & 0x7fffffff;
    if (state === 0 || state === 0x7fffffff) state = 0x1234;
    const next = () => {
      const q = Math.trunc(state / 0xadc8);
      const r = state - q * 0xadc8;
      let value = (r * 0xbc8f - q * 0xd47) | 0;
      if (value < 0) value += 0x7fffffff;
      state = value >>> 0;
      return state;
    };
    return function () {
      const first = next() & 0x1ffffffc;
      const second = next() & 0x1ffffff8;
      return (second / 0x08000000 + first) / 0x20000000;
    };
  }

  function defaultRng() {
    const now = typeof performance !== "undefined" ? performance.timeOrigin + performance.now() : Date.now();
    return createBlitzRng(Math.floor(now));
  }

  /** FUN_004aa7f9: Random(10,1)-1, rejecting duplicates until four unique digits are stored. */
  function createSecret(config, rng) {
    const random = rng || defaultRng();
    const picked = [];
    while (picked.length < config.digits) {
      const digit = Math.trunc(1 + 10 * random()) - 1;
      if (!picked.includes(digit)) picked.push(digit);
    }
    return picked;
  }

  /** FUN_00489ae3 integer Random(high, low): inclusive lower bound, high exclusive at the RNG edge. */
  function blitzRandInt(high, low, rng) {
    const random = rng || defaultRng();
    const min = Math.min(high, low), max = Math.max(high, low);
    return Math.trunc(min + (max - min + 1) * random());
  }

  /** Main loop 0x4a8c0c: accept ASCII digits, refuse repeats, max four. */
  function acceptDigit(typed, digit, config) {
    const d = String(digit);
    if (!/^[0-9]$/.test(d)) return false;
    if (typed.length >= config.digits) return false;
    if (config.uniqueDigits && typed.includes(d)) return false;
    return true;
  }

  function validateGuess(raw, config) {
    const text = String(raw == null ? "" : raw);
    if (text.length !== config.digits) return { ok: false, code: ERR.LENGTH };
    if (!/^[0-9]+$/.test(text)) return { ok: false, code: ERR.NOT_DIGITS };
    const digits = [...text].map(Number);
    if (config.uniqueDigits && new Set(digits).size !== digits.length) return { ok: false, code: ERR.DUPLICATE };
    return { ok: true, digits };
  }

  /** Main loop 0x4a8c0c: exact-slot matches are bulls; misplaced matches are cows. */
  function scoreGuess(secret, guess) {
    let bulls = 0;
    let cows = 0;
    for (let i = 0; i < secret.length; i += 1) {
      for (let j = 0; j < secret.length; j += 1) {
        if (secret[i] === guess[j]) {
          if (i === j) bulls += 1;
          else cows += 1;
        }
      }
    }
    return { bulls, cows };
  }

  function createGame(options) {
    const config = Object.assign({}, DEFAULTS, (options || {}).config);
    const rng = (options || {}).rng || defaultRng();
    const state = {
      config,
      phase: PHASE.PLAYING,
      stage: 0,          // image-frame index, 0..7 (TGL scene selector)
      round: 1,
      attemptsUsed: 0,
      failedRounds: 0,   // DAT_00538204
      secret: null,
      history: [],
      lastScore: null,
      endReason: null,
    };

    function startRound() {
      state.secret = createSecret(config, rng);
      state.attemptsUsed = 0;
      state.history = [];
      state.lastScore = null;
      state.phase = PHASE.PLAYING;
      state.endReason = null;
      return state;
    }

    function start() {
      state.stage = 0;
      state.round = 1;
      state.failedRounds = 0;
      return startRound();
    }

    function attemptsLeft() { return config.attempts - state.attemptsUsed; }

    function submit(raw) {
      if (state.phase !== PHASE.PLAYING) return { accepted: false, reason: "not_playing" };
      const check = validateGuess(raw, config);
      if (!check.ok) return { accepted: false, reason: check.code };

      const score = scoreGuess(state.secret, check.digits);
      state.attemptsUsed += 1;
      state.lastScore = score;
      const row = { guess: check.digits.join(""), bulls: score.bulls, cows: score.cows };
      // 0x4a8c0c writes the row before it checks the ninth-attempt failure branch.
      state.history.push(row);

      if (score.bulls === config.digits) {
        state.phase = PHASE.WIN_PENDING;
        return { accepted: true, score, outcome: PHASE.WIN_PENDING, row };
      }
      if (state.attemptsUsed >= config.attempts) {
        state.phase = PHASE.LOSS_PENDING;
        return { accepted: true, score, outcome: PHASE.LOSS_PENDING, row };
      }
      return { accepted: true, score, outcome: PHASE.PLAYING, row };
    }

    /** Called after WINRAR! has been displayed and a key is pressed. */
    function resolveWin() {
      if (state.phase !== PHASE.WIN_PENDING) return { kind: "invalid" };
      const dialogStage = state.stage;
      if (dialogStage >= config.stages - 1) {
        state.phase = PHASE.WIN_DIALOG;
        return { kind: "final", dialogStage };
      }
      state.phase = PHASE.WIN_DIALOG;
      return { kind: "continue", dialogStage };
    }

    /** Called after the win dialogue; TGL scene index increments and crossfades. */
    function finishWinDialogue() {
      if (state.phase !== PHASE.WIN_DIALOG) return { kind: "invalid" };
      if (state.stage >= config.stages - 1) {
        state.phase = PHASE.FINISHED;
        state.endReason = "all_scenes";
        return { kind: "finished", stage: state.stage };
      }
      state.stage += 1;
      state.phase = PHASE.WIN_POST;
      return { kind: "scene_changed", stage: state.stage };
    }

    /** Called after U FAIL!; mirrors FUN_004a9d8c's branch order. */
    function resolveLoss() {
      if (state.phase !== PHASE.LOSS_PENDING) return { kind: "invalid" };
      // DAT_00538204==2: the next (third) counted loss runs the terminal sequence.
      if (state.failedRounds >= 2) {
        state.phase = PHASE.GAME_OVER;
        state.endReason = "third_loss";
        return { kind: "third_loss", stage: state.stage };
      }
      // stage 0's no-progress failure ends before incrementing DAT_00538204.
      if (state.stage === 0) {
        state.phase = PHASE.GAME_OVER;
        state.endReason = "no_progress";
        return { kind: "no_progress", stage: 0 };
      }
      state.stage -= 1;
      state.failedRounds += 1;
      state.phase = PHASE.LOSS_DIALOG;
      return { kind: "retry", stage: state.stage, failedRounds: state.failedRounds };
    }

    function nextRound() {
      if (state.phase !== PHASE.WIN_POST && state.phase !== PHASE.LOSS_DIALOG) return state.phase;
      state.round += 1;
      startRound();
      return state.phase;
    }

    function exit() {
      state.phase = PHASE.EXITED;
      state.endReason = "escape";
      return state.phase;
    }

    return { state, start, startRound, submit, resolveWin, finishWinDialogue, resolveLoss, nextRound, exit, attemptsLeft, config, PHASE, ERR };
  }

  return { DEFAULTS, ERR, PHASE, createBlitzRng, blitzRandInt, createSecret, acceptDigit, validateGuess, scoreGuess, createGame };
});

// The board UI. All chess logic (legal moves, check, game end, the engine itself)
// lives in the original Java code, compiled to engine.js and run in worker.js.
// This file only draws the board and passes clicks through.

const $ = (s) => document.querySelector(s);
const boardEl = $(".board");
const statusEl = $(".chess-status");
const files = "abcdefgh";
const pieceNames = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
const asset = (path) => new URL(path, import.meta.url).href; // piece images sit next to this file

let worker, calls, nextId;
let game = null;          // last state() from Java
let you = "w";            // the colour the visitor plays
let flipped = false;
let selected = null;      // square name, e.g. "e2"
let targets = [];
let thinking = false;
let soundOn = true;

// ---------- talking to the Java side ----------

function startWorker() {
  worker?.terminate();
  worker = new Worker(new URL("worker.js", import.meta.url), { type: "module" });
  calls = new Map();
  nextId = 0;
  worker.onmessage = ({ data }) => { calls.get(data.id)?.(data.result); calls.delete(data.id); };
  worker.onerror = () => setStatus("The engine could not start in this browser.");
}

function call(fn, ...args) {
  const id = nextId++;
  return new Promise((resolve) => { calls.set(id, resolve); worker.postMessage({ id, fn, args }); });
}

// ---------- drawing ----------

function parseFen(fen) {
  const squares = {};
  fen.split(" ")[0].split("/").forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { f += +ch; continue; }
      squares[files[f] + (8 - r)] = ch;
      f++;
    }
  });
  return squares;
}

function render() {
  document.body.classList.toggle("flipped-eval", flipped);
  const pieces = parseFen(game.fen);
  const last = game.history.at(-1);
  const lastSquares = last ? [last.slice(0, 2), last.slice(2, 4)] : [];
  boardEl.replaceChildren();
  for (let i = 0; i < 64; i++) {
    const r = flipped ? i >> 3 : 7 - (i >> 3);
    const f = flipped ? 7 - (i & 7) : i & 7;
    const name = files[f] + (r + 1);
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "sq " + ((r + f) % 2 ? "light" : "dark");
    cell.dataset.sq = name;
    if (lastSquares.includes(name)) cell.classList.add("last");
    if (name === selected) cell.classList.add("sel");
    if (name === game.check) cell.classList.add("check");
    if (targets.includes(name)) cell.classList.add(pieces[name] ? "hit" : "dot");
    const p = pieces[name];
    cell.setAttribute("aria-label", name + (p ? " " + (p === p.toUpperCase() ? "white " : "black ") + pieceNames[p.toLowerCase()] : ""));
    if (p) {
      const img = document.createElement("img");
      img.src = asset(`pieces/${p === p.toUpperCase() ? "white" : "black"}_${pieceNames[p.toLowerCase()]}.svg`);
      img.alt = "";
      img.draggable = false;
      cell.append(img);
    }
    if ((flipped ? 7 - (i & 7) : i & 7) === (flipped ? 7 : 0)) cell.dataset.rank = r + 1;
    if (i >> 3 === 7) cell.dataset.file = files[f];
    boardEl.append(cell);
  }
  renderMoves();
  renderResult();
}

function renderMoves() {
  const list = $(".moves");
  list.replaceChildren();
  for (let i = 0; i < game.history.length; i += 2) {
    const li = document.createElement("li");
    li.innerHTML = `<span>${fmt(game.history[i])}</span><span>${game.history[i + 1] ? fmt(game.history[i + 1]) : ""}</span>`;
    list.append(li);
  }
  list.scrollTop = list.scrollHeight;
}

const fmt = (uci) => uci.slice(0, 2) + "–" + uci.slice(2, 4) + (uci[4] ? "=" + uci[4].toUpperCase() : "");

function renderResult() {
  const box = $(".game-over");
  if (game.state === "NOT_DECIDED") { box.hidden = true; return; }
  const winner = game.state === "WHITE_WIN" ? "w" : game.state === "BLACK_WIN" ? "b" : null;
  const text = !winner ? "Draw." : winner === you ? "You won. Nice." : "Checkmate. The engine wins.";
  box.querySelector(".game-over-title").textContent = text;
  box.hidden = false;
  setStatus(text);
}

// Engine scores are in centipawns, positive = good for White. Huge values mean mate.
function showEval(evaluation, lines) {
  const mate = Math.abs(evaluation) > 1e8;
  $(".eval-num").textContent = mate ? (evaluation > 0 ? "White mates" : "Black mates")
    : (evaluation > 0 ? "+" : "") + (evaluation / 100).toFixed(2);
  const white = mate ? (evaluation > 0 ? 1 : 0) : 1 / (1 + Math.exp(-evaluation / 400));
  document.documentElement.style.setProperty("--white-share", white);
  const ol = $(".lines");
  ol.replaceChildren(...lines.map(([m, e]) => {
    const li = document.createElement("li");
    const m8 = Math.abs(e) > 1e8;
    li.innerHTML = `<span>${fmt(m)}</span><span>${m8 ? (e > 0 ? "mate" : "-mate") : (e > 0 ? "+" : "") + (e / 100).toFixed(2)}</span>`;
    return li;
  }));
}

const setStatus = (t) => { statusEl.textContent = t; };

// Sounds are synthesised here, so there are no audio files with unclear licences.
// Which sound plays is still decided by the Java side (the original app's rule:
// a normal move, a capture, or the special one for capturing a rook).
let audio = null;
function play(name) {
  if (!soundOn || !name) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") audio.resume();
  } catch { return; }
  const t = audio.currentTime + 0.01;
  if (name === "move") knock(t, 0.55, 1700);
  else if (name === "capture") { knock(t, 0.7, 1500); knock(t + 0.075, 0.45, 2100); }
  else if (name === "the-rook") [392, 523, 659, 784].forEach((f, i) => chime(t + i * 0.085, f, i === 3 ? 0.35 : 0.22));
}
// a short wooden knock: a burst of filtered noise over a quick low thump
function knock(t, level, pitch) {
  const len = 0.09;
  const buf = audio.createBuffer(1, Math.ceil(audio.sampleRate * len), audio.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
  const noise = audio.createBufferSource();
  noise.buffer = buf;
  const band = audio.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = pitch;
  band.Q.value = 1.4;
  const g = audio.createGain();
  g.gain.setValueAtTime(level, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + len);
  noise.connect(band).connect(g).connect(audio.destination);
  noise.start(t);
  const thump = audio.createOscillator();
  thump.frequency.setValueAtTime(190, t);
  thump.frequency.exponentialRampToValueAtTime(90, t + 0.06);
  const tg = audio.createGain();
  tg.gain.setValueAtTime(level * 0.6, t);
  tg.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
  thump.connect(tg).connect(audio.destination);
  thump.start(t);
  thump.stop(t + 0.08);
}
// a soft bell note, for the rook fanfare
function chime(t, freq, level) {
  const o = audio.createOscillator();
  o.type = "triangle";
  o.frequency.value = freq;
  const g = audio.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(level, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
  o.connect(g).connect(audio.destination);
  o.start(t);
  o.stop(t + 0.4);
}

// ---------- turns ----------

const yourTurn = () => game && !thinking && game.state === "NOT_DECIDED" && (game.fen.split(" ")[1] === you);

async function engineTurn() {
  if (game.state !== "NOT_DECIDED" || game.fen.split(" ")[1] === you) return;
  thinking = true;
  document.body.classList.add("thinking");
  setStatus("The engine is thinking…");
  const ms = +document.querySelector("input[name=time]:checked").value;
  document.documentElement.style.setProperty("--think", ms + "ms");
  const myWorker = worker;
  const res = JSON.parse(await call("engineMove", ms));
  if (myWorker !== worker) return; // a new game started meanwhile
  thinking = false;
  document.body.classList.remove("thinking");
  game = JSON.parse(await call("state"));
  if (res) { play(res.sound); showEval(res.eval, res.lines); }
  setStatus(game.check ? "Check. Your move." : "Your move.");
  render();
}

async function select(sq) {
  selected = sq;
  targets = sq ? (await call("targets", sq)).split(" ").filter(Boolean) : [];
  if (!targets.length) selected = null;
  render();
}

async function tryMove(from, to) {
  let uci = from + to;
  if (await call("isPromotion", from, to)) {
    const choice = await choosePromotion();
    if (!choice) { selected = null; targets = []; render(); return; }
    uci += choice;
  }
  const sound = await call("play", uci);
  selected = null; targets = [];
  if (!sound) { render(); return; }
  play(sound);
  game = JSON.parse(await call("state"));
  render();
  engineTurn();
}

function choosePromotion() {
  const box = $(".promo");
  const row = box.querySelector(".promo-pieces");
  const colour = you === "w" ? "white" : "black";
  row.replaceChildren(...["q", "r", "b", "n"].map((p) => {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.p = p;
    b.setAttribute("aria-label", pieceNames[p]);
    b.innerHTML = `<img src="${asset(`pieces/${colour}_${pieceNames[p]}.svg`)}" alt="">`;
    return b;
  }));
  box.hidden = false;
  row.querySelector("button").focus();
  return new Promise((resolve) => {
    const done = (v) => { box.hidden = true; box.onclick = null; resolve(v); };
    box.onclick = (e) => done(e.target.closest("button")?.dataset.p ?? null);
  });
}

// Click to move, or drag a piece.
let drag = null;

boardEl.addEventListener("pointerdown", (e) => {
  const cell = e.target.closest(".sq");
  if (!cell || !yourTurn()) return;
  const sq = cell.dataset.sq;
  if (selected && targets.includes(sq)) { tryMove(selected, sq); return; }
  const img = cell.querySelector("img");
  if (!img) { select(null); return; }
  select(sq);
  drag = { from: sq, img, x: e.clientX, y: e.clientY, moved: false };
  boardEl.setPointerCapture(e.pointerId);
});

boardEl.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 4) return;
  drag.moved = true;
  const img = boardEl.querySelector(`[data-sq="${drag.from}"] img`);
  if (img) { img.classList.add("dragging"); img.style.translate = `${dx}px ${dy}px`; }
});

boardEl.addEventListener("pointerup", (e) => {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (!d.moved) return;
  const cell = document.elementFromPoint(e.clientX, e.clientY)?.closest(".sq");
  if (cell && cell.dataset.sq !== d.from && targets.includes(cell.dataset.sq)) tryMove(d.from, cell.dataset.sq);
  else render();
});

boardEl.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" && e.key !== " ") return;
  const cell = e.target.closest(".sq");
  if (!cell || !yourTurn()) return;
  e.preventDefault();
  const sq = cell.dataset.sq;
  if (selected && targets.includes(sq)) tryMove(selected, sq);
  else select(sq === selected ? null : sq).then(() => boardEl.querySelector(`[data-sq="${sq}"]`)?.focus());
});

// ---------- buttons ----------

async function newGame() {
  if (thinking || !worker) startWorker(); // stop a running search
  thinking = false;
  document.body.classList.remove("thinking");
  you = document.querySelector("input[name=side]:checked").value;
  flipped = you === "b";
  selected = null; targets = [];
  game = JSON.parse(await call("newGame"));
  showEval(0, []);
  $(".lines").innerHTML = '<li class="muted">Its top candidate moves show up here after it moves.</li>';
  render();
  setStatus(you === "w" ? "You play White. Your move." : "You play Black.");
  engineTurn();
}

document.querySelector("#chess").addEventListener("click", async (e) => {
  const action = e.target.closest("[data-action]")?.dataset.action;
  if (action === "new") newGame();
  if (action === "flip") { flipped = !flipped; render(); }
  if (action === "sound") {
    soundOn = !soundOn;
    e.target.closest("button").setAttribute("aria-pressed", soundOn);
  }
  if (action === "undo" && game && !thinking && game.history.length) {
    // take back to the visitor's last turn
    let n = game.fen.split(" ")[1] === you ? 2 : 1;
    n = Math.min(n, game.history.length);
    game = JSON.parse(await call("takeBack", n));
    if (game.fen.split(" ")[1] !== you) { engineTurn(); }
    selected = null; targets = [];
    render();
    setStatus("Your move.");
  }
});

document.querySelectorAll("input[name=side]").forEach((r) => r.addEventListener("change", newGame));

// Start the engine only when the section comes near the screen, so the CV loads as before.
new IntersectionObserver((entries, observer) => {
  if (!entries.some((e) => e.isIntersecting)) return;
  observer.disconnect();
  startWorker();
  newGame();
  call("backend").then((b) => {
    const note = document.querySelector(".backend-note");
    note.textContent = b === "wasm"
      ? "In your browser it is running as WebAssembly."
      : "Your browser has no WebAssembly GC support, so it is running the JavaScript build of the same Java code.";
    note.hidden = false;
  });
}, { rootMargin: "600px" }).observe(document.querySelector("#chess"));

// Wide screens: the panel sits beside the centred CV and opens on hover or focus.
const wide = matchMedia("(min-width: 75rem)");
const root = document.documentElement;
const setScrollbar = () => root.style.setProperty("--sbw", innerWidth - root.clientWidth + "px");
addEventListener("resize", setScrollbar);
setScrollbar();

// Open the panel on hover or keyboard focus.
// The panel switches layout in one step and then animates only transform and
// clip-path (no re-layout per frame): it starts scaled so its board sits exactly
// over the board it had before, and the clip grows from the old panel outline to
// the new one. Closing runs the same morph backwards, then swaps the layout back.
// The CV slides with a plain CSS transition.
const chessEl = document.querySelector("#chess");
let open = false, closeTimer = 0, morphing = null;
const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
// Slow-motion factor for the open/close animation (1 = normal speed; raise it to debug).
const SLOW = 1;
root.style.setProperty("--morph-open", 500 * SLOW + "ms");

function geometry() {
  return { p: chessEl.getBoundingClientRect(), b: boardEl.getBoundingClientRect() };
}
// A transform + clip that makes the panel laid out as `to` look like it does in `from`.
function lookLike(from, to) {
  const k = from.b.width / to.b.width;
  const dx = from.b.left - to.p.left - (to.b.left - to.p.left) * k;
  const dy = from.b.top - to.p.top - (to.b.top - to.p.top) * k;
  const l = (from.p.left - to.p.left - dx) / k;
  const t = (from.p.top - to.p.top - dy) / k;
  const r = to.p.width - l - from.p.width / k;
  const btm = to.p.height - t - from.p.height / k;
  const rad = parseFloat(getComputedStyle(chessEl).borderTopLeftRadius) || 0;
  return {
    transformOrigin: "0 0",
    transform: `translate(${dx}px, ${dy}px) scale(${k})`,
    clipPath: `inset(${t}px ${r}px ${btm}px ${l}px round ${rad / k}px)`,
  };
}
function itself() {
  const rad = parseFloat(getComputedStyle(chessEl).borderTopLeftRadius) || 0;
  return { transformOrigin: "0 0", transform: "translate(0px, 0px) scale(1)", clipPath: `inset(0px 0px 0px 0px round ${rad}px)` };
}

// An inert copy of the panel, laid over it, for the other side of the morph.
function ghostOf(asOpen) {
  const g = chessEl.cloneNode(true);
  g.removeAttribute("id");
  g.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
  g.querySelectorAll("input").forEach((el) => { el.name += "-ghost"; });
  g.classList.add("chess-ghost");
  g.classList.toggle("is-open", asOpen);
  g.setAttribute("aria-hidden", "true");
  g.inert = true;
  chessEl.after(g);
  g.scrollTop = chessEl.scrollTop;
  return g;
}
const geometryOf = (el) => ({ p: el.getBoundingClientRect(), b: el.querySelector(".board").getBoundingClientRect() });
const transformOnly = ({ transformOrigin, transform }) => ({ transformOrigin, transform });

// One morph, written from small (0) to open (1). Opening plays it forwards, closing
// plays exactly the same thing backwards. The open view starts with its board on the
// small board and fades in; the small view moves its board onto the big one and fades out.
function morph(openEl, restEl, forwards) {
  const rest = geometryOf(restEl), big = geometryOf(openEl);
  const timing = forwards
    ? { duration: 500 * SLOW, easing: EASE }
    : { duration: 450 * SLOW, easing: "cubic-bezier(0.8, 0, 0.8, 0.2)", direction: "reverse" }; // mirrored, so it still eases out
  const a = openEl.animate([
    { ...lookLike(rest, big), opacity: 0, offset: 0 },
    { opacity: 1, offset: 0.6 },
    { ...itself(), opacity: 1, offset: 1 },
  ], { ...timing, fill: "both" });
  const b = restEl.animate([
    { ...itself(), opacity: 1, offset: 0 },
    { opacity: 0, offset: 0.6 },
    { ...lookLike(big, rest), opacity: 0, offset: 1 }, // clipped to the open outline, so its lower part never pokes out
  ], { ...timing, fill: "both" });
  return [a, b];
}

function setOpen(next) {
  clearTimeout(closeTimer);
  closeTimer = 0;
  if (next === open || !wide.matches || morphing) return;
  open = next;
  root.classList.toggle("chess-pushed", open); // the CV starts sliding right away
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { chessEl.classList.toggle("is-open", open); return; }

  let anims, ghost;
  if (open) {
    restRect = chessEl.getBoundingClientRect();
    ghost = ghostOf(false);              // the small view, frozen on top
    chessEl.classList.add("is-open");    // the real panel is the open view
    anims = morph(chessEl, ghost, true);
  } else {
    ghost = ghostOf(false);              // the small view it is heading to
    anims = morph(chessEl, ghost, false);
  }
  morphing = anims[0];
  Promise.allSettled(anims.map((x) => x.finished)).then(() => {
    if (!open) chessEl.classList.remove("is-open");
    ghost.remove();
    anims.forEach((x) => x.cancel());
    morphing = null;
    evaluate();
  });
}

// Hover is tracked by pointer position against the panel's box, re-checked after each
// morph finishes, so the moving snapshots can't make it flicker open and shut.
let px = -1, py = -1;
let restRect = null; // the small panel's box, remembered while open
const within = (r) => r && px >= r.left && px <= r.right && py >= r.top && py <= r.bottom;
// While open, the small panel's box still counts as "inside": otherwise a pointer that
// is over the small panel but outside the open one would make it flicker open/shut.
const inside = () => within(chessEl.getBoundingClientRect()) || (open && within(restRect));
// keyboard focus keeps it open; focus left behind by a mouse click does not
const wantsOpen = () => inside() || !!chessEl.querySelector(":focus-visible");
function evaluate() {
  if (morphing) return;
  if (wantsOpen()) setOpen(true);
  else if (open && !closeTimer) closeTimer = setTimeout(() => { closeTimer = 0; if (!morphing && !wantsOpen()) setOpen(false); }, 200);
}
document.addEventListener("pointermove", (e) => {
  if (e.pointerType !== "mouse") return;
  px = e.clientX; py = e.clientY;
  if (wantsOpen()) { clearTimeout(closeTimer); closeTimer = 0; }
  evaluate();
}, { passive: true });
document.addEventListener("mouseleave", () => { px = py = -1; evaluate(); });
chessEl.addEventListener("focusin", (e) => { if (e.target.matches(":focus-visible")) setOpen(true); });
chessEl.addEventListener("focusout", () => setTimeout(evaluate, 0));
// touch: a tap on the small board opens it, a tap outside closes it
chessEl.addEventListener("pointerdown", (e) => { if (e.pointerType !== "mouse") setOpen(true); });
document.addEventListener("pointerdown", (e) => {
  if (e.pointerType !== "mouse" && open && !chessEl.contains(e.target)) setOpen(false);
});
wide.addEventListener("change", () => { if (!wide.matches) { open = false; chessEl.classList.remove("is-open"); root.classList.remove("chess-pushed"); } });

// "Chess" links: on wide screens open the panel by moving focus into it.
document.addEventListener("click", (e) => {
  if (!wide.matches || !e.target.closest('a[href="#chess"]')) return;
  e.preventDefault();
  boardEl.querySelector(".sq")?.focus({ focusVisible: true }); // counts as keyboard-style focus, so the panel stays open
});

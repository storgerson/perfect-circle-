'use strict';

const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
const overlay = document.getElementById('overlay');
const scoreValueEl = document.getElementById('score-value');
const scoreGradeEl = document.getElementById('score-grade');
const scoreMsgEl = document.getElementById('score-message');
const statRoundness = document.getElementById('stat-roundness');
const statSmoothness = document.getElementById('stat-smoothness');
const statClosure = document.getElementById('stat-closure');
const statSize = document.getElementById('stat-size');
const bestDisplay = document.getElementById('best-score-display');
const bestValueEl = document.getElementById('best-value');
const tryAgainBtn = document.getElementById('try-again');

// ── State ──────────────────────────────────────────────────────────────────
let points = [];
let drawing = false;
let bestScore = null;
let animFrame = null;

// ── Canvas sizing ──────────────────────────────────────────────────────────
function resize() {
  const rect = canvas.getBoundingClientRect();
  canvas.width = rect.width * devicePixelRatio;
  canvas.height = rect.height * devicePixelRatio;
  ctx.scale(devicePixelRatio, devicePixelRatio);
  drawIdle();
}

window.addEventListener('resize', resize);
resize();

// ── Draw helpers ───────────────────────────────────────────────────────────
function logicalSize() {
  return {
    w: canvas.width / devicePixelRatio,
    h: canvas.height / devicePixelRatio,
  };
}

function drawIdle() {
  const { w, h } = logicalSize();
  ctx.clearRect(0, 0, w, h);

  // Faint guide hint (very subtle dashed circle)
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.04)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 8]);
  const r = Math.min(w, h) * 0.35;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawPoints(pts) {
  if (pts.length < 2) return;
  const { w, h } = logicalSize();
  ctx.clearRect(0, 0, w, h);

  ctx.save();
  ctx.strokeStyle = '#7c6af7';
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(124,106,247,0.4)';
  ctx.shadowBlur = 6;

  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.stroke();
  ctx.restore();
}

function drawResult(pts, cx, cy, r, score) {
  const { w, h } = logicalSize();
  ctx.clearRect(0, 0, w, h);

  // Draw ideal circle
  const grade = getGrade(score);
  ctx.save();
  ctx.strokeStyle = grade.color;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 5]);
  ctx.globalAlpha = 0.5;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Draw user stroke
  ctx.save();
  ctx.strokeStyle = '#7c6af7';
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(124,106,247,0.5)';
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.stroke();
  ctx.restore();

  // Center dot
  ctx.save();
  ctx.fillStyle = grade.color;
  ctx.globalAlpha = 0.7;
  ctx.beginPath();
  ctx.arc(cx, cy, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// ── Geometry & scoring ─────────────────────────────────────────────────────
function centroid(pts) {
  let sx = 0, sy = 0;
  for (const p of pts) { sx += p.x; sy += p.y; }
  return { x: sx / pts.length, y: sy / pts.length };
}

function distances(pts, cx, cy) {
  return pts.map(p => Math.hypot(p.x - cx, p.y - cy));
}

// Iteratively refine the best-fit circle center
function fitCircle(pts) {
  let { x: cx, y: cy } = centroid(pts);

  for (let iter = 0; iter < 50; iter++) {
    const dists = distances(pts, cx, cy);
    const r = dists.reduce((a, b) => a + b, 0) / dists.length;
    let dx = 0, dy = 0;
    for (let i = 0; i < pts.length; i++) {
      const d = dists[i] || 1e-9;
      dx += (pts[i].x - cx) * (1 - r / d);
      dy += (pts[i].y - cy) * (1 - r / d);
    }
    cx += dx / pts.length;
    cy += dy / pts.length;
  }

  const dists = distances(pts, cx, cy);
  const r = dists.reduce((a, b) => a + b, 0) / dists.length;
  return { cx, cy, r };
}

function scoreRoundness(pts, cx, cy, r) {
  // How consistently each point sits on the fitted radius
  const dists = distances(pts, cx, cy);
  const deviations = dists.map(d => Math.abs(d - r) / r);
  const meanDev = deviations.reduce((a, b) => a + b, 0) / deviations.length;
  // meanDev=0 → perfect, ~0.2+ → rough
  return Math.max(0, 1 - meanDev * 4);
}

function scoreSmoothness(pts) {
  if (pts.length < 3) return 0;
  // Measure direction change variance
  let angles = [];
  for (let i = 1; i < pts.length - 1; i++) {
    const dx1 = pts[i].x - pts[i-1].x;
    const dy1 = pts[i].y - pts[i-1].y;
    const dx2 = pts[i+1].x - pts[i].x;
    const dy2 = pts[i+1].y - pts[i].y;
    const a1 = Math.atan2(dy1, dx1);
    const a2 = Math.atan2(dy2, dx2);
    let da = a2 - a1;
    // Normalise to [-π, π]
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    angles.push(da);
  }
  const mean = angles.reduce((a, b) => a + b, 0) / angles.length;
  const variance = angles.reduce((s, a) => s + (a - mean) ** 2, 0) / angles.length;
  // Low variance = smooth. variance ~0.01+ starts feeling rough
  return Math.max(0, 1 - variance * 20);
}

function scoreClosure(pts, r) {
  if (pts.length < 2) return 0;
  const first = pts[0], last = pts[pts.length - 1];
  const gap = Math.hypot(last.x - first.x, last.y - first.y);
  // Gap as fraction of diameter
  const frac = gap / (2 * r);
  return Math.max(0, 1 - frac * 2);
}

function scoreSize({ w, h }, r) {
  // Reward circles that use a decent portion of the canvas
  const maxR = Math.min(w, h) * 0.5;
  const minR = Math.min(w, h) * 0.08;
  if (r < minR) return r / minR * 0.5;
  const ideal = maxR * 0.65; // 65% of max
  const ratio = r / ideal;
  // Penalty for tiny or canvas-filling blobs
  return Math.max(0, 1 - Math.abs(1 - ratio) * 1.5);
}

function totalScore(roundness, smoothness, closure, size) {
  // Weighted combination
  const raw = roundness * 0.45 + smoothness * 0.2 + closure * 0.25 + size * 0.1;
  return Math.round(Math.min(100, Math.max(0, raw * 100)));
}

// ── Grade table ────────────────────────────────────────────────────────────
function getGrade(score) {
  if (score >= 97) return { label: 'S',  msg: 'Inhuman. Are you a compass?',     color: '#22d3a5', cls: 'grade-s' };
  if (score >= 90) return { label: 'A+', msg: 'Nearly flawless.',                 color: '#7c6af7', cls: 'grade-a' };
  if (score >= 80) return { label: 'A',  msg: 'Impressively round.',              color: '#7c6af7', cls: 'grade-a' };
  if (score >= 70) return { label: 'B+', msg: 'Solid circle. Not bad.',           color: '#60b4f7', cls: 'grade-b' };
  if (score >= 60) return { label: 'B',  msg: 'Roundish. You tried.',             color: '#60b4f7', cls: 'grade-b' };
  if (score >= 50) return { label: 'C+', msg: 'That\'s a circle. Mostly.',        color: '#f7c26a', cls: 'grade-c' };
  if (score >= 40) return { label: 'C',  msg: 'Inspired by a circle.',            color: '#f7c26a', cls: 'grade-c' };
  if (score >= 25) return { label: 'D',  msg: 'Oval? Squircle? Who knows.',       color: '#f76a6a', cls: 'grade-d' };
  return              { label: 'F',  msg: 'That is not a circle.',             color: '#f76a6a', cls: 'grade-d' };
}

function pct(v) {
  return Math.round(v * 100) + '%';
}

// ── Pointer events ─────────────────────────────────────────────────────────
function getPos(e) {
  const rect = canvas.getBoundingClientRect();
  const src = e.touches ? e.touches[0] : e;
  return {
    x: src.clientX - rect.left,
    y: src.clientY - rect.top,
  };
}

function onStart(e) {
  if (overlay && !overlay.classList.contains('hidden')) return;
  e.preventDefault();
  drawing = true;
  points = [getPos(e)];
  cancelAnimationFrame(animFrame);
}

function onMove(e) {
  if (!drawing) return;
  e.preventDefault();
  const p = getPos(e);
  const last = points[points.length - 1];
  // Throttle: only store if moved at least 2px
  if (Math.hypot(p.x - last.x, p.y - last.y) >= 2) {
    points.push(p);
    drawPoints(points);
  }
}

function onEnd(e) {
  if (!drawing) return;
  drawing = false;
  if (points.length < 20) {
    drawIdle();
    points = [];
    return;
  }
  evaluate();
}

canvas.addEventListener('mousedown',  onStart);
canvas.addEventListener('mousemove',  onMove);
canvas.addEventListener('mouseup',    onEnd);
canvas.addEventListener('mouseleave', onEnd);

canvas.addEventListener('touchstart',  onStart, { passive: false });
canvas.addEventListener('touchmove',   onMove,  { passive: false });
canvas.addEventListener('touchend',    onEnd);
canvas.addEventListener('touchcancel', onEnd);

// ── Evaluate & show result ─────────────────────────────────────────────────
function evaluate() {
  const { w, h } = logicalSize();
  const { cx, cy, r } = fitCircle(points);

  const roundness  = scoreRoundness(points, cx, cy, r);
  const smoothness = scoreSmoothness(points);
  const closure    = scoreClosure(points, r);
  const size       = scoreSize({ w, h }, r);
  const score      = totalScore(roundness, smoothness, closure, size);

  drawResult(points, cx, cy, r, score);

  // Update best
  if (bestScore === null || score > bestScore) bestScore = score;

  showResult(score, roundness, smoothness, closure, size);
}

function showResult(score, roundness, smoothness, closure, size) {
  const grade = getGrade(score);

  scoreValueEl.textContent = score;
  scoreGradeEl.textContent = grade.label;
  scoreGradeEl.className   = grade.cls;
  scoreMsgEl.textContent   = grade.msg;

  statRoundness.textContent = pct(roundness);
  statSmoothness.textContent = pct(smoothness);
  statClosure.textContent   = pct(closure);
  statSize.textContent      = pct(size);

  if (bestScore !== null) {
    bestValueEl.textContent = bestScore;
    bestDisplay.classList.remove('hidden');
  }

  overlay.classList.remove('hidden');
  overlay.classList.add('fade-in');
  // Remove animation class after it plays so it can replay
  overlay.addEventListener('animationend', () => {
    overlay.classList.remove('fade-in');
  }, { once: true });
}

// ── Try again ──────────────────────────────────────────────────────────────
tryAgainBtn.addEventListener('click', () => {
  overlay.classList.add('hidden');
  points = [];
  drawIdle();
});

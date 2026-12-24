// Pure 3D vector & 6DoF math helpers (zero browser/Three.js dependencies).
// Vectors are plain [x, y, z] tuples so simulation state stays lightweight & serializable.

export function vAdd(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function vSub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function vMul(a, s) {
  return [a[0] * s, a[1] * s, a[2] * s];
}

export function vDot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function vCross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function vLenSq(a) {
  return a[0] * a[0] + a[1] * a[1] + a[2] * a[2];
}

export function vLen(a) {
  return Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
}

export function vNorm(a) {
  const l = Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
  if (l < 1e-8) return [0.0, 0.0, 1.0];
  return [a[0] / l, a[1] / l, a[2] / l];
}

export function vLerp(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

export function vClone(a) {
  return [a[0], a[1], a[2]];
}

/** Rodrigues' rotation formula around a unit axis (gimbal-lock free). */
export function rotateAxis(v, axis, angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const k = vNorm(axis);
  const kxv = vCross(k, v);
  const kdv = vDot(k, v);
  const t = kdv * (1.0 - c);
  return [
    v[0] * c + kxv[0] * s + k[0] * t,
    v[1] * c + kxv[1] * s + k[1] * t,
    v[2] * c + kxv[2] * s + k[2] * t,
  ];
}

export function distPointToSegment(pt, segA, segB) {
  const ab = vSub(segB, segA);
  const abLenSq = vDot(ab, ab);
  if (abLenSq < 1e-8) return vLen(vSub(pt, segA));
  let t = vDot(vSub(pt, segA), ab) / abLenSq;
  if (t < 0.0) t = 0.0;
  else if (t > 1.0) t = 1.0;
  return vLen(vSub(pt, vAdd(segA, vMul(ab, t))));
}

export function clamp(val, min, max) {
  return val < min ? min : val > max ? max : val;
}

/** Orthonormalize a {fwd, right, up} frame in place. */
export function orthonormalize(obj) {
  obj.fwd = vNorm(obj.fwd);
  obj.right = vNorm(vCross(obj.up, obj.fwd));
  obj.up = vCross(obj.fwd, obj.right);
}

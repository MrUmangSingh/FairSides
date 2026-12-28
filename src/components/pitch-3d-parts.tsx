"use client";

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

/** Camera placement: azimuth and polar angle in radians, zoom as a distance multiplier. */
export interface View {
  az: number;
  pol: number;
  zoom: number;
}
export type ViewInput = View | ((aspect: number) => View);

// One unit is ten metres: a full-size 105 x 68 m pitch.
export const L = 10.5;
export const W = 6.8;
const MARGIN = 0.45;
const SLAB = 0.85;
export const FOV = 30;

function speckle(g: CanvasRenderingContext2D, w: number, h: number, count: number, size: number) {
  for (let i = 0; i < count; i++) {
    g.fillStyle = Math.random() > 0.5 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.07)";
    g.fillRect(Math.random() * w, Math.random() * h, size, size * (1 + Math.random() * 2));
  }
}

function grassTexture() {
  const px = 190;
  const w = Math.round((L + MARGIN * 2) * px);
  const h = Math.round((W + MARGIN * 2) * px);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;

  const bands = 14;
  for (let i = 0; i < bands; i++) {
    g.fillStyle = i % 2 ? "#2a8f3f" : "#36a94c";
    g.fillRect((i * w) / bands, 0, w / bands + 1, h);
  }
  speckle(g, w, h, 26000, 2);

  const X = (u: number) => (u + L / 2 + MARGIN) * px;
  const Y = (v: number) => (v + W / 2 + MARGIN) * px;
  g.strokeStyle = "rgba(255,255,255,0.94)";
  g.fillStyle = "rgba(255,255,255,0.94)";
  g.lineWidth = 0.065 * px;

  g.strokeRect(X(-L / 2), Y(-W / 2), L * px, W * px);
  g.beginPath();
  g.moveTo(X(0), Y(-W / 2));
  g.lineTo(X(0), Y(W / 2));
  g.stroke();
  g.beginPath();
  g.arc(X(0), Y(0), 0.915 * px, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  g.arc(X(0), Y(0), 0.07 * px, 0, Math.PI * 2);
  g.fill();

  for (const s of [-1, 1]) {
    const line = (s * L) / 2;
    const box = (depth: number, width: number) => {
      const x0 = Math.min(line, line - s * depth);
      g.strokeRect(X(x0), Y(-width / 2), depth * px, width * px);
    };
    box(1.65, 4.03);
    box(0.55, 1.83);
    const spot = line - s * 1.1;
    g.beginPath();
    g.arc(X(spot), Y(0), 0.06 * px, 0, Math.PI * 2);
    g.fill();
    // The "D": the part of the penalty arc outside the box.
    const open = Math.acos(0.55 / 0.915);
    const mid = s === 1 ? Math.PI : 0;
    g.beginPath();
    g.arc(X(spot), Y(0), 0.915 * px, mid - open, mid + open);
    g.stroke();
    for (const t of [-1, 1]) {
      const start = Math.atan2(-t, -s);
      g.beginPath();
      g.arc(X(line), Y((t * W) / 2), 0.16 * px, start - Math.PI / 4, start + Math.PI / 4);
      g.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function soilTexture() {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 128;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, "#6b4426");
  grad.addColorStop(1, "#23140a");
  g.fillStyle = grad;
  g.fillRect(0, 0, 1024, 128);
  speckle(g, 1024, 128, 5000, 3);
  g.fillStyle = "#2a8f3f";
  g.fillRect(0, 0, 1024, 12);
  g.fillStyle = "#1f6f30";
  for (let x = 0; x < 1024; x += 5) g.fillRect(x, 10, 3, 3 + Math.random() * 7);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function netTexture(rx: number, ry: number) {
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 32;
  const g = c.getContext("2d")!;
  g.strokeStyle = "rgba(255,255,255,0.85)";
  g.lineWidth = 2.5;
  g.strokeRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function glowTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, "rgba(70,240,160,0.75)");
  grad.addColorStop(0.45, "rgba(40,170,150,0.22)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

export function Ground() {
  const grass = useMemo(() => grassTexture(), []);
  const soil = useMemo(() => soilTexture(), []);
  const glow = useMemo(() => glowTexture(), []);
  return (
    <group>
      <mesh position={[0, -SLAB / 2, 0]} receiveShadow>
        <boxGeometry args={[L + MARGIN * 2, SLAB, W + MARGIN * 2]} />
        <meshStandardMaterial attach="material-0" map={soil} roughness={1} />
        <meshStandardMaterial attach="material-1" map={soil} roughness={1} />
        <meshStandardMaterial attach="material-2" map={grass} roughness={0.92} />
        <meshStandardMaterial attach="material-3" color="#1a0f08" roughness={1} />
        <meshStandardMaterial attach="material-4" map={soil} roughness={1} />
        <meshStandardMaterial attach="material-5" map={soil} roughness={1} />
      </mesh>
      <mesh position={[0, -SLAB - 0.5, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[26, 19]} />
        <meshBasicMaterial
          map={glow}
          transparent
          opacity={0.6}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

const GOAL = { width: 1.05, height: 0.38, depth: 0.32, post: 0.024 };

export function Goal({ side }: { side: -1 | 1 }) {
  const back = useMemo(() => netTexture(14, 5), []);
  const top = useMemo(() => netTexture(14, 4), []);
  const flank = useMemo(() => netTexture(4, 5), []);
  const { width, height, depth, post } = GOAL;
  const net = { transparent: true, side: THREE.DoubleSide, depthWrite: false, opacity: 0.8 } as const;
  return (
    <group position={[(side * L) / 2, 0, 0]} scale={[side, 1, 1]}>
      {[-1, 1].map((z) => (
        <mesh key={z} position={[0, height / 2, (z * width) / 2]} castShadow>
          <cylinderGeometry args={[post, post, height, 12]} />
          <meshStandardMaterial color="#ffffff" roughness={0.3} />
        </mesh>
      ))}
      <mesh position={[0, height, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[post, post, width + post * 2, 12]} />
        <meshStandardMaterial color="#ffffff" roughness={0.3} />
      </mesh>
      <mesh position={[depth, height / 2, 0]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[width, height]} />
        <meshBasicMaterial map={back} {...net} />
      </mesh>
      <mesh position={[depth / 2, height, 0]} rotation={[Math.PI / 2, 0, Math.PI / 2]}>
        <planeGeometry args={[width, depth]} />
        <meshBasicMaterial map={top} {...net} />
      </mesh>
      {[-1, 1].map((z) => (
        <mesh key={z} position={[depth / 2, height / 2, (z * width) / 2]}>
          <planeGeometry args={[depth, height]} />
          <meshBasicMaterial map={flank} {...net} />
        </mesh>
      ))}
    </group>
  );
}

/** The camera. It frames the whole ground, or just the area around `focus`. */
export function Rig({
  view,
  parallax,
  shift,
  offset,
  still,
  focus,
}: {
  view: ViewInput;
  parallax: boolean;
  shift?: (aspect: number) => [number, number];
  offset: React.RefObject<{ az: number; pol: number }>;
  still: boolean;
  /** An area to frame instead of the whole ground: its middle and how wide it is. */
  focus?: { x: number; z: number; span: number };
}) {
  const cur = useRef<View | null>(null);
  const applied = useRef("");
  const at = useRef<{ x: number; z: number; span: number } | null>(null);

  useFrame((state, dt) => {
    const camera = state.camera as THREE.PerspectiveCamera;
    const { width, height } = state.size;
    const aspect = width / height;
    const v = typeof view === "function" ? view(aspect) : view;
    const az = v.az + offset.current.az + (parallax ? state.pointer.x * 0.14 : 0);
    const pol = THREE.MathUtils.clamp(
      v.pol + offset.current.pol - (parallax ? state.pointer.y * 0.05 : 0),
      0.12,
      1.44,
    );
    if (!cur.current) cur.current = { az, pol, zoom: v.zoom };
    const c = cur.current;
    const k = still ? 1 : 1 - Math.exp(-3.4 * dt);
    c.az += (az - c.az) * k;
    c.pol += (pol - c.pol) * k;
    c.zoom += (v.zoom - c.zoom) * k;

    // Glide to a new focus the same way.
    if (focus && !at.current) at.current = { ...focus };
    const f = focus ? at.current! : null;
    if (f && focus) {
      f.x += (focus.x - f.x) * k;
      f.z += (focus.z - f.z) * k;
      f.span += (focus.span - f.span) * k;
    }
    const cx = f?.x ?? 0;
    const cz = f?.z ?? 0;

    // Back off far enough for all of it to fit the frame at this angle.
    const hx = f ? f.span / 2 : L / 2 + 0.9;
    const hz = f ? f.span * 0.32 : W / 2 + 0.9;
    const headroom = f ? 0.45 : 1.3;
    const halfW = Math.abs(Math.cos(c.az)) * hx + Math.abs(Math.sin(c.az)) * hz;
    const halfD = Math.abs(Math.sin(c.az)) * hx + Math.abs(Math.cos(c.az)) * hz;
    const t = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const dH = halfW / (t * aspect) + halfD * Math.sin(c.pol) * 0.7;
    const dV = (halfD * Math.cos(c.pol) + headroom * Math.sin(c.pol) + (f ? 0.1 : 0.3)) / t + halfD * Math.sin(c.pol) * 0.5;
    const d = Math.max(dH, dV) * c.zoom;

    camera.position.set(
      cx + d * Math.sin(c.pol) * Math.sin(c.az),
      d * Math.cos(c.pol),
      cz + d * Math.sin(c.pol) * Math.cos(c.az),
    );
    camera.lookAt(cx, f ? 0.16 : 0.05, cz);

    const [sx, sy] = shift ? shift(aspect) : [0, 0];
    const key = `${width}|${height}|${sx}|${sy}`;
    if (key !== applied.current) {
      applied.current = key;
      if (sx === 0 && sy === 0) camera.clearViewOffset();
      else camera.setViewOffset(width, height, -sx * width, sy * height, width, height);
    }
  });
  return null;
}

"use client";

import { Sparkles } from "@react-three/drei";
import { Canvas, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { formation } from "@/lib/domain/formation";
import { ovr } from "@/lib/domain/ratings";
import type { Player } from "@/lib/domain/types";
import { hasWebGL } from "@/lib/webgl";
import { Pitch } from "./pitch";
import { FOV, Goal, Ground, L, Rig, W, type ViewInput } from "./pitch-3d-parts";

export type { View, ViewInput } from "./pitch-3d-parts";

export interface Pitch3DProps {
  a: Player[];
  b: Player[];
  /** Neutral player, shown on the centre spot. */
  joker?: Player | null;
  /** Subs wait along the near touchline. */
  subs?: Player[];
  label: string;
  view: ViewInput;
  /** Let the visitor drag to look around. */
  drag?: boolean;
  /** Lean the camera gently toward the pointer. */
  parallax?: boolean;
  /** Slide the picture inside the frame, as fractions of its width and height. */
  shift?: (aspect: number) => [number, number];
  className?: string;
}

const BIB = { a: "#f5d547", b: "#ff5c9a", joker: "#7fd8ff", sub: "#93a4a8" } as const;

interface Placed {
  player: Player;
  team: keyof typeof BIB;
  keeper: boolean;
  x: number;
  z: number;
}

/** A name tag drawn to a texture, so it lives in the scene and hides behind nearer players. */
function labelTexture(rating: number, name: string, color: string) {
  const family = getComputedStyle(document.body).fontFamily || "sans-serif";
  const c = document.createElement("canvas");
  const g = c.getContext("2d")!;
  const h = 64;
  const font = `600 30px ${family}`;
  g.font = font;
  const w = Math.ceil(8 + 58 + 12 + g.measureText(name).width + 24);
  c.width = w;
  c.height = h;
  g.fillStyle = "rgba(2,5,6,0.82)";
  g.beginPath();
  g.roundRect(1, 1, w - 2, h - 2, h / 2);
  g.fill();
  g.strokeStyle = "rgba(255,255,255,0.22)";
  g.lineWidth = 2;
  g.stroke();
  g.fillStyle = color;
  g.beginPath();
  g.roundRect(8, 9, 58, h - 18, (h - 18) / 2);
  g.fill();
  g.textBaseline = "middle";
  g.textAlign = "center";
  g.fillStyle = "#05090b";
  g.font = `800 30px ${family}`;
  g.fillText(String(rating), 37, h / 2 + 2);
  g.textAlign = "left";
  g.fillStyle = "#edf5f2";
  g.font = font;
  g.fillText(name, 78, h / 2 + 2);
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return { texture, ratio: w / h };
}

function Label({ rating, name, color, y, size }: { rating: number; name: string; color: string; y: number; size: number }) {
  const { texture, ratio } = useMemo(() => labelTexture(rating, name, color), [rating, name, color]);
  useEffect(() => () => texture.dispose(), [texture]);
  const height = 0.33 * size;
  return (
    <sprite position={[0, y, 0]} scale={[height * ratio, height, 1]} renderOrder={5}>
      <spriteMaterial map={texture} transparent depthWrite={false} toneMapped={false} />
    </sprite>
  );
}

function Figure({ spot, size, still }: { spot: Placed; size: number; still: boolean }) {
  const group = useRef<THREE.Group>(null);
  const body = useRef<THREE.MeshStandardMaterial>(null);
  const ring = useRef<THREE.MeshBasicMaterial>(null);
  const [start] = useState<[number, number, number]>(() => [spot.x, 0, spot.z]);
  const [startColor] = useState(() => BIB[spot.team]);
  const goal = useMemo(() => new THREE.Color(BIB[spot.team]), [spot.team]);

  useFrame((_, dt) => {
    const g = group.current;
    if (!g) return;
    const k = still ? 1 : 1 - Math.exp(-4.2 * dt);
    g.position.x += (spot.x - g.position.x) * k;
    g.position.z += (spot.z - g.position.z) * k;
    const left = Math.hypot(spot.x - g.position.x, spot.z - g.position.z);
    g.position.y = Math.min(0.55, left * 0.2);
    const ck = still ? 1 : 1 - Math.exp(-6 * dt);
    body.current?.color.lerp(goal, ck);
    body.current?.emissive.lerp(goal, ck);
    ring.current?.color.lerp(goal, ck);
  });

  return (
    <group ref={group} position={start}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
        <ringGeometry args={[0.2 * size, 0.26 * size, 40]} />
        <meshBasicMaterial ref={ring} color={startColor} toneMapped={false} transparent opacity={0.95} />
      </mesh>
      {spot.keeper ? (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
          <ringGeometry args={[0.31 * size, 0.335 * size, 40]} />
          <meshBasicMaterial color="#ffffff" toneMapped={false} transparent opacity={0.9} />
        </mesh>
      ) : null}
      <group scale={size}>
        <mesh position={[0, 0.11, 0]} castShadow>
          <cylinderGeometry args={[0.085, 0.07, 0.22, 16]} />
          <meshStandardMaterial color="#0d1418" roughness={0.6} />
        </mesh>
        <mesh position={[0, 0.39, 0]} castShadow>
          <capsuleGeometry args={[0.118, 0.2, 6, 18]} />
          <meshStandardMaterial
            ref={body}
            color={startColor}
            emissive={startColor}
            emissiveIntensity={0.5}
            roughness={0.42}
          />
        </mesh>
        <mesh position={[0, 0.69, 0]} castShadow>
          <sphereGeometry args={[0.088, 20, 20]} />
          <meshStandardMaterial color="#eef2f4" roughness={0.35} />
        </mesh>
      </group>
      <Label rating={Math.round(ovr(spot.player))} name={spot.player.name} color={BIB[spot.team]} y={1.0 * size} size={size} />
    </group>
  );
}

const NO_SUBS: Player[] = [];

export default function Pitch3DScene({ a, b, joker = null, subs = NO_SUBS, label, view, drag = false, parallax = false, shift, className }: Pitch3DProps) {
  const [supported] = useState(hasWebGL);
  const [still] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [visible, setVisible] = useState(true);
  const wrap = useRef<HTMLDivElement>(null);
  const offset = useRef({ az: 0, pol: 0 });
  const dragging = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // A new preset starts from its own angle, not from wherever the last drag ended.
  useEffect(() => {
    offset.current.az = 0;
    offset.current.pol = 0;
  }, [view]);

  const placed = useMemo<Placed[]>(() => {
    const depth = L / 2 - 0.8;
    const spread = W - 1.1;
    const side = (team: Player[], key: "a" | "b", s: -1 | 1) =>
      formation(team).map((spot) => ({
        player: spot.player,
        team: key,
        keeper: spot.keeper,
        x: s * (L / 2 - 0.38 - (spot.y / 100) * depth),
        z: -s * (spot.x / 100 - 0.5) * spread,
      }));
    const extras: Placed[] = subs.map((player, i) => ({
      player,
      team: "sub",
      keeper: false,
      x: (i - (subs.length - 1) / 2) * Math.min(1.1, (L - 2) / Math.max(1, subs.length)),
      z: W / 2 + 0.2,
    }));
    if (joker) extras.push({ player: joker, team: "joker", keeper: false, x: 0, z: 0 });
    return [...side(a, "a", -1), ...side(b, "b", 1), ...extras].sort((p, q) => (p.player.id < q.player.id ? -1 : 1));
  }, [a, b, joker, subs]);

  if (!supported) {
    return (
      <div className={`grid place-items-center p-4 ${className ?? ""}`}>
        <div className="h-full max-h-full" style={{ aspectRatio: "2 / 3" }}>
          <Pitch a={a} b={b} joker={joker} label={label} />
        </div>
      </div>
    );
  }

  const perSide = Math.max(a.length, b.length);
  const size = perSide <= 6 ? 1.2 : perSide <= 9 ? 1.02 : 0.88;

  return (
    <div
      ref={wrap}
      role="img"
      aria-label={label}
      className={className}
      style={drag ? { touchAction: "pan-y", cursor: "grab" } : undefined}
      onPointerDown={
        drag
          ? (e) => {
              dragging.current = { x: e.clientX, y: e.clientY };
            }
          : undefined
      }
      onPointerMove={
        drag
          ? (e) => {
              const from = dragging.current;
              if (!from) return;
              offset.current.az -= (e.clientX - from.x) * 0.006;
              if (e.pointerType === "mouse") offset.current.pol -= (e.clientY - from.y) * 0.004;
              dragging.current = { x: e.clientX, y: e.clientY };
            }
          : undefined
      }
      onPointerUp={() => (dragging.current = null)}
      onPointerLeave={() => (dragging.current = null)}
      onPointerCancel={() => (dragging.current = null)}
    >
      <Canvas
        shadows="percentage"
        dpr={[1, 2]}
        frameloop={visible ? "always" : "never"}
        camera={{ fov: FOV, near: 0.1, far: 120, position: [0, 9, 14] }}
        gl={{ antialias: true, alpha: true }}
      >
        <ambientLight intensity={1.1} />
        <directionalLight
          position={[3.5, 9, 4.5]}
          intensity={2.6}
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-bias={-0.0004}
          shadow-camera-left={-8}
          shadow-camera-right={8}
          shadow-camera-top={8}
          shadow-camera-bottom={-8}
          shadow-camera-near={0.5}
          shadow-camera-far={30}
        />
        <directionalLight position={[-6, 4, -5]} intensity={0.9} color="#8fd8ff" />
        <Ground />
        <Goal side={-1} />
        <Goal side={1} />
        {placed.map((spot) => (
          <Figure key={spot.player.id} spot={spot} size={spot.team === "sub" ? size * 0.82 : size} still={still} />
        ))}
        {still ? null : <Sparkles count={70} scale={[15, 4.5, 11]} position={[0, 2, 0]} size={2.2} speed={0.25} opacity={0.45} color="#bfffe2" />}
        <Rig view={view} parallax={parallax} shift={shift} offset={offset} still={still} />
      </Canvas>
    </div>
  );
}

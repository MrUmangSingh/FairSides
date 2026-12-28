"use client";

import { Line } from "@react-three/drei";
import { Canvas, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { poseAt, type Actor, type Key, type Scene } from "@/lib/domain/drill-scenes";
import { FOV, Goal, Ground, L, Rig, W } from "./pitch-3d-parts";

/** The two people in a demo. Not the bib colours: those always mean the teams. */
export const DEMO_COLORS = { you: "#edf5f2", mate: "#5cb4ff" } as const;
const GLOW = "#46f0a0";
const CONE = "#ff8a3d";
const SKIN = "#a87352";
const SHORTS = "#16242a";
const BALL = 0.042;

export interface DrillSceneProps {
  /** Changes when the drill does, so the new one starts from the beginning. */
  id: string;
  /** Null for exercises with no demo: the empty pitch under the lights. */
  scene: Scene | null;
  /** 1 is full speed, 0 is paused. */
  speed: number;
  label: string;
  className?: string;
}

const EMPTY: Pick<Scene, "focus" | "view"> = { focus: { x: 0, z: 0, span: 3.4 }, view: { az: 0.45, pol: 1.16 } };

/** Lifts the picture a little, clear of the name and buttons along the bottom. */
const CLEAR_OF_BAR = (): [number, number] => [0, 0.07];

/** The pitch texture is made to be seen whole, so close up it gets blades of its own. */
function bladesTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d")!;
  for (let i = 0; i < 16000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    g.strokeStyle = Math.random() > 0.55 ? `rgba(200,240,170,${Math.random() * 0.12})` : `rgba(0,22,8,${Math.random() * 0.24})`;
    g.lineWidth = 0.7 + Math.random() * 0.8;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (Math.random() - 0.5) * 5, y - 3 - Math.random() * 6);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(L / 0.8, W / 0.8);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function ballTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, 256, 128);
  g.fillStyle = "#10181c";
  for (const [y, n, shift] of [[22, 3, 0], [64, 5, 24], [106, 3, 40]]) {
    for (let i = 0; i < n; i++) {
      g.beginPath();
      g.ellipse(((i + 0.5) * 256) / n + shift, y, y === 64 ? 11 : 17, 11, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function Blades() {
  const map = useMemo(() => bladesTexture(), []);
  useEffect(() => () => map.dispose(), [map]);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]} receiveShadow>
      <planeGeometry args={[L + 0.9, W + 0.9]} />
      <meshStandardMaterial map={map} transparent depthWrite={false} roughness={1} />
    </mesh>
  );
}

/** One floodlight pooled on the drill, the rest of the ground falling away into the dark. */
function Pool({ focus, az, still }: { focus: Scene["focus"]; az: number; still: boolean }) {
  const light = useRef<THREE.SpotLight>(null);
  const [target] = useState(() => new THREE.Object3D());
  const at = useRef({ ...focus, az });
  useFrame((_, dt) => {
    const l = light.current;
    if (!l) return;
    const k = still ? 1 : 1 - Math.exp(-3.4 * dt);
    const f = at.current;
    f.x += (focus.x - f.x) * k;
    f.z += (focus.z - f.z) * k;
    f.span += (focus.span - f.span) * k;
    f.az += (az - f.az) * k;
    target.position.set(f.x, 0, f.z);
    // Over the viewer's shoulder, so what faces them is lit and shadows fall to the side.
    l.position.set(f.x + Math.sin(f.az - 0.5) * 3.9, 5.2, f.z + Math.cos(f.az - 0.5) * 3.9);
    l.angle = Math.atan((f.span * 0.75 + 0.7) / 6.5);
  });
  return (
    <>
      <ambientLight intensity={0.42} color="#cfe9ff" />
      <directionalLight position={[-6, 4, -5]} intensity={0.55} color="#8fd8ff" />
      <spotLight
        ref={light}
        target={target}
        color="#fff6e6"
        intensity={2.5}
        decay={0}
        penumbra={1}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-camera-near={2}
        shadow-camera-far={12}
      />
      <primitive object={target} />
    </>
  );
}

function Cone({ at: [x, z] }: { at: [number, number] }) {
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 0.043, 0]} castShadow>
        <coneGeometry args={[0.034, 0.086, 24]} />
        <meshStandardMaterial color={CONE} emissive={CONE} emissiveIntensity={0.35} roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.004, 0]} receiveShadow>
        <cylinderGeometry args={[0.05, 0.052, 0.008, 24]} />
        <meshStandardMaterial color="#c25a1c" roughness={0.7} />
      </mesh>
    </group>
  );
}

function Wall({ wall }: { wall: NonNullable<Scene["wall"]> }) {
  const thick = 0.07;
  return (
    <group position={[wall.x + thick / 2, 0, wall.z]}>
      <mesh position={[0, 0.17, 0]} castShadow receiveShadow>
        <boxGeometry args={[thick, 0.34, wall.length]} />
        <meshStandardMaterial color="#8a979b" roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.345, 0]}>
        <boxGeometry args={[thick + 0.012, 0.012, wall.length + 0.012]} />
        <meshStandardMaterial color="#dfe9ea" roughness={0.6} />
      </mesh>
    </group>
  );
}

type Point = [x: number, y: number, z: number];
const apart = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * Runs and passes as lines along the grass and through the air, the way a coach would draw
 * them. Broken where someone only walks back, and where the ball is put down somewhere new.
 */
function trails(keys: Key[], resets: [number, number][] = []): Point[][] {
  const lines: Point[][] = [[]];
  keys.forEach(([t, x, z, arc = 0], i) => {
    const line = lines[lines.length - 1];
    const here: Point = [x, 0.012, z];
    if (i === 0) return void line.push(here);
    const [t0, x0, z0] = keys[i - 1];
    if (t - t0 < 0.02 || resets.some(([from, to]) => t0 >= from - 0.01 && t <= to + 0.01)) return void lines.push([here]);
    for (let s = 1; arc > 0 && s < 14; s++) {
      const u = s / 14;
      line.push([x0 + (x - x0) * u, 0.012 + arc * 4 * u * (1 - u), z0 + (z - z0) * u]);
    }
    // Standing still adds nothing to the line.
    if (apart(here, line[line.length - 1]) > 0.004) line.push(here);
  });
  return lines.filter((l) => l.reduce((sum, p, i) => (i ? sum + apart(p, l[i - 1]) : 0), 0) > 0.3);
}

/** True when somebody always has the ball at their feet: their own line already shows it. */
function carried(ball: Actor, people: Actor[], loop: number) {
  for (let t = 0; t <= loop; t += loop / 40) {
    const b = poseAt(ball.keys, t);
    if (!people.some((p) => { const a = poseAt(p.keys, t); return Math.hypot(a.x - b.x, a.z - b.z) < 0.24; })) return false;
  }
  return true;
}

type Time = React.RefObject<{ t: number; dt: number }>;

const shortestTurn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

function Person({ actor, ball, time, still }: { actor: Actor; ball?: Actor; time: Time; still: boolean }) {
  const place = useRef<THREE.Group>(null);
  const tilt = useRef<THREE.Group>(null);
  const turn = useRef<THREE.Group>(null);
  const lean = useRef<THREE.Group>(null);
  const limbs = useRef<(THREE.Group | null)[]>([]);
  const stride = useRef(0);
  const facing = useRef<number | null>(null);
  const color = actor.kind === "mate" ? DEMO_COLORS.mate : DEMO_COLORS.you;

  useFrame((_, frame) => {
    const g = place.current;
    if (!g || !tilt.current || !turn.current || !lean.current) return;
    const { t, dt } = time.current;
    const me = poseAt(actor.keys, t);
    const speed = Math.hypot(me.vx, me.vz);
    g.position.set(me.x, me.y, me.z);

    // Look where you're going, or at the ball when it's away from you and you aren't sprinting.
    let look: number | null = speed > 0.04 ? Math.atan2(-me.vz, me.vx) : null;
    if (ball) {
      const b = poseAt(ball.keys, t);
      const away = Math.hypot(b.x - me.x, b.z - me.z);
      if (away > 0.13 && (speed < 0.62 || actor.dives)) look = Math.atan2(-(b.z - me.z), b.x - me.x);
    } else if (actor.dives) look = Math.PI;
    const ease = still ? 1 : 1 - Math.exp(-11 * frame);
    if (look !== null) facing.current = facing.current === null ? look : facing.current + shortestTurn(facing.current, look) * ease;
    turn.current.rotation.y = facing.current ?? 0;

    // A keeper goes over sideways in the air and stays down until they move again.
    if (actor.dives) {
      const goal = me.y > 0.02 ? Math.sign(me.vz) * Math.min(1.25, me.y * 14) : null;
      const now = tilt.current.rotation.x;
      if (goal !== null && Math.abs(goal) > Math.abs(now)) tilt.current.rotation.x += (goal - now) * ease;
      else if (goal === null && speed > 0.05) tilt.current.rotation.x -= now * (1 - Math.exp(-6 * dt));
    }

    const air = me.y > 0.02;
    stride.current += Math.min(19, speed * 24) * dt;
    const swing = air ? 0.55 : Math.min(0.85, speed * 1.1) * Math.sin(stride.current);
    lean.current.rotation.z = -Math.min(0.2, speed * 0.17);
    lean.current.position.y = air ? 0 : Math.abs(Math.cos(stride.current)) * Math.min(0.012, speed * 0.012);
    [swing, -swing, -swing * 0.8, swing * 0.8].forEach((angle, i) => {
      const limb = limbs.current[i];
      if (limb) limb.rotation.z = angle;
    });
  });

  const leg = (i: number, z: number) => (
    <group ref={(el) => void (limbs.current[i] = el)} position={[0, 0.17, z]}>
      <mesh position={[0, -0.036, 0]} castShadow>
        <cylinderGeometry args={[0.025, 0.029, 0.075, 14]} />
        <meshStandardMaterial color={SHORTS} roughness={0.7} />
      </mesh>
      <mesh position={[0, -0.1, 0]} castShadow>
        <capsuleGeometry args={[0.0145, 0.09, 4, 10]} />
        <meshStandardMaterial color={SKIN} roughness={0.6} />
      </mesh>
      <mesh position={[0, -0.122, 0]} castShadow>
        <capsuleGeometry args={[0.0172, 0.036, 4, 10]} />
        <meshStandardMaterial color={color} roughness={0.6} />
      </mesh>
      <mesh position={[0.012, -0.158, 0]} scale={[1.75, 0.72, 1]} castShadow>
        <sphereGeometry args={[0.018, 14, 10]} />
        <meshStandardMaterial color="#0a1013" roughness={0.4} />
      </mesh>
    </group>
  );
  const arm = (i: number, z: number) => (
    <group ref={(el) => void (limbs.current[i] = el)} position={[0, 0.272, z]} rotation={[z > 0 ? -0.16 : 0.16, 0, 0]}>
      <mesh position={[0, -0.022, 0]} castShadow>
        <capsuleGeometry args={[0.0165, 0.028, 4, 10]} />
        <meshStandardMaterial color={color} roughness={0.5} />
      </mesh>
      <mesh position={[0, -0.064, 0]} castShadow>
        <capsuleGeometry args={[0.0115, 0.055, 4, 10]} />
        <meshStandardMaterial color={SKIN} roughness={0.6} />
      </mesh>
    </group>
  );

  return (
    <group ref={place}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.008, 0]}>
        <ringGeometry args={[0.078, 0.094, 40]} />
        <meshBasicMaterial color={actor.kind === "mate" ? DEMO_COLORS.mate : GLOW} transparent opacity={0.9} depthWrite={false} toneMapped={false} />
      </mesh>
      <group ref={tilt}>
        <group ref={turn}>
          <group ref={lean}>
            {leg(0, 0.024)}
            {leg(1, -0.024)}
            {arm(2, 0.05)}
            {arm(3, -0.05)}
            <mesh position={[0, 0.225, 0]} scale={[0.72, 1, 1]} castShadow>
              <capsuleGeometry args={[0.047, 0.062, 8, 20]} />
              <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.16} roughness={0.5} />
            </mesh>
            <mesh position={[0, 0.342, 0]} castShadow>
              <sphereGeometry args={[0.032, 20, 20]} />
              <meshStandardMaterial color={SKIN} roughness={0.55} />
            </mesh>
            <mesh position={[-0.006, 0.35, 0]} scale={[1, 0.86, 1]} castShadow>
              <sphereGeometry args={[0.0325, 20, 20]} />
              <meshStandardMaterial color="#191311" roughness={0.8} />
            </mesh>
          </group>
        </group>
      </group>
    </group>
  );
}

const AXIS = new THREE.Vector3();
const TURN = new THREE.Quaternion();

function Ball({ actor, time }: { actor: Actor; time: Time }) {
  const mesh = useRef<THREE.Mesh>(null);
  const map = useMemo(() => ballTexture(), []);
  useEffect(() => () => map.dispose(), [map]);
  useFrame(() => {
    const m = mesh.current;
    if (!m) return;
    const { t, dt } = time.current;
    const p = poseAt(actor.keys, t);
    m.position.set(p.x, p.y + BALL, p.z);
    const speed = Math.hypot(p.vx, p.vz);
    if (speed > 0.01) m.quaternion.premultiply(TURN.setFromAxisAngle(AXIS.set(p.vz / speed, 0, -p.vx / speed), (speed * dt) / BALL));
  });
  return (
    <mesh ref={mesh} castShadow>
      <sphereGeometry args={[BALL, 28, 28]} />
      <meshStandardMaterial map={map} emissive="#ffffff" emissiveIntensity={0.12} roughness={0.35} />
    </mesh>
  );
}

/** Everyone and everything in one drill, going round on its own clock. */
function Play({ scene, speed, still }: { scene: Scene; speed: number; still: boolean }) {
  // Opens partway in, so a paused demo already shows what the drill is.
  const time = useRef({ t: still ? scene.loop * 0.3 : 0, dt: 0 });
  useFrame((_, frame) => {
    // A tab that was in the background shouldn't jump ahead by minutes.
    const dt = Math.min(frame, 0.1) * speed;
    time.current.dt = dt;
    time.current.t = (time.current.t + dt) % scene.loop;
  });
  const people = scene.actors.filter((a) => a.kind !== "ball");
  const ball = scene.actors.find((a) => a.kind === "ball");
  const lines = useMemo(() => {
    const folk = scene.actors.filter((a) => a.kind !== "ball");
    return scene.actors
      .filter((a) => a.kind !== "ball" || !carried(a, folk, scene.loop))
      .flatMap((a) => trails(a.keys, scene.resets).map((points) => ({ kind: a.kind, points })));
  }, [scene]);

  return (
    <>
      {lines.map((l, i) => (
        <Line
          key={i}
          points={l.points}
          color={l.kind === "ball" ? "#ffffff" : l.kind === "mate" ? DEMO_COLORS.mate : GLOW}
          lineWidth={l.kind === "ball" ? 1.6 : 2.4}
          dashed={l.kind !== "ball"}
          dashSize={0.05}
          gapSize={0.035}
          transparent
          opacity={l.kind === "ball" ? 0.42 : 0.6}
          depthWrite={false}
        />
      ))}
      {scene.cones.map(([x, z], i) => (
        <Cone key={i} at={[x, z]} />
      ))}
      {scene.wall ? <Wall wall={scene.wall} /> : null}
      {people.map((a, i) => (
        <Person key={i} actor={a} ball={ball} time={time} still={still} />
      ))}
      {ball ? <Ball actor={ball} time={time} /> : null}
    </>
  );
}

export default function DrillScene({ id, scene, speed, label, className }: DrillSceneProps) {
  const [still] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [visible, setVisible] = useState(true);
  const wrap = useRef<HTMLDivElement>(null);
  const offset = useRef({ az: 0, pol: 0 });
  const dragging = useRef<{ x: number; y: number } | null>(null);
  const shown = scene ?? EMPTY;
  const view = useMemo(() => ({ ...shown.view, zoom: 0.84 }), [shown.view]);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Each drill starts from its own angle, not from wherever the last drag ended.
  useEffect(() => {
    offset.current.az = 0;
    offset.current.pol = 0;
  }, [id]);

  const drop = () => (dragging.current = null);

  return (
    <div
      ref={wrap}
      role="img"
      aria-label={label}
      className={className}
      style={{ touchAction: "pan-y", cursor: "grab" }}
      onPointerDown={(e) => {
        dragging.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerMove={(e) => {
        const from = dragging.current;
        if (!from) return;
        offset.current.az -= (e.clientX - from.x) * 0.006;
        if (e.pointerType === "mouse") offset.current.pol -= (e.clientY - from.y) * 0.004;
        dragging.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={drop}
      onPointerLeave={drop}
      onPointerCancel={drop}
    >
      <Canvas shadows="percentage" dpr={[1, 2]} frameloop={visible ? "always" : "never"} camera={{ fov: FOV, near: 0.05, far: 60, position: [0, 3, 5] }} gl={{ antialias: true, alpha: true }}>
        <Pool focus={shown.focus} az={shown.view.az} still={still} />
        <Ground />
        <Blades />
        <Goal side={-1} />
        <Goal side={1} />
        {scene ? <Play key={id} scene={scene} speed={speed} still={still} /> : null}
        <Rig view={view} parallax={false} shift={CLEAR_OF_BAR} offset={offset} still={still} focus={shown.focus} />
      </Canvas>
    </div>
  );
}

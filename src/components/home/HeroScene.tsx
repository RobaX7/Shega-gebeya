import { useEffect, useRef, type MutableRefObject } from 'react';
import type * as ThreeT from 'three';

type Props = {
  /** 0 → 1 scroll progress through the hero, written by GSAP ScrollTrigger. */
  progressRef: MutableRefObject<number>;
};

/**
 * Ambient 3D scene for the landing hero: a faceted emerald crystal inside gold
 * orbit rings, with drifting dust. three.js is imported lazily so the initial
 * bundle stays small, and the whole scene is disposed on unmount.
 */
export default function HeroScene({ progressRef }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let disposed = false;
    let teardown: (() => void) | null = null;

    (async () => {
      let THREE: typeof import('three');
      try {
        THREE = await import('three');
      } catch {
        return;
      }
      if (disposed || !hostRef.current) return;
      const stage = hostRef.current;

      const renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance'
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.15;

      const canvas = renderer.domElement;
      canvas.style.display = 'block';
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      stage.appendChild(canvas);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 60);
      camera.position.set(0, 0, 7.4);

      const world = new THREE.Group();
      world.scale.setScalar(0.86);
      scene.add(world);

      // ---- halo behind the crystal -------------------------------------------
      const haloCanvas = document.createElement('canvas');
      haloCanvas.width = haloCanvas.height = 256;
      const halo2d = haloCanvas.getContext('2d');
      if (halo2d) {
        const grad = halo2d.createRadialGradient(128, 128, 0, 128, 128, 128);
        grad.addColorStop(0, 'rgba(127,208,161,0.42)');
        grad.addColorStop(0.45, 'rgba(31,157,85,0.16)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        halo2d.fillStyle = grad;
        halo2d.fillRect(0, 0, 256, 256);
      }
      const haloTex = new THREE.CanvasTexture(haloCanvas);
      haloTex.colorSpace = THREE.SRGBColorSpace;
      const halo = new THREE.Mesh(
        new THREE.PlaneGeometry(7.6, 7.6),
        new THREE.MeshBasicMaterial({
          map: haloTex,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending
        })
      );
      halo.position.z = -1.6;
      world.add(halo);

      // ---- crystal -----------------------------------------------------------
      const crystalGeo = new THREE.IcosahedronGeometry(1.72, 1);
      const crystal = new THREE.Mesh(
        crystalGeo,
        new THREE.MeshStandardMaterial({
          color: 0x14603c,
          emissive: 0x0a3523,
          emissiveIntensity: 0.55,
          metalness: 0.72,
          roughness: 0.28,
          flatShading: true
        })
      );
      world.add(crystal);

      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(crystalGeo),
        new THREE.LineBasicMaterial({ color: 0x9be8bd, transparent: true, opacity: 0.55 })
      );
      crystal.add(edges);

      const inner = new THREE.Mesh(
        new THREE.IcosahedronGeometry(1.02, 1),
        new THREE.MeshBasicMaterial({
          color: 0x47b57a,
          transparent: true,
          opacity: 0.18,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        })
      );
      crystal.add(inner);

      // ---- orbit rings -------------------------------------------------------
      const rings: ThreeT.Group[] = [];
      const ringSpecs = [
        { r: 2.42, color: 0xf5b400, opacity: 0.62, tilt: [1.15, 0.18, 0.1] as const, spin: 0.36, gem: 0.085 },
        { r: 3.02, color: 0x47b57a, opacity: 0.4, tilt: [0.52, 0.92, 0.32] as const, spin: -0.24, gem: 0.07 },
        { r: 3.62, color: 0xffffff, opacity: 0.14, tilt: [1.48, 0.32, 0.62] as const, spin: 0.15, gem: 0.05 }
      ];
      for (const spec of ringSpecs) {
        const group = new THREE.Group();
        group.rotation.set(spec.tilt[0], spec.tilt[1], spec.tilt[2]);
        group.add(
          new THREE.Mesh(
            new THREE.TorusGeometry(spec.r, 0.0075, 8, 200),
            new THREE.MeshBasicMaterial({
              color: spec.color,
              transparent: true,
              opacity: spec.opacity
            })
          )
        );
        const gem = new THREE.Mesh(
          new THREE.SphereGeometry(spec.gem, 20, 20),
          new THREE.MeshBasicMaterial({ color: spec.color })
        );
        gem.position.x = spec.r;
        group.add(gem);
        group.userData.spin = spec.spin;
        world.add(group);
        rings.push(group);
      }

      // ---- dust --------------------------------------------------------------
      const DUST = 460;
      const positions = new Float32Array(DUST * 3);
      for (let i = 0; i < DUST; i += 1) {
        const radius = 2.1 + Math.random() * 3.6;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
        positions[i * 3 + 1] = radius * Math.cos(phi) * 0.7;
        positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
      }
      const dustGeo = new THREE.BufferGeometry();
      dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const dust = new THREE.Points(
        dustGeo,
        new THREE.PointsMaterial({
          color: 0xb3e5c6,
          size: 0.032,
          transparent: true,
          opacity: 0.75,
          depthWrite: false,
          blending: THREE.AdditiveBlending
        })
      );
      scene.add(dust);

      // ---- lights ------------------------------------------------------------
      scene.add(new THREE.AmbientLight(0x9fe0bb, 0.85));
      const key = new THREE.DirectionalLight(0xffffff, 2.4);
      key.position.set(4, 6, 5);
      scene.add(key);
      const gold = new THREE.PointLight(0xf5b400, 70, 18, 2);
      gold.position.set(3.6, 1.8, 2.4);
      scene.add(gold);
      const green = new THREE.PointLight(0x1f9d55, 80, 20, 2);
      green.position.set(-3.8, -2.2, 2.2);
      scene.add(green);

      // ---- sizing ------------------------------------------------------------
      const resize = () => {
        const w = stage.clientWidth || 1;
        const h = stage.clientHeight || 1;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.position.z = w / h < 1.1 ? 9.6 : 7.4;
        world.position.x = w / h < 1.25 ? 0 : 0.8;
        camera.updateProjectionMatrix();
      };
      const resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(stage);
      resize();

      // ---- pointer parallax ---------------------------------------------------
      let pointerX = 0;
      let pointerY = 0;
      let targetX = 0;
      let targetY = 0;
      const onPointer = (event: PointerEvent) => {
        const rect = stage.getBoundingClientRect();
        targetX = (event.clientX - rect.left) / Math.max(rect.width, 1) - 0.5;
        targetY = (event.clientY - rect.top) / Math.max(rect.height, 1) - 0.5;
      };
      window.addEventListener('pointermove', onPointer, { passive: true });

      let visible = true;
      const visibility = new IntersectionObserver(
        (entries) => {
          visible = entries[0]?.isIntersecting ?? true;
        },
        { threshold: 0 }
      );
      visibility.observe(stage);

      // ---- render loop --------------------------------------------------------
      const clock = new THREE.Clock();
      let elapsed = 0;
      let frame = 0;

      const render = () => {
        frame = requestAnimationFrame(render);
        const delta = Math.min(clock.getDelta(), 0.05);
        if (!visible || document.hidden) return;
        elapsed += delta;

        pointerX += (targetX - pointerX) * 0.045;
        pointerY += (targetY - pointerY) * 0.045;
        const scroll = progressRef.current || 0;

        world.rotation.y = elapsed * 0.18 + pointerX * 0.55 + scroll * 0.95;
        world.rotation.x = Math.sin(elapsed * 0.25) * 0.07 + pointerY * 0.3 + scroll * 0.22;
        world.position.y = Math.sin(elapsed * 0.6) * 0.08 - scroll * 1.15;

        crystal.rotation.y = -elapsed * 0.3;
        crystal.rotation.x = elapsed * 0.12;

        for (const ring of rings) {
          ring.rotation.z += (ring.userData.spin as number) * delta;
        }

        dust.rotation.y = -elapsed * 0.035;
        dust.rotation.x = Math.sin(elapsed * 0.1) * 0.1;

        camera.position.x = pointerX * 0.45;
        camera.position.y = -pointerY * 0.32;
        camera.lookAt(0, 0, 0);

        renderer.render(scene, camera);
      };
      render();

      teardown = () => {
        cancelAnimationFrame(frame);
        visibility.disconnect();
        resizeObserver.disconnect();
        window.removeEventListener('pointermove', onPointer);
        scene.traverse((object) => {
          const mesh = object as ThreeT.Mesh;
          if (mesh.geometry) mesh.geometry.dispose();
          const material = mesh.material as ThreeT.Material | ThreeT.Material[] | undefined;
          if (Array.isArray(material)) material.forEach((m) => m.dispose());
          else material?.dispose();
        });
        haloTex.dispose();
        renderer.dispose();
        canvas.remove();
      };
    })();

    return () => {
      disposed = true;
      teardown?.();
      teardown = null;
    };
  }, [progressRef]);

  return <div ref={hostRef} aria-hidden className="h-full w-full" />;
}

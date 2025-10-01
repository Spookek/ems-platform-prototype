"use client";

import React, { useEffect, useRef } from "react";
import * as THREE from "three";

// Adjustable camera angles
// - `INITIAL_AZIMUTH_DEG`: starting yaw around the circle (0 = looking from +Z)
// - `FOLLOW_AZIMUTH_OFFSET_DEG`: extra yaw offset applied when following main camera
const INITIAL_AZIMUTH_DEG = 0;
const FOLLOW_AZIMUTH_OFFSET_DEG = 40;

export default function FixedTopPlane(): React.ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = container.clientWidth || 320;
    const height = container.clientHeight || 180;

    const scene = new THREE.Scene();
    // Transparent renderer so underlying UI shows through
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const camera = new THREE.PerspectiveCamera(35, width / height, 0.01, 100);
    // Default distance from plane center; will be updated via events
    const viewDistance = 2.2;
    const cameraLowering = 0.3; // lower the camera height a bit
    // Initial azimuth placement around the circle
    const initAz = THREE.MathUtils.degToRad(INITIAL_AZIMUTH_DEG);
    camera.position.set(Math.sin(initAz) * viewDistance, 0.3, Math.cos(initAz) * viewDistance);

    // Lighting for gentle shading
    const hemi = new THREE.HemisphereLight(0xffffff, 0x222233, 0.8);
    scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xffffff, 0.8);
    dir.position.set(1, 2, 2);
    scene.add(dir);

    // Plane geometry, flat circular floor (XZ plane)
    const radius = 0.6;
    const planeGeo = new THREE.CircleGeometry(radius, 64);
    const planeMat = new THREE.MeshStandardMaterial({
      color: 0x99c2ff,
      metalness: 0.05,
      roughness: 0.85,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.4, // 40% opacity
    });
    const plane = new THREE.Mesh(planeGeo, planeMat);
    plane.rotation.x = -Math.PI / 2; // flat floor
    plane.castShadow = false;
    plane.receiveShadow = false;
    scene.add(plane);

    // Create simple canvas-text sprites for N/E/S/W
    const disposers: Array<() => void> = [];
    const makeTextSprite = (text: string, color = "#ffffff") => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = 128;
      const canvas = document.createElement("canvas");
      canvas.width = size * dpr;
      canvas.height = size * dpr;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, size, size);
      ctx.font = "bold 96px Inter, Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      // outline for readability
      ctx.lineWidth = 8;
      ctx.strokeStyle = "rgba(0,0,0,0.6)";
      ctx.strokeText(text, size / 2, size / 2);
      ctx.fillStyle = color;
      ctx.fillText(text, size / 2, size / 2);
      const tex = new THREE.CanvasTexture(canvas);
      // @ts-ignore ensure correct color space
      tex.colorSpace = (THREE as any).SRGBColorSpace ?? tex.colorSpace;
      tex.needsUpdate = true;
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true });
      const sprite = new THREE.Sprite(mat);
      // scale sprite in world units
      const spriteSize = radius * 0.7;
      sprite.scale.set(spriteSize, spriteSize, 1);
      disposers.push(() => {
        mat.dispose();
        tex.dispose();
      });
      return sprite;
    };

    const margin = 0.08;

    const north = makeTextSprite("N");
    if (north) {
      north.position.set(0, 0.02, radius + margin);
      scene.add(north);
    }
    const south = makeTextSprite("S");
    if (south) {
      south.position.set(0, 0.02, -radius - margin);
      scene.add(south);
    }
    const east = makeTextSprite("E");
    if (east) {
      east.position.set(radius + margin, 0.02, 0);
      scene.add(east);
    }
    const west = makeTextSprite("W");
    if (west) {
      west.position.set(-radius - margin, 0.02, 0);
      scene.add(west);
    }

    // Render helper
    const render = () => {
      renderer.render(scene, camera);
    };

    const onResize = () => {
      const w = container.clientWidth || width;
      const h = container.clientHeight || height;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      render();
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    // Follow main scene camera orientation via custom event
    const onCameraOrient = (e: Event) => {
      const detail = (e as CustomEvent).detail as
        | { position: [number, number, number]; target: [number, number, number]; fov?: number }
        | undefined;
      if (!detail) return;
      const pos = new THREE.Vector3().fromArray(detail.position);
      const target = new THREE.Vector3().fromArray(detail.target);
      let dir = pos.clone().sub(target).normalize();
      const yawOffset = THREE.MathUtils.degToRad(FOLLOW_AZIMUTH_OFFSET_DEG);
      if (yawOffset !== 0) {
        dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), yawOffset);
      }
      // Position our camera at a fixed distance along the same viewing direction
      camera.position.copy(dir.multiplyScalar(viewDistance));
      // Lower the camera
      camera.position.y -= cameraLowering;
      camera.up.set(0, 1, 0);
      camera.lookAt(0, 0, 0);
      if (typeof detail.fov === 'number') {
        camera.fov = detail.fov;
      }
      camera.updateProjectionMatrix();
      render();
    };
    window.addEventListener('ems-camera-orient', onCameraOrient as EventListener);

    // Initial render
    render();

    return () => {
      ro.disconnect();
      window.removeEventListener('ems-camera-orient', onCameraOrient as EventListener);
      renderer.dispose();
      planeGeo.dispose();
      planeMat.dispose();
      disposers.forEach((d) => d());
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      style={{
        position: "fixed",
        top: 12,
        left: "50%",
        transform: "translateX(-50%)",
        width: 360,
        height: 200,
        zIndex: 1000,
        pointerEvents: "none",
      }}
    />
  );
}

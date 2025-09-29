"use client";

import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls";

export default function ThreeScene(): JSX.Element {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;

    const container = containerRef.current;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf3f4f6);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    container.appendChild(renderer.domElement);

    const camera = new THREE.PerspectiveCamera(
      45,
      container.clientWidth / container.clientHeight,
      0.1,
      1000
    );
    camera.position.set(10, 8, 12);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 3;
    controls.maxDistance = 80;

    // Lights
    const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 0.8);
    hemi.position.set(0, 50, 0);
    scene.add(hemi);

    const dir = new THREE.DirectionalLight(0xffffff, 0.8);
    dir.position.set(10, 20, 10);
    dir.castShadow = true;
    dir.shadow.camera.left = -20;
    dir.shadow.camera.right = 20;
    dir.shadow.camera.top = 20;
    dir.shadow.camera.bottom = -20;
    dir.shadow.mapSize.set(2048, 2048);
    scene.add(dir);

    // Ground
    const groundMat = new THREE.MeshStandardMaterial({ color: 0xe6e7ea });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

  // Building - simple blocky shape with windows
    const buildingGroup = new THREE.Group();
    const bMat = new THREE.MeshStandardMaterial({ color: 0xb0c4de, metalness: 0.2, roughness: 0.6 });
    const base = new THREE.BoxGeometry(6, 6, 6);
    const building = new THREE.Mesh(base, bMat);
    building.castShadow = true;
    building.position.y = 3;
    buildingGroup.add(building);

    // Add a rooftop box for HVAC
    const rooftopMat = new THREE.MeshStandardMaterial({ color: 0x6b7280 });
    const rooftop = new THREE.Mesh(new THREE.BoxGeometry(4, 0.6, 3), rooftopMat);
    rooftop.position.set(0, 6.3, 1);
    rooftop.castShadow = true;
    buildingGroup.add(rooftop);

    // Pipes and HVAC: simple cylinders and boxes
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0xd9730d });
    const pipeGeo = new THREE.CylinderGeometry(0.12, 0.12, 6, 12);
    const pipe1 = new THREE.Mesh(pipeGeo, pipeMat);
    pipe1.rotation.z = Math.PI / 2;
    pipe1.position.set(-3, 3.2, -2.8);
    pipe1.castShadow = true;
    buildingGroup.add(pipe1);

    const pipe2 = pipe1.clone();
    pipe2.position.set(3, 3.2, -2.8);
    buildingGroup.add(pipe2);

    // Vertical riser
    const riserGeo = new THREE.CylinderGeometry(0.12, 0.12, 3.6, 12);
    const riser = new THREE.Mesh(riserGeo, pipeMat);
    riser.position.set(-3, 1.8, -2.8);
    riser.castShadow = true;
    buildingGroup.add(riser);

    const riser2 = riser.clone();
    riser2.position.set(3, 1.8, -2.8);
    buildingGroup.add(riser2);

    // HVAC units on rooftop
  const hvacMat1 = new THREE.MeshStandardMaterial({ color: 0x374151, emissive: 0x000000, emissiveIntensity: 0 });
  const hvacMat2 = new THREE.MeshStandardMaterial({ color: 0x374151, emissive: 0x000000, emissiveIntensity: 0 });
  const hvac1 = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.6, 0.8), hvacMat1);
    hvac1.position.set(-1, 6.6, 1.2);
    hvac1.castShadow = true;
    buildingGroup.add(hvac1);

  const hvac2 = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.6, 0.8), hvacMat2);
  hvac2.position.set(1.5, 6.6, 1.2);
  hvac2.castShadow = true;
  buildingGroup.add(hvac2);

    scene.add(buildingGroup);

  // Keep references for UI toggles
  const pipesGroup = new THREE.Group();
  pipesGroup.add(pipe1, pipe2, riser, riser2);
  // remove pipes from buildingGroup (they were already added); instead add the grouped ones
  buildingGroup.remove(pipe1, pipe2, riser, riser2);
  buildingGroup.add(pipesGroup);

  const hvacGroup = new THREE.Group();
  hvacGroup.add(hvac1, hvac2, rooftop);
  // remove rooftop and hvac1/hvac2 from buildingGroup earlier and add grouped
  buildingGroup.remove(rooftop, hvac1, hvac2);
  buildingGroup.add(hvacGroup);

    // Simple grid helper
    const grid = new THREE.GridHelper(40, 40, 0x9ca3af, 0xe5e7eb);
    scene.add(grid);

    // Resize handling
    function resize() {
      const w = container.clientWidth;
      const h = container.clientHeight;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    // Animate
    const clock = new THREE.Clock();

    // UI-driven state
    let hvacSpeed = 1;
    const alertStates: Record<string, { active: boolean; since?: number }> = {};

    function onAlert(e: Event) {
      const d = (e as CustomEvent).detail as { id: string; active: boolean; message?: string } | undefined;
      if (!d) return;
      const id = d.id;
      if (d.active) {
        alertStates[id] = { active: true, since: performance.now() };
      } else {
        delete alertStates[id];
      }
    }

    window.addEventListener("ems-alert", onAlert as EventListener);

    const animate = () => {
      controls.update();
      // subtle rooftop animation for life
      const t = clock.getElapsedTime();
      hvac1.rotation.y = Math.sin(t * 0.5 * hvacSpeed) * 0.02;
      hvac2.rotation.y = Math.cos(t * 0.5 * hvacSpeed) * 0.02;

      // alerts pulsing
      const now = performance.now();
      // hvac ids used in overlay are "hvac-1" and "hvac-2"
      const pulse = (id: string, mesh: THREE.Mesh, mat: THREE.MeshStandardMaterial) => {
        const st = alertStates[id];
        if (st && st.active) {
          const since = ((now - (st.since ?? now)) / 1000) * 3; // speed multiplier
          const intensity = 0.6 + Math.abs(Math.sin(since)) * 0.9;
          mat.emissive = new THREE.Color(0xbf1f1f);
          mat.emissiveIntensity = intensity;
        } else {
          mat.emissiveIntensity = Math.max(0, mat.emissiveIntensity - 0.06);
        }
      };

      pulse("hvac-1", hvac1, hvacMat1);
      pulse("hvac-2", hvac2, hvacMat2);

      renderer.render(scene, camera);
      requestAnimationFrame(animate);
    };

    animate();

    function onToggleHVAC(e: Event) {
      const detail = (e as CustomEvent).detail as { on: boolean } | undefined;
      hvacGroup.visible = !!(detail ? detail.on : true);
    }

    function onTogglePipes(e: Event) {
      const detail = (e as CustomEvent).detail as { on: boolean } | undefined;
      pipesGroup.visible = !!(detail ? detail.on : true);
    }

    function onSetPower(e: Event) {
      const detail = (e as CustomEvent).detail as { value: number } | undefined;
      const v = detail ? detail.value : 1;
      hvacSpeed = Math.max(0, Math.min(3, v));
      // visual feedback: adjust emissive intensity on hvac units
      [hvac1, hvac2].forEach((m) => {
        const mat = (m.material as THREE.MeshStandardMaterial);
        if (mat) mat.emissiveIntensity = 0.2 * hvacSpeed;
      });
    }

    window.addEventListener("ems-toggle-hvac", onToggleHVAC as EventListener);
    window.addEventListener("ems-toggle-pipes", onTogglePipes as EventListener);
    window.addEventListener("ems-set-power", onSetPower as EventListener);

    // cleanup
    return () => {
      ro.disconnect();
  renderer.dispose();
      // remove canvas
      if (renderer.domElement && renderer.domElement.parentNode)
        renderer.domElement.parentNode.removeChild(renderer.domElement);
  window.removeEventListener("ems-toggle-hvac", onToggleHVAC as EventListener);
  window.removeEventListener("ems-toggle-pipes", onTogglePipes as EventListener);
  window.removeEventListener("ems-set-power", onSetPower as EventListener);
    window.removeEventListener("ems-alert", onAlert as EventListener);
    };
  }, []);

  return (
    <div ref={containerRef} style={{ position: "fixed", inset: 0, width: "100%", height: "100%", zIndex: 0 }} />
  );
}

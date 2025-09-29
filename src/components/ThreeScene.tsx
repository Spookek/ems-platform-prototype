"use client";

import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader";

export default function ThreeScene(): React.ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;

    const container = containerRef.current;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf3f4f6);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
  // color space for correct texture rendering
  // @ts-ignore - present in three r160+
  renderer.outputColorSpace = (THREE as any).SRGBColorSpace ?? (THREE as any).LinearSRGBColorSpace ?? renderer.outputColorSpace;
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

  // (ground plane removed as requested)

    // Load GLB models from public/models
    const siteGroup = new THREE.Group();
    scene.add(siteGroup);

    const loader = new GLTFLoader();

    const setShadowFlags = (root: THREE.Object3D) => {
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if ((mesh as any).isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          // ensure sRGB on texture maps if present
          const mat = mesh.material as THREE.MeshStandardMaterial | THREE.MeshStandardMaterial[] | undefined;
          const mats = Array.isArray(mat) ? mat : mat ? [mat] : [];
          mats.forEach((m) => {
            const anyM = m as any;
            if (anyM.map) {
              // @ts-ignore
              anyM.map.colorSpace = (THREE as any).SRGBColorSpace ?? anyM.map.colorSpace;
            }
            if (anyM.emissiveMap) {
              // @ts-ignore
              anyM.emissiveMap.colorSpace = (THREE as any).SRGBColorSpace ?? anyM.emissiveMap.colorSpace;
            }
          });
        }
      });
    };

    const loadModel = async (url: string) => {
      const gltf = await loader.loadAsync(url);
      const root = gltf.scene || gltf.scenes[0];
      root.position.set(0, 0, 0); // aligned per user's prep
      setShadowFlags(root);
      return root;
    };

    // Frame camera to object
    const frameToObject = (obj: THREE.Object3D) => {
      const box = new THREE.Box3().setFromObject(obj);
      if (!isFinite(box.min.x) || !isFinite(box.max.x)) return;
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);
      const maxDim = Math.max(size.x, size.y, size.z);
      const fitHeightDistance = maxDim / (2 * Math.tan((Math.PI * camera.fov) / 360));
      const fitWidthDistance = fitHeightDistance / camera.aspect;
      const distance = 1.2 * Math.max(fitHeightDistance, fitWidthDistance);

      const dir = new THREE.Vector3(1, 0.7, 1).normalize();
      camera.position.copy(center).addScaledVector(dir, distance);
      camera.near = Math.max(0.1, distance / 100);
      camera.far = distance * 10 + maxDim;
      camera.updateProjectionMatrix();
      controls.target.copy(center);
      controls.update();
    };

    // kick off loads
    Promise.all([
      loadModel("/models/city.glb"),
      loadModel("/models/individual_floors.glb"),
      loadModel("/models/roof.glb"),
    ])
      .then(([city, floors, roof]) => {
        city.name = "city";
        floors.name = "individual_floors";
        roof.name = "roof";
        siteGroup.add(city, floors, roof);
        // once added, frame the camera to all
        frameToObject(siteGroup);
      })
      .catch((err) => {
        // eslint-disable-next-line no-console
        console.error("Failed to load models:", err);
      });

  // (grid helper removed as requested)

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
    const animate = () => {
      controls.update();
      renderer.render(scene, camera);
      requestAnimationFrame(animate);
    };

    animate();

    // cleanup
    return () => {
      ro.disconnect();
      renderer.dispose();
      // remove canvas
      if (renderer.domElement && renderer.domElement.parentNode)
        renderer.domElement.parentNode.removeChild(renderer.domElement);
    };
  }, []);

  return (
    <div ref={containerRef} style={{ position: "fixed", inset: 0, width: "100%", height: "100%", zIndex: 0 }} />
  );
}

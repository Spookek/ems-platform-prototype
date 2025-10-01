"use client";

import ThreeScene from "../components/ThreeScene";
import OverlayPanel from "../components/OverlayPanel";
import FixedTopPlane from "../components/FixedTopPlane";
import LoadingOverlay from "../components/LoadingOverlay";

export default function Home() {
  return (
    <div style={{ width: "100%", height: "100vh", margin: 0, padding: 0 }}>
      <LoadingOverlay />
      <FixedTopPlane />
      <ThreeScene />
      <OverlayPanel />
    </div>
  );
}

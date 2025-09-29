"use client";

import React, { useEffect, useMemo, useState } from "react";

type SystemState = {
  id: string;
  label: string;
  enabled: boolean;
  value: number; // current kW
};

function clamp(v: number, a = 0, b = 999) {
  return Math.max(a, Math.min(b, v));
}

export default function OverlayPanel(): React.ReactElement {
  // mock systems
  const initial = useMemo<SystemState[]>(
    () => [
      { id: "hvac-1", label: "HVAC 1", enabled: true, value: 4.2 },
      { id: "hvac-2", label: "HVAC 2", enabled: true, value: 3.6 },
      { id: "pumps", label: "Primary Pumps", enabled: true, value: 1.1 },
      { id: "lights", label: "Lighting", enabled: true, value: 0.8 },
    ],
    []
  );

  const [systems, setSystems] = useState<SystemState[]>(initial);
  const [powerScale, setPowerScale] = useState(1);
  const [running, setRunning] = useState(true);
  const [alertsEnabled, setAlertsEnabled] = useState(true);
  const [activeAlerts, setActiveAlerts] = useState<Record<string, string>>({});
  const [simulateIssue, setSimulateIssue] = useState(false);
  const [cityOpacity, setCityOpacity] = useState(1);
  const [cityGrey, setCityGrey] = useState(false);
  const [cityWhite, setCityWhite] = useState(true); // default to white style per request
  const [cutRadius, setCutRadius] = useState(480); // default reveal cutout radius to 480px
  const [panLocked, setPanLocked] = useState(true);
  const [selectedFloor, setSelectedFloor] = useState<number | 'all'>('all');

  // ensure ThreeScene knows the initial pan lock state
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('ems-set-pan-locked', { detail: { locked: panLocked } }));
  }, []);

  // emit aggregated HVAC power to 3D
  useEffect(() => {
    const hvacTotal = systems
      .filter((s) => s.id.startsWith("hvac") && s.enabled)
      .reduce((a, b) => a + b.value, 0);
    // normalize as scale: map [0..10kW] -> [0..3]
    const scale = clamp((hvacTotal / 10) * powerScale, 0, 3);
    window.dispatchEvent(new CustomEvent("ems-set-power", { detail: { value: scale } }));
  }, [systems, powerScale]);

  // simulation: random-walk the power values when running
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setSystems((prev) =>
        prev.map((s) => {
          if (!s.enabled) return { ...s, value: 0 };
          // random walk
          const drift = (Math.random() - 0.5) * 0.2;
          const next = clamp(Number((s.value + drift).toFixed(2)), 0, 10);
          return { ...s, value: next };
        })
      );
    }, 1200);
    return () => clearInterval(id);
  }, [running]);

  // push city opacity changes to 3D
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("ems-set-city-opacity", { detail: { value: cityOpacity } }));
  }, [cityOpacity]);

  // push cutout radius (in pixels) to 3D
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("ems-set-cut-radius", { detail: { value: cutRadius } }));
  }, [cutRadius]);

  // push city grey toggle
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("ems-set-city-grey", { detail: { on: cityGrey } }));
  }, [cityGrey]);

  // push city white toggle
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("ems-set-city-white", { detail: { on: cityWhite } }));
  }, [cityWhite]);

  function toggleSystem(id: string) {
    setSystems((prev) => prev.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s)));
    const sys = systems.find((x) => x.id === id);
    if (sys && sys.id.startsWith("hvac")) {
      // also toggle visibility in 3D
      window.dispatchEvent(new CustomEvent("ems-toggle-hvac", { detail: { on: !(sys && sys.enabled) } }));
    }
    if (sys && sys.id === "pumps") {
      window.dispatchEvent(new CustomEvent("ems-toggle-pipes", { detail: { on: !(sys && sys.enabled) } }));
    }
  }

  const totalKW = systems.reduce((a, b) => a + (b.enabled ? b.value : 0), 0);

  // alert detection when systems change
  useEffect(() => {
    if (!alertsEnabled) {
      // clear alerts
      Object.keys(activeAlerts).forEach((id) => {
        window.dispatchEvent(new CustomEvent("ems-alert", { detail: { id, active: false } }));
      });
      setActiveAlerts({});
      return;
    }

    const threshold = 7; // kW threshold for overload
    const overloaded = systems.filter((s) => s.id.startsWith("hvac") && s.enabled && s.value > threshold);
    // mark new alerts
    const newAlerts: Record<string, string> = { ...activeAlerts };

    // add alerts
    overloaded.forEach((s) => {
      if (!newAlerts[s.id]) {
        newAlerts[s.id] = `Overload: ${s.value.toFixed(2)} kW`;
        window.dispatchEvent(new CustomEvent("ems-alert", { detail: { id: s.id, active: true, message: newAlerts[s.id] } }));
      }
    });

    // clear resolved
    Object.keys(newAlerts).forEach((id) => {
      const still = overloaded.find((s) => s.id === id);
      if (!still) {
        window.dispatchEvent(new CustomEvent("ems-alert", { detail: { id, active: false } }));
        delete newAlerts[id];
      }
    });

    setActiveAlerts(newAlerts);
  }, [systems, alertsEnabled]);

  // simulation toggle to force an overload on hvac-1
  useEffect(() => {
    let prevVal: number | undefined;
    if (simulateIssue) {
      setSystems((prev) => prev.map((s) => {
        if (s.id === "hvac-1") {
          prevVal = s.value;
          return { ...s, value: 8.8, enabled: true };
        }
        return s;
      }));
    }

    return () => {
      // restore previous value when simulation stops
      if (typeof prevVal !== "undefined") {
        setSystems((prev) => prev.map((s) => (s.id === "hvac-1" ? { ...s, value: prevVal ?? 4.2 } : s)));
      }
    };
  }, [simulateIssue]);

  return (
    <aside
      style={{
        position: "fixed",
        right: 18,
        top: 18,
        width: 340,
        maxWidth: "36vw",
        background: "rgba(255,255,255,0.96)",
        boxShadow: "0 10px 30px rgba(2,6,23,0.12)",
        borderRadius: 12,
        padding: 16,
        zIndex: 40,
        fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <h3 style={{ margin: 0, fontSize: 16 }}>Energy Management</h3>
        <div style={{ fontSize: 12, color: "#374151" }}>Total {totalKW.toFixed(2)} kW</div>
      </div>

      <div style={{ marginTop: 12, display: "grid", gap: 10 }}>
        {systems.map((s) => (
          <div key={s.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div style={{ fontSize: 13, fontWeight: 600 }}>{s.label}</div>
              <div style={{ fontSize: 12, color: "#6b7280" }}>{s.enabled ? `${s.value.toFixed(2)} kW` : "Disabled"}</div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
              <button onClick={() => toggleSystem(s.id)} style={{ padding: "6px 10px" }}>{s.enabled ? "On" : "Off"}</button>
              <div style={{ fontSize: 11, color: "#9ca3af" }}>{s.enabled ? "Active" : "—"}</div>
            </div>
          </div>
        ))}
      </div>

      <div style={{ marginTop: 12, display: "flex", alignItems: "center", gap: 8 }}>
        <label style={{ fontSize: 13, marginRight: 8 }}>Alerts</label>
      {/* Bottom center control panel for city style, pan lock and cutout radius */}
  <div style={{ position: 'relative', marginTop: 12, zIndex: 45, width: '100%', display: 'none' }}>
        <div style={{ background: 'rgba(255,255,255,0.96)', boxShadow: '0 8px 20px rgba(2,6,23,0.08)', borderRadius: 12, padding: 12, display: 'flex', gap: 12, alignItems: 'center', width: '100%' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>City style</div>
            <div style={{ display: 'flex', gap: 8 }}>
              {/* <button onClick={() => setCityGrey((v) => !v)} style={{ padding: '6px 10px' }}>{cityGrey ? 'Original' : 'Grey'}</button> */}
              <button onClick={() => setCityWhite((v) => !v)} style={{ padding: '6px 10px' }}>{cityWhite ? 'Colored' : 'White'}</button>
            </div>
          </div>
            {/* Floor view buttons (moved inside this panel so UI is bottom-right) */}
            <div style={{ display: 'flex', gap: 8, flexDirection: 'column', marginLeft: 'auto' }}>
              {[1,2,3,4,5].map((n) => (
                <button
                  key={n}
                  onClick={() => {
                    setSelectedFloor(n);
                    window.dispatchEvent(new CustomEvent('ems-show-floor', { detail: { floor: n } }));
                  }}
                  style={{ padding: '8px 10px', borderRadius: 8, background: selectedFloor === n ? '#111827' : '#fff', color: selectedFloor === n ? '#fff' : '#111827', boxShadow: '0 6px 14px rgba(2,6,23,0.08)' }}
                >
                  {n}{n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}
                </button>
              ))}
              <button
                onClick={() => {
                  setSelectedFloor('all');
                  window.dispatchEvent(new CustomEvent('ems-show-floor', { detail: { floor: 'all' } }));
                }}
                style={{ padding: '8px 10px', borderRadius: 8, background: selectedFloor === 'all' ? '#111827' : '#fff', color: selectedFloor === 'all' ? '#fff' : '#111827', boxShadow: '0 6px 14px rgba(2,6,23,0.08)' }}
              >
                All
              </button>
            </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Pan</div>
            <div>
              <button
                onClick={() => {
                  setPanLocked((p) => {
                    const next = !p;
                    window.dispatchEvent(new CustomEvent('ems-set-pan-locked', { detail: { locked: next } }));
                    return next;
                  });
                }}
                style={{ padding: '6px 10px' }}
              >
                {panLocked ? 'Locked' : 'Unlocked'}
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Reveal cutout radius</div>
            <input type="range" min={40} max={480} step={1} value={cutRadius} onChange={(e) => setCutRadius(Number(e.target.value))} style={{ width: '100%' }} />
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
              <span>40 px</span>
              <span>{cutRadius.toFixed(0)} px</span>
              <span>480 px</span>
            </div>
          </div>
        </div>
      </div>

      {/* New bottom-center panel: controls above a centered row of floor buttons */}
      <div style={{ position: 'fixed', left: '50%', transform: 'translateX(-50%)', bottom: 18, zIndex: 45, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
        <div style={{ background: 'rgba(255,255,255,0.96)', boxShadow: '0 8px 20px rgba(2,6,23,0.08)', borderRadius: 12, padding: 12, display: 'flex', gap: 12, alignItems: 'center', minWidth: 420 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>City style</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => setCityWhite((v) => !v)} style={{ padding: '6px 10px' }}>{cityWhite ? 'Colored' : 'White'}</button>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Pan</div>
            <div>
              <button
                onClick={() => {
                  setPanLocked((p) => {
                    const next = !p;
                    window.dispatchEvent(new CustomEvent('ems-set-pan-locked', { detail: { locked: next } }));
                    return next;
                  });
                }}
                style={{ padding: '6px 10px' }}
              >
                {panLocked ? 'Locked' : 'Unlocked'}
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Reveal cutout radius</div>
            <input type="range" min={40} max={480} step={1} value={cutRadius} onChange={(e) => setCutRadius(Number(e.target.value))} style={{ width: '100%' }} />
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
              <span>40 px</span>
              <span>{cutRadius.toFixed(0)} px</span>
              <span>480 px</span>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          {[1,2,3,4,5].map((n) => (
            <button
              key={n}
              onClick={() => {
                setSelectedFloor(n);
                window.dispatchEvent(new CustomEvent('ems-show-floor', { detail: { floor: n } }));
              }}
              style={{ padding: '8px 12px', borderRadius: 8, background: selectedFloor === n ? '#111827' : '#fff', color: selectedFloor === n ? '#fff' : '#111827', boxShadow: '0 6px 14px rgba(2,6,23,0.08)' }}
            >
              {n}{n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}
            </button>
          ))}
          <button
            onClick={() => {
              setSelectedFloor('all');
              window.dispatchEvent(new CustomEvent('ems-show-floor', { detail: { floor: 'all' } }));
            }}
            style={{ padding: '8px 12px', borderRadius: 8, background: selectedFloor === 'all' ? '#111827' : '#fff', color: selectedFloor === 'all' ? '#fff' : '#111827', boxShadow: '0 6px 14px rgba(2,6,23,0.08)' }}
          >
            All
          </button>
        </div>
      </div>
        <button onClick={() => setAlertsEnabled((v) => !v)} style={{ padding: "6px 10px" }}>{alertsEnabled ? "Enabled" : "Disabled"}</button>
        <button onClick={() => setSimulateIssue((s) => !s)} style={{ padding: "6px 10px" }}>{simulateIssue ? "Stop simulate" : "Simulate overload"}</button>
        <div style={{ marginLeft: "auto", fontSize: 12, color: activeAlerts && Object.keys(activeAlerts).length ? "#b91c1c" : "#6b7280" }}>
          {Object.keys(activeAlerts).length ? `${Object.keys(activeAlerts).length} alert(s)` : "No active alerts"}
        </div>
      </div>

      <div style={{ marginTop: 12 }}>
        <label style={{ fontSize: 13 }}>Global HVAC scale</label>
        <input
          type="range"
          min={0}
          max={2}
          step={0.05}
          value={powerScale}
          onChange={(e) => setPowerScale(Number(e.target.value))}
          style={{ width: "100%", marginTop: 8 }}
        />
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginTop: 6 }}>
          <span>0x</span>
          <span>{powerScale.toFixed(2)}x</span>
          <span>2x</span>
        </div>
      </div>

      <div style={{ marginTop: 12, display: "flex", gap: 8, alignItems: "center" }}>
        <button onClick={() => setRunning((r) => !r)} style={{ padding: "8px 12px" }}>{running ? "Pause" : "Resume"}</button>
        <button
          onClick={() => {
            // reset to defaults
            setSystems(initial);
            setPowerScale(1);
            setCityOpacity(1);
            setCityGrey(false);
              setCityWhite(true);
              setCutRadius(480);
            // reset pan lock to default (locked)
            setPanLocked(true);
            window.dispatchEvent(new CustomEvent('ems-set-pan-locked', { detail: { locked: true } }));
          }}
          style={{ padding: "8px 12px" }}
        >
          Reset
        </button>
        
        <div style={{ marginLeft: "auto", fontSize: 12, color: "#6b7280" }}>Simulated data</div>
      </div>

      {/* <div style={{ marginTop: 12 }}>
        <label style={{ fontSize: 13 }}>City opacity</label>
        <input
          type="range"
          min={0}
          max={1}
          step={0.02}
          value={cityOpacity}
          onChange={(e) => setCityOpacity(Number(e.target.value))}
          style={{ width: "100%", marginTop: 8 }}
        />
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginTop: 6 }}>
          <span>0</span>
          <span>{cityOpacity.toFixed(2)}</span>
          <span>1</span>
        </div>
      </div> */}

 

      
    </aside>
  );
}

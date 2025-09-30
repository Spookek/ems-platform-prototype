from pathlib import Path

path = Path(r"c:\Users\AIGC04\Desktop\HTML5\[YKGW] EMS Prototype\ems-platform-prototype\src\components\OverlayPanel.tsx")
text = path.read_text()
marker = "  const totalKW = systems.reduce((a, b) => a + (b.enabled ? b.value : 0), 0);\r\n"
if marker not in text:
    raise SystemExit("marker not found")
insert = (
    "\r\n"
    "  const worstZones = [\r\n"
    "    { zone: \"OpenOffice\", co2: 1200, pm25: 28, temp: 25, rh: 58, iaq: \"??\", kw: 22, trend: \"?\" },\r\n"
    "    { zone: \"Meeting A\", co2: 980, pm25: 12, temp: 24, rh: 50, iaq: \"?\", kw: 4, trend: \"?\" },\r\n"
    "  ];\r\n\r\n"
    "  const alertsList = [\r\n"
    "    { time: \"10:12\", text: \"Voltage imbalance >2% on L3 (MTR_LV1)\", level: \"critical\" },\r\n"
    "    { time: \"09:55\", text: \"CO2 >1000 ppm in OpenOffice (15 min)\", level: \"warning\" },\r\n"
    "  ];\r\n"
)
text = text.replace(marker, marker + insert, 1)
start = text.find("<aside")
if start == -1:
    raise SystemExit("aside start not found")
end = text.find("</aside>", start)
if end == -1:
    raise SystemExit("aside end not found")
new_aside = """      <aside
        style={{
          position: \"fixed\",
          left: 18,
          top: 64,
          width: 420,
          maxWidth: \"38vw\",
          background: \"rgba(0,0,0,0.72)\",
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: ('blur(8px)' as any),
          border: '1px solid rgba(255,255,255,0.08)',
          boxShadow: \"0 18px 42px rgba(0,0,0,0.55)\",
          borderRadius: 14,
          padding: 20,
          zIndex: 40,
          color: '#fff',
          fontFamily: \"Inter, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial\",
        }}
      >
        <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: 1.2, color: '#94a3b8', marginBottom: 12 }}>
          Follow the zone via floors and sensors
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 12, color: '#e2e8f0' }}>
            <button
              style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid rgba(148,163,184,0.2)', background: 'rgba(255,255,255,0.06)', color: '#f8fafc', fontSize: 12 }}
            >
              Site ?
            </button>
            <button
              style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid rgba(148,163,184,0.2)', background: 'rgba(255,255,255,0.06)', color: '#f8fafc', fontSize: 12 }}
            >
              Range: Today ?
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <span style={{ opacity: 0.75 }}>Status:</span>
              <span style={{ color: '#22c55e', fontWeight: 600 }}>OK</span>
              <span style={{ opacity: 0.45 }}>/</span>
              <span style={{ color: '#facc15' }}>??</span>
              <span style={{ opacity: 0.45 }}>/</span>
              <span style={{ color: '#f87171' }}>?</span>
            </div>
          </div>
          <div style={{ fontSize: 12, color: '#cbd5f5', fontVariantNumeric: 'tabular-nums' }}>Last sync: 10:15</div>
        </div>

        <div
          style={{
            background: 'rgba(15,23,42,0.88)',
            border: '1px solid rgba(148,163,184,0.2)',
            borderRadius: 12,
            padding: 16,
            marginBottom: 16,
          }}
        >
          <div style={{ fontSize: 12, letterSpacing: 0.6, textTransform: 'uppercase', color: '#94a3b8', marginBottom: 10 }}>
            KPI strip (tap to drill down)
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', columnGap: 12, rowGap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ color: '#e2e8f0' }}>kW Now</span>
              <span style={{ fontWeight: 600, color: '#f8fafc', fontVariantNumeric: 'tabular-nums' }}>{totalKW.toFixed(1)}</span>
              <span style={{ color: '#38bdf8', fontFamily: 'monospace', fontSize: 11 }}>_????</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ color: '#e2e8f0' }}>Today kWh</span>
              <span style={{ fontWeight: 600, color: '#f8fafc' }}>2.31M</span>
              <span style={{ color: '#f97316' }}>?2%</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ color: '#e2e8f0' }}>Peak Dem</span>
              <span style={{ fontWeight: 600, color: '#f8fafc' }}>310/350 kW</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ color: '#e2e8f0' }}>PF</span>
              <span style={{ fontWeight: 600, color: '#f8fafc' }}>0.93</span>
              <span style={{ color: '#38bdf8', fontFamily: 'monospace', fontSize: 11 }}>?????</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ color: '#e2e8f0' }}>THD_V</span>
              <span style={{ fontWeight: 600, color: '#f8fafc' }}>3.2%</span>
              <span style={{ color: '#38bdf8', fontFamily: 'monospace', fontSize: 11 }}>???</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ color: '#e2e8f0' }}>CO2</span>
              <span style={{ fontWeight: 600, color: '#f8fafc' }}>920 ppm</span>
              <span style={{ color: '#38bdf8', fontFamily: 'monospace', fontSize: 11 }}>_??</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ color: '#e2e8f0' }}>PM2.5</span>
              <span style={{ fontWeight: 600, color: '#f8fafc' }}>18 µg/m³</span>
              <span style={{ color: '#38bdf8', fontFamily: 'monospace', fontSize: 11 }}>_??</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ color: '#e2e8f0' }}>TVOC</span>
              <span style={{ fontWeight: 600, color: '#f8fafc' }}>180 ppb</span>
              <span style={{ color: '#38bdf8', fontFamily: 'monospace', fontSize: 11 }}>_??</span>
            </div>
            <div style={{ gridColumn: '1 / span 2', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ color: '#e2e8f0' }}>Temp 24.6°C</span>
              <span style={{ color: '#e2e8f0' }}>RH 50%</span>
              <span style={{ color: '#e2e8f0' }}>Clean-Air/kWh 22 m³/kWh</span>
            </div>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12, marginBottom: 16 }}>
          <div style={{ background: 'rgba(15,23,42,0.78)', border: '1px solid rgba(148,163,184,0.18)', borderRadius: 10, padding: 12 }}>
            <div style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.6, color: '#94a3b8', marginBottom: 6 }}>
              Power mini-trend (24h)
            </div>
            <div style={{ fontSize: 12, color: '#e2e8f0', lineHeight: 1.5 }}>
              <div>sparkline + TOU bands + peaks</div>
              <div>95th %ile & contract line</div>
            </div>
          </div>
          <div style={{ background: 'rgba(15,23,42,0.78)', border: '1px solid rgba(148,163,184,0.18)', borderRadius: 10, padding: 12 }}>
            <div style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.6, color: '#94a3b8', marginBottom: 6 }}>
              IAQ mini-trend (24h)
            </div>
            <div style={{ fontSize: 12, color: '#e2e8f0', lineHeight: 1.5 }}>
              <div>CO2 sparkline + threshold</div>
              <div>PM2.5 sparkline + WHO bands</div>
            </div>
          </div>
        </div>

        <div
          style={{
            background: 'rgba(15,23,42,0.78)',
            border: '1px solid rgba(148,163,184,0.18)',
            borderRadius: 12,
            padding: 16,
            marginBottom: 16,
          }}
        >
          <div style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.6, color: '#94a3b8', marginBottom: 12 }}>
            Worst zones (top 5)
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '140px repeat(7, minmax(0, 1fr))', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, color: '#94a3b8', marginBottom: 8 }}>
            <div>Zone</div>
            <div>CO2</div>
            <div>PM2.5</div>
            <div>Temp</div>
            <div>RH</div>
            <div>IAQ</div>
            <div>kW</div>
            <div>Trend</div>
          </div>
          {worstZones.map((zone) => (
            <div
              key={zone.zone}
              style={{
                display: 'grid',
                gridTemplateColumns: '140px repeat(7, minmax(0, 1fr))',
                fontSize: 12,
                padding: '6px 0',
                borderTop: '1px solid rgba(148,163,184,0.12)',
                alignItems: 'center',
                color: '#e2e8f0',
              }}
            >
              <div style={{ fontWeight: 600 }}>{zone.zone}</div>
              <div style={{ fontVariantNumeric: 'tabular-nums' }}>{zone.co2}</div>
              <div style={{ fontVariantNumeric: 'tabular-nums' }}>{zone.pm25}</div>
              <div style={{ fontVariantNumeric: 'tabular-nums' }}>{zone.temp}</div>
              <div style={{ fontVariantNumeric: 'tabular-nums' }}>{zone.rh}</div>
              <div>{zone.iaq}</div>
              <div style={{ fontVariantNumeric: 'tabular-nums' }}>{zone.kw}</div>
              <div>{zone.trend}</div>
            </div>
          ))}
          <div style={{ marginTop: 10, fontSize: 12, color: '#94a3b8' }}>… (tap for floor map)</div>
        </div>

        <div
          style={{
            background: 'rgba(15,23,42,0.78)',
            border: '1px solid rgba(148,163,184,0.18)',
            borderRadius: 12,
            padding: 16,
          }}
        >
          <div style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.6, color: '#94a3b8', marginBottom: 12 }}>
            Alerts (most recent & severe first)
          </div>
          {alertsList.map((alert) => (
            <div
              key={alert.time}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '8px 0',
                borderTop: '1px solid rgba(148,163,184,0.12)',
                color: '#e2e8f0',
                fontSize: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontVariantNumeric: 'tabular-nums', color: '#cbd5f5' }}>{alert.time}</span>
                <span>{alert.text}</span>
              </div>
              <span>{alert.level == 'critical' ? '?' : '??'}</span>
            </div>
          ))}
          <div style={{ marginTop: 8, fontSize: 12, color: '#94a3b8' }}>… ?</div>
        </div>
      </aside>"""
text = text[:start] + new_aside + text[end+8:]
path.write_text(text)

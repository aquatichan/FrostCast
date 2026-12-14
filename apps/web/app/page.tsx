"use client";
import { useEffect, useState } from "react";
import { ForecastTab } from "../components/Forecast";
import { TapTab } from "../components/TapGame";
import { CrewTab } from "../components/Crew";
import { useAppState } from "../lib/state";

type Tab = "forecast" | "tap" | "crew";

export default function Home() {
  const { state, update, ready } = useAppState();
  const [tab, setTab] = useState<Tab>("forecast");

  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);

  if (!ready) return <main><p className="mute">Loading…</p></main>;
  return (
    <>
      <main>
        <h1>FrostCast</h1>
        <p className="sub">Minutes until your hands get clumsy or reach frostbite risk.</p>
        <div className="notice">Screening aid, not a diagnosis, and not clinically validated. If skin is numb, waxy, white or hard, get warm and seek care. A forecast never means you are safe.</div>
        {tab === "forecast" && <ForecastTab state={state} update={update} />}
        {tab === "tap" && <TapTab state={state} update={update} />}
        {tab === "crew" && <CrewTab state={state} update={update} />}
      </main>
      <nav>
        {(["forecast", "tap", "crew"] as Tab[]).map((t) => (
          <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{t === "tap" ? "Tap test" : t[0]!.toUpperCase() + t.slice(1)}</button>
        ))}
      </nav>
    </>
  );
}

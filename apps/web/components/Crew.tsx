"use client";
import { useMemo, useState } from "react";
import { MAX_CREW, planCrew, type GearLevel, type CrewMember } from "@frostcast/engine";
import type { AppState } from "../lib/state";

export function CrewTab({ state, update }: { state: AppState; update: (p: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void }) {
  const [name, setName] = useState("");
  const plan = useMemo(() => {
    if (state.crew.length === 0) return null;
    try { return planCrew(state.crew, [{ fromMin: 0, env: state.env }]); } catch { return null; }
  }, [state.crew, state.env]);

  const add = () => {
    if (!name.trim() || state.crew.length >= MAX_CREW) return;
    const m: CrewMember = { id: crypto.randomUUID(), name: name.trim().slice(0, 40), gear: { ...state.gear }, riskFactors: [...state.riskFactors] };
    update((s) => ({ crew: [...s.crew, m] })); setName("");
  };

  return (
    <>
      <div className="card">
        <h2>Crew planner</h2>
        <p className="small mute">The weakest member sets the group's turnaround time. Each person starts from the gear and risk factors on the Forecast tab when added. Stored on this device only.</p>
        <div className="row">
          <input placeholder="Name or nickname" value={name} onChange={(e) => setName(e.target.value)} />
          <button onClick={add} disabled={!name.trim() || state.crew.length >= MAX_CREW}>Add</button>
        </div>
      </div>
      {plan && (
        <div className="card">
          <div className="headline">{plan.turnaroundMin !== null ? `Turn around within ${plan.turnaroundMin} min` : "No threshold reached in the horizon"}</div>
          <p className="small">{plan.text}</p>
          {plan.members.map((m) => {
            const crew = state.crew.find((c) => c.id === m.id)!;
            return (
              <div className="part" key={m.id}>
                <span><strong>{m.name}</strong><div className="small mute">{m.headline.text}</div></span>
                <span className="row">
                  <select value={crew.gear.hands} onChange={(e) => update((s) => ({ crew: s.crew.map((c) => c.id === m.id ? { ...c, gear: { ...c.gear, hands: e.target.value as GearLevel } } : c) }))}>
                    {(["bare", "light", "medium", "heavy"] as GearLevel[]).map((g) => <option key={g}>{g}</option>)}
                  </select>
                  <button className="ghost" onClick={() => update((s) => ({ crew: s.crew.filter((c) => c.id !== m.id) }))}>Remove</button>
                </span>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

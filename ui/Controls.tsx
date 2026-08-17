import type { Sim } from '../sim/engine';
import type { Telemetry, Gear } from '../sim/types';

export default function Controls({ sim, t }: { sim: Sim | null; t: Telemetry }) {
  const press = (action: () => void) => ({ onPointerDown: action });
  const gears: Gear[] = ['P', 'R', 'N', 'D'];
  return (
    <div className="absolute inset-x-0 bottom-0 z-10 flex items-end justify-between p-4 pointer-events-none">
      <div className="pointer-events-auto flex gap-2">
        {gears.map((g) => <button key={g} {...press(() => sim?.requestGear(g))} className={`h-12 w-12 rounded-xl bg-black/60 border border-white/20 text-white font-bold ${t.gear === g ? 'ring-2 ring-sky-400' : ''}`}>{g}</button>)}
        <button {...press(() => sim?.startEngine())} className="h-12 px-4 rounded-xl bg-sky-600/80 border border-white/20 text-white font-bold">START</button>
        <button {...press(() => sim?.toggleHandbrake())} className="h-12 px-4 rounded-xl bg-black/60 border border-white/20 text-white font-bold">BRAKE</button>
      </div>
      <div className="pointer-events-auto flex gap-3">
        <button {...press(() => { if (sim) sim.controls.steer = -1; })} onPointerUp={() => { if (sim) sim.controls.steer = 0; }} className="h-20 w-20 rounded-full bg-black/60 border border-white/20 text-white text-2xl">◀</button>
        <button {...press(() => { if (sim) sim.controls.brake = 1; })} onPointerUp={() => { if (sim) sim.controls.brake = 0; }} className="h-20 w-20 rounded-2xl bg-red-600/60 border border-white/20 text-white font-bold">BRAKE</button>
        <button {...press(() => { if (sim) sim.controls.throttle = 1; })} onPointerUp={() => { if (sim) sim.controls.throttle = 0; }} className="h-20 w-20 rounded-2xl bg-emerald-600/60 border border-white/20 text-white font-bold">GAS</button>
        <button {...press(() => { if (sim) sim.controls.steer = 1; })} onPointerUp={() => { if (sim) sim.controls.steer = 0; }} className="h-20 w-20 rounded-full bg-black/60 border border-white/20 text-white text-2xl">▶</button>
      </div>
    </div>
  );
}

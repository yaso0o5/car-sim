import type { Sim } from '../sim/engine';
import type { Telemetry } from '../sim/types';

export default function Hud({ t, sim }: { t: Telemetry; sim: Sim | null }) {
  return (
    <div className="absolute inset-0 z-10 pointer-events-none text-white">
      <div className="absolute top-3 left-3 rounded-xl bg-black/55 border border-white/10 px-3 py-2 backdrop-blur-md">
        <div className="text-[10px] text-white/50">LESSON {t.lessonIndex + 1}/{t.lessons}</div>
        <div className="text-sm font-bold">{t.lessonTitle}</div>
        <div className="text-xs text-white/70 max-w-xs">{t.lessonStep}</div>
      </div>
      <div className="absolute top-3 right-3 rounded-xl bg-black/55 border border-white/10 px-3 py-2 text-right backdrop-blur-md">
        <div className="text-xs text-white/50">SPEED</div>
        <div className="text-2xl font-black">{Math.round(t.speed)} <span className="text-xs">km/h</span></div>
        <div className="text-xs">Gear {t.gear} · Score {Math.round(t.score)}</div>
      </div>
      {t.toast && <div className="absolute top-1/4 left-1/2 -translate-x-1/2 rounded-full bg-black/70 px-4 py-2 text-sm font-semibold">{t.toast}</div>}
      {t.completed && t.finalReport && <div className="absolute inset-0 flex items-center justify-center bg-black/70"><div className="pointer-events-auto rounded-2xl bg-zinc-950 p-6 max-w-md"><h2 className="text-2xl font-bold">{t.finalReport[0]}</h2>{t.finalReport.slice(1).map((x, i) => <p key={i} className="mt-2 text-white/75">{x}</p>)}<button onClick={() => sim?.resetRun()} className="mt-4 w-full rounded-xl bg-sky-500 px-4 py-2 font-bold">Drive again</button></div></div>}
    </div>
  );
}

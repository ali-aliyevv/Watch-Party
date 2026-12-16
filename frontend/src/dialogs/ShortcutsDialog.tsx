import Dialog from "../components/Dialog";
import { useT } from "../i18n";
import { useUi } from "../store/ui";

export default function ShortcutsDialog() {
  const t = useT();
  const open = useUi((s) => s.dialog === "shortcuts");
  const rows: [string[], string][] = [
    [["Space", "K"], t.sc_play],
    [["J", "L"], t.sc_seek10],
    [["←", "→"], t.sc_seek5],
    [["↑", "↓"], t.sc_volume],
    [["M"], t.sc_mute],
    [["F"], t.sc_fullscreen],
    [["T"], t.sc_theater],
    [["C"], t.sc_chat],
    [["D"], t.sc_danmaku],
    [["S"], t.sc_subs],
    [["N"], t.sc_next],
    [["1–8"], t.sc_react],
    [["B"], t.sc_moment],
    [["?"], t.sc_help],
  ];
  return (
    <Dialog open={open} title={t.shortcuts} onClose={() => useUi.getState().open(null)}>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-6 gap-y-3">
        {rows.map(([keys, label]) => (
          <div key={label} className="contents">
            <dt className="flex gap-1">
              {keys.map((k) => (
                <kbd key={k} className="kbd">{k}</kbd>
              ))}
            </dt>
            <dd className="m-0 text-fg-2">{label}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}

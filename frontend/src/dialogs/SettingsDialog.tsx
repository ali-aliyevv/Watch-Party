import { useEffect, useState, type ReactNode } from "react";
import Dialog from "../components/Dialog";
import { useT } from "../i18n";
import { act } from "../lib/actions";
import type { Level, Settings } from "../lib/types";
import { useMe, useRoom } from "../store/room";
import { toast, useUi } from "../store/ui";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-line pt-5 first:border-0 first:pt-0">
      <h3 className="mb-4 text-md font-medium">{title}</h3>
      <div className="flex flex-col gap-4">{children}</div>
    </section>
  );
}

function Switch({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex items-start gap-3">
      <input type="checkbox" className="switch mt-0.5" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="block">{label}</span>
        {hint && <span className="hint mt-0.5 block">{hint}</span>}
      </span>
    </label>
  );
}

type Draft = Omit<Settings, "hasPassword">;

export default function SettingsDialog() {
  const t = useT();
  const open = useUi((s) => s.dialog === "settings");
  const close = () => useUi.getState().open(null);
  const settings = useRoom((s) => s.settings);
  const me = useMe();
  const isHost = me?.role === "host";
  const [d, setD] = useState<Draft | null>(null);
  const [password, setPassword] = useState("");
  const [removePw, setRemovePw] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !settings) return;
    const { hasPassword: _h, ...rest } = settings;
    setD(rest);
    setPassword("");
    setRemovePw(false);
    setConfirmClose(false);
    // a fresh copy each time the dialog opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!settings) return null;
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => (x ? { ...x, [k]: v } : x));
  const levels: [Level, string][] = [["everyone", t.everyone], ["cohosts", t.cohosts], ["host", t.hostOnly]];

  const save = async () => {
    if (!d) return;
    const patch: Record<string, unknown> = {};
    (Object.keys(d) as (keyof Draft)[]).forEach((k) => {
      if (k === "perms") return;
      if (JSON.stringify(d[k]) !== JSON.stringify(settings[k])) patch[k] = d[k];
    });
    if (isHost && JSON.stringify(d.perms) !== JSON.stringify(settings.perms)) patch.perms = d.perms;
    if (typeof patch.name === "string" && !patch.name.trim()) delete patch.name;
    if (password.trim()) patch.password = password.trim();
    else if (removePw) patch.password = null;
    if (Object.keys(patch).length === 0) return close();
    setBusy(true);
    const ok = await act("room:settings", patch);
    setBusy(false);
    if (ok) {
      toast(t.saved);
      close();
    }
  };

  return (
    <Dialog
      open={open}
      title={t.roomSettings}
      onClose={close}
      wide
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={close}>{t.cancel}</button>
          <button type="button" className="btn btn-light" disabled={busy} onClick={() => void save()}>{t.save}</button>
        </>
      }
    >
      {d && (
        <div className="flex flex-col gap-6">
          <Section title={t.general}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="set-name">{t.roomNameLabel}</label>
                <input id="set-name" className="field" value={d.name} maxLength={60} placeholder={t.untitledRoom} onChange={(e) => set("name", e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="set-max">{t.maxMembers}</label>
                <input id="set-max" className="field tnum" type="number" min={2} max={100} value={d.maxMembers} onChange={(e) => set("maxMembers", Math.max(2, Math.min(100, Number(e.target.value) || 2)))} />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="set-desc">{t.description}</label>
              <textarea id="set-desc" className="field" rows={2} maxLength={280} value={d.description} placeholder={t.descriptionPlaceholder} onChange={(e) => set("description", e.target.value)} />
            </div>
            <fieldset>
              <legend className="label">{t.visibility}</legend>
              <div className="flex flex-col gap-2">
                {(["public", "unlisted"] as const).map((v) => (
                  <label key={v} className="flex items-center gap-3">
                    <input type="radio" name="vis" className="accent-[var(--color-accent)]" checked={d.visibility === v} onChange={() => set("visibility", v)} />
                    {v === "public" ? t.visPublic : t.visUnlisted}
                  </label>
                ))}
              </div>
            </fieldset>
            <div>
              <label className="label" htmlFor="set-pw">{settings.hasPassword && !removePw ? t.passwordIsSet : t.password}</label>
              <div className="flex gap-2">
                <input id="set-pw" className="field" type="password" autoComplete="new-password" value={password} maxLength={128} placeholder={t.newPassword} onChange={(e) => setPassword(e.target.value)} />
                {settings.hasPassword && (
                  <button type="button" className="btn btn-raised" aria-pressed={removePw} onClick={() => setRemovePw((v) => !v)}>
                    {t.removePassword}
                  </button>
                )}
              </div>
            </div>
            <Switch label={t.lockRoom} checked={d.locked} onChange={(v) => set("locked", v)} />
          </Section>

          <Section title={t.permissions}>
            {!isHost && <p className="hint -mt-2">{t.onlyHostPerms}</p>}
            {([["playback", t.permPlayback], ["queue", t.permQueue], ["chat", t.permChat]] as const).map(([k, label]) => (
              <div key={k} className="grid items-center gap-2 sm:grid-cols-[minmax(0,1fr)_220px]">
                <label htmlFor={`perm-${k}`}>{label}</label>
                <select id={`perm-${k}`} className="field" disabled={!isHost} value={d.perms[k]} onChange={(e) => set("perms", { ...d.perms, [k]: e.target.value as Level })}>
                  {levels.map(([v, l]) => (
                    <option key={v} value={v}>{l}</option>
                  ))}
                </select>
              </div>
            ))}
          </Section>

          <Section title={t.playbackSection}>
            <Switch label={t.waitForAll} hint={t.waitForAllHint} checked={d.waitForAll} onChange={(v) => set("waitForAll", v)} />
            <Switch label={t.autoplay} checked={d.autoplay} onChange={(v) => set("autoplay", v)} />
            <Switch label={t.voteSort} checked={d.voteSort} onChange={(v) => set("voteSort", v)} />
            <Switch label={t.reactionsToggle} checked={d.reactions} onChange={(v) => set("reactions", v)} />
            <div className="grid items-center gap-2 sm:grid-cols-[minmax(0,1fr)_220px]">
              <label htmlFor="set-slow">{t.slowMode}</label>
              <select id="set-slow" className="field" value={d.slowMode} onChange={(e) => set("slowMode", Number(e.target.value))}>
                {[0, 5, 10, 30, 60].map((s) => (
                  <option key={s} value={s}>{s === 0 ? t.off : t.seconds(s)}</option>
                ))}
              </select>
            </div>
          </Section>

          <Section title={t.danger}>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-raised" onClick={async () => (await act("room:unbanAll")) && toast(t.saved)}>
                {t.unbanAll}
              </button>
              {isHost && !confirmClose && (
                <button type="button" className="btn btn-raised btn-danger" onClick={() => setConfirmClose(true)}>
                  {t.closeRoom}
                </button>
              )}
            </div>
            {confirmClose && (
              <div className="rounded-md border border-danger/40 p-4">
                <p>{t.closeRoomConfirm}</p>
                <div className="mt-3 flex gap-2">
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmClose(false)}>{t.cancel}</button>
                  <button type="button" className="btn btn-sm btn-raised btn-danger" onClick={() => void act("room:close")}>{t.closeRoom}</button>
                </div>
              </div>
            )}
          </Section>
        </div>
      )}
    </Dialog>
  );
}

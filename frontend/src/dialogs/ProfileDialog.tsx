import { useEffect, useState } from "react";
import Dialog from "../components/Dialog";
import Seat from "../components/Seat";
import { DICTS, useT } from "../i18n";
import { act } from "../lib/actions";
import { askNotifications } from "../lib/notify";
import { HUES, LANGS, useProfile, type Lang } from "../store/profile";
import { useRoom } from "../store/room";
import { toast, useUi } from "../store/ui";

export function HuePicker({ name, hue, onChange }: { name: string; hue: number; onChange: (h: number) => void }) {
  const t = useT();
  return (
    <fieldset>
      <legend className="label">{t.seatColor}</legend>
      <div className="grid w-fit grid-cols-5 gap-2">
        {HUES.map((h) => (
          <label key={h} className="hue-option">
            <input type="radio" name="hue" className="visually-hidden" checked={hue === h} onChange={() => onChange(h)} />
            <Seat name={name || "?"} hue={h} size={28} />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export default function ProfileDialog() {
  const t = useT();
  const open = useUi((s) => s.dialog === "profile");
  const close = () => useUi.getState().open(null);
  const profile = useProfile();
  const inRoom = useRoom((s) => s.status === "joined");
  const [name, setName] = useState(profile.name);
  const [hue, setHue] = useState(profile.hue);
  const [lang, setLang] = useState<Lang>(profile.lang);
  const [notify, setNotify] = useState(profile.prefs.notify);

  useEffect(() => {
    if (!open) return;
    const p = useProfile.getState();
    setName(p.name);
    setHue(p.hue);
    setLang(p.lang);
    setNotify(p.prefs.notify);
  }, [open]);

  const save = async () => {
    const n = name.trim().slice(0, 32);
    if (!n) return;
    useProfile.getState().setProfile({ name: n, hue, lang });
    useProfile.getState().setPrefs({ notify });
    if (inRoom) await act("profile:update", { name: n, hue });
    close();
  };

  return (
    <Dialog
      open={open}
      title={t.profile}
      onClose={close}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={close}>{t.cancel}</button>
          <button type="button" className="btn btn-light" disabled={!name.trim()} onClick={() => void save()}>{t.save}</button>
        </>
      }
    >
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div>
          <label className="label" htmlFor="profile-name">{t.yourName}</label>
          <input id="profile-name" className="field" value={name} maxLength={32} onChange={(e) => setName(e.target.value)} placeholder={t.namePlaceholder} autoComplete="nickname" />
        </div>
        <HuePicker name={name} hue={hue} onChange={setHue} />
        <div>
          <label className="label" htmlFor="profile-lang">{t.language}</label>
          <select id="profile-lang" className="field" value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
            {LANGS.map((l) => (
              <option key={l} value={l} lang={l}>{DICTS[l].langName}</option>
            ))}
          </select>
        </div>
        <label className="flex items-center gap-3">
          <input
            type="checkbox"
            className="switch"
            checked={notify}
            onChange={async (e) => {
              if (!e.target.checked) return setNotify(false);
              const ok = await askNotifications();
              if (!ok) toast(t.notificationsBlocked, "error");
              setNotify(ok);
            }}
          />
          <span>{t.notifications}</span>
        </label>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

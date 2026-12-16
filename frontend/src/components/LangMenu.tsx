import { Check, Languages } from "lucide-react";
import { DICTS, useT } from "../i18n";
import { LANGS, useProfile } from "../store/profile";
import Menu from "./Menu";

export default function LangMenu({ compact = false }: { compact?: boolean }) {
  const t = useT();
  const lang = useProfile((s) => s.lang);
  const setProfile = useProfile((s) => s.setProfile);
  return (
    <Menu
      label={t.language}
      trigger={(p) => (
        <button type="button" {...p} className={`btn btn-ghost ${compact ? "btn-icon" : "btn-sm"}`} aria-label={t.language} title={t.language}>
          <Languages size={18} strokeWidth={1.5} />
          {!compact && <span className="uppercase">{lang}</span>}
        </button>
      )}
    >
      {(close) =>
        LANGS.map((l) => (
          <button
            key={l}
            type="button"
            role="menuitemradio"
            aria-checked={l === lang}
            lang={l}
            className="menu-item"
            onClick={() => {
              setProfile({ lang: l });
              close();
            }}
          >
            <span className="flex-1">{DICTS[l].langName}</span>
            {l === lang && <Check size={16} strokeWidth={1.5} />}
          </button>
        ))
      }
    </Menu>
  );
}

import { ArrowLeft, Check, Copy, Download, Globe, Info, Puzzle } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import LangMenu from "../components/LangMenu";
import Logo from "../components/Logo";
import Reveal from "../components/Reveal";
import { SyncArt } from "../components/SyncArt";
import { useT } from "../i18n";
import { useExt } from "../lib/extension";

const ZIP = "/watchparty-extension.zip";
const EXT_PAGE = "chrome://extensions";

/** "1.2.0" is newer than "1.10.0"? No: parts compare as numbers. */
const newer = (a: string, b: string) => {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d > 0;
  }
  return false;
};

/** How to get Netflix and other sites into a room: download, install, and what happens after. */
export default function Extension() {
  const t = useT();
  const installed = useExt((s) => s.installed);
  const checked = useExt((s) => s.checked);
  const version = useExt((s) => s.version);
  // the build writes what the download holds, so an older installed copy can be spotted
  const [latest, setLatest] = useState<{ version: string; size: number } | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/watchparty-extension.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => live && j && typeof j.version === "string" && setLatest(j))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  const outdated = installed && !!version && !!latest && newer(latest.version, version);

  useEffect(() => {
    document.title = `${t.extNav} – WatchParty`;
    return () => {
      document.title = "WatchParty";
    };
  }, [t]);

  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex h-16 max-w-[1200px] items-center gap-3 px-5 sm:px-8">
        <Logo />
        <div className="ml-auto flex items-center gap-1">
          <Link to="/" className="btn btn-ghost btn-sm">
            <ArrowLeft size={16} strokeWidth={1.5} />
            <span className="hidden sm:inline">{t.toLobby}</span>
          </Link>
          <LangMenu />
        </div>
      </header>

      <main>
        <section className="mx-auto grid max-w-[1200px] items-center gap-12 px-5 pt-6 pb-16 sm:px-8 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:gap-16 lg:pt-14 lg:pb-24">
          <div className="rise">
            <span className="chip chip-accent">
              <Puzzle size={14} strokeWidth={1.5} />
              Chrome · Edge · Brave · Opera
            </span>
            <h1 className="display mt-5 text-4xl leading-[1.06] sm:text-5xl">{t.extPageTitle}</h1>
            <p className="mt-5 max-w-[500px] text-lg text-fg-2">{t.extPageLead}</p>
            <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-3">
              <a href={ZIP} download className="btn btn-light btn-lg">
                <Download size={18} strokeWidth={1.75} />
                {t.extDownload}
              </a>
              <span className="tnum text-sm text-fg-3">
                ZIP{latest ? ` · v${latest.version} · ${Math.max(1, Math.round(latest.size / 1024))} KB` : ""}
              </span>
            </div>
            <p className="mt-5 flex items-center gap-2.5 text-sm" aria-live="polite">
              <span className={`status-dot ${outdated ? "status-dot-new" : installed ? "status-dot-ok" : ""}`} aria-hidden="true" />
              <span className={installed ? "text-fg" : "text-fg-2"}>
                {outdated && latest
                  ? t.extOutdated(version ?? "", latest.version)
                  : installed
                    ? t.extInstalled(version ?? "")
                    : checked
                      ? t.extNotDetected
                      : t.loading}
              </span>
            </p>
          </div>
          <div className="hall rise" style={{ animationDelay: "80ms" }}>
            <div className="spill spill-lit" aria-hidden="true" />
            <div className="flex justify-center py-8 sm:py-14">
              <SyncArt large />
            </div>
          </div>
        </section>

        <section className="border-t border-line">
          <div className="mx-auto grid max-w-[1200px] gap-10 px-5 py-16 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16 lg:py-20">
            <Reveal>
              <h2 className="display text-3xl">{t.extStepsTitle}</h2>
              <p className="mt-4 max-w-[440px] text-fg-2">{t.extStepsNote}</p>
            </Reveal>
            <Reveal delay={0.06}>
              <ol className="steps">
                <li>
                  <div>
                    <p>{t.extStep1}</p>
                    <a href={ZIP} download className="btn btn-raised btn-sm mt-3">
                      <Download size={14} strokeWidth={1.75} />
                      {t.extDownload}
                    </a>
                  </div>
                </li>
                <li>
                  <div>
                    <p>{t.extStep2}</p>
                    <CopyCode text={EXT_PAGE} />
                  </div>
                </li>
                <li>
                  <p>{t.extStep3}</p>
                </li>
                <li>
                  <p>{t.extStep4}</p>
                </li>
                <li>
                  <p>{t.extStep5}</p>
                </li>
              </ol>
            </Reveal>
          </div>
        </section>

        <section className="border-t border-line">
          <div className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8 lg:py-20">
            <Reveal>
              <h2 className="display text-3xl">{t.extHowTitle}</h2>
              <ol className="mt-8 grid gap-x-10 gap-y-8 md:grid-cols-3">
                {[t.extHow1, t.extHow2, t.extHow3].map((text, i) => (
                  <li key={i} className="border-t border-line pt-5">
                    <span className="programme-num">{String(i + 1).padStart(2, "0")}</span>
                    <p className="mt-3">{text}</p>
                  </li>
                ))}
              </ol>
            </Reveal>
          </div>
        </section>

        <section className="border-t border-line">
          <div className="mx-auto grid max-w-[1200px] gap-12 px-5 py-16 sm:px-8 lg:grid-cols-2 lg:gap-16 lg:py-20">
            <Reveal>
              <h2 className="display text-2xl">{t.extOtherTitle}</h2>
              <p className="mt-4 flex gap-3 text-fg-2">
                <Globe size={18} strokeWidth={1.5} className="mt-0.5 shrink-0 text-accent" />
                <span>{t.extOther}</span>
              </p>
            </Reveal>
            <Reveal delay={0.06}>
              <h2 className="display text-2xl">{t.extNotesTitle}</h2>
              <ul className="mt-4 flex flex-col gap-4">
                {[t.extNote1, t.extNote2, t.extNote3, t.extNote4].map((text) => (
                  <li key={text} className="flex gap-3 text-fg-2">
                    <Info size={17} strokeWidth={1.5} className="mt-0.5 shrink-0 text-fg-3" />
                    <span>{text}</span>
                  </li>
                ))}
              </ul>
            </Reveal>
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-4 px-5 py-8 sm:px-8">
          <Logo />
          <p className="text-sm text-fg-3">{t.footer}</p>
          <div className="ml-auto">
            <LangMenu />
          </div>
        </div>
      </footer>
    </div>
  );
}

/** Browsers do not let a page link to their settings: the address is copied instead. */
function CopyCode({ text }: { text: string }) {
  const t = useT();
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const id = setTimeout(() => setDone(false), 1800);
    return () => clearTimeout(id);
  }, [done]);
  return (
    <div className="mt-3 flex">
      <span className="code-chip">
        <span className="select-all">{text}</span>
        <button
          type="button"
          className="btn btn-ghost btn-sm btn-icon"
          aria-label={done ? t.copied : t.copy}
          title={done ? t.copied : t.copy}
          onClick={() => void navigator.clipboard?.writeText(text).then(() => setDone(true), () => {})}
        >
          {done ? <Check size={15} strokeWidth={1.75} className="text-ok" /> : <Copy size={15} strokeWidth={1.5} />}
        </button>
      </span>
    </div>
  );
}

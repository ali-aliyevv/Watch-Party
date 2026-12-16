import { Link } from "react-router";
import { LogoMark } from "./Icon";

export default function Logo({ to = "/", compact = false }: { to?: string; compact?: boolean }) {
  return (
    <Link to={to} className="flex shrink-0 items-center gap-2 rounded-md text-md font-semibold text-fg" aria-label="WatchParty">
      <LogoMark size={22} />
      {!compact && <span>WatchParty</span>}
    </Link>
  );
}

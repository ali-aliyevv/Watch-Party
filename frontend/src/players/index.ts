import type { MediaKind } from "../lib/types";
import { html5, screen } from "./html5";
import { remote } from "./remote";
import { soundcloud } from "./soundcloud";
import { twitch } from "./twitch";
import type { AdapterFactory } from "./types";
import { vimeo } from "./vimeo";
import { youtube } from "./youtube";

export const FACTORIES: Record<MediaKind, AdapterFactory> = {
  youtube,
  vimeo,
  twitch,
  soundcloud,
  file: html5,
  local: html5,
  screen,
  netflix: remote,
  web: remote,
};

export type { Adapter, AdapterEvent, AdapterState } from "./types";

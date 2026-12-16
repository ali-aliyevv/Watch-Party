import { create } from "zustand";
import { getT } from "../i18n";
import { api, request } from "../lib/socket";
import { Mesh } from "../rtc/mesh";
import { onSpeaking, unwatch, watchStream } from "../rtc/vad";
import { useRoom } from "./room";
import { toast } from "./ui";

interface RtcState {
  ready: boolean;
  mic: boolean;
  cam: boolean;
  screen: boolean;
  deafened: boolean;
  /** member id → stream id → stream */
  remote: Record<string, Record<string, MediaStream>>;
  speaking: Record<string, boolean>;
  version: number;
}

export const useRtc = create<RtcState>()(() => ({
  ready: false,
  mic: false,
  cam: false,
  screen: false,
  deafened: false,
  remote: {},
  speaking: {},
  version: 0,
}));

let mesh: Mesh | null = null;
let ice: RTCIceServer[] | null = null;

const memberIds = () => {
  const { members, me } = useRoom.getState();
  return Object.values(members).filter((m) => m.online && m.id !== me).map((m) => m.id);
};
const secure = () => window.isSecureContext && !!navigator.mediaDevices;

export const localUserStream = () => mesh?.userStream ?? null;
export const localScreenStream = () => mesh?.screenStream ?? null;

function publish() {
  if (!mesh) return;
  const s = useRtc.getState();
  void request("rtc:state", {
    mic: s.mic,
    cam: s.cam,
    screen: s.screen,
    userStream: mesh.userStream.id,
    screenStream: mesh.screenStream?.id ?? null,
  }).catch(() => {});
}

export async function initRtc(selfId: string) {
  if (!ice) {
    ice = await api<{ iceServers: RTCIceServer[] }>("/api/config")
      .then((c) => c.iceServers)
      .catch(() => [{ urls: "stun:stun.l.google.com:19302" }]);
  }
  mesh?.destroy();
  mesh = new Mesh({
    onStream: (peerId, stream) => {
      useRtc.setState((s) => ({
        remote: { ...s.remote, [peerId]: { ...s.remote[peerId], [stream.id]: stream } },
        version: s.version + 1,
      }));
      const member = useRoom.getState().members[peerId];
      if (stream.getAudioTracks().length && stream.id !== member?.rtc.screenStream) watchStream(peerId, stream);
    },
    onPeerClosed: (peerId) => {
      unwatch(peerId);
      useRtc.setState((s) => {
        const remote = { ...s.remote };
        delete remote[peerId];
        const speaking = { ...s.speaking };
        delete speaking[peerId];
        return { remote, speaking, version: s.version + 1 };
      });
    },
  });
  mesh.init(selfId, ice);
  onSpeaking((id, on) => useRtc.setState((s) => ({ speaking: { ...s.speaking, [id]: on } })));
  useRtc.setState({ ready: true, mic: false, cam: false, screen: false });
}

export function destroyRtc() {
  mesh?.destroy();
  mesh = null;
  unwatch("me");
  useRtc.setState({ ready: false, mic: false, cam: false, screen: false, remote: {}, speaking: {} });
}

/** New people in the room get our tracks; people who left lose their connection. */
export function syncPeers() {
  if (!mesh) return;
  const ids = memberIds();
  mesh.prune(new Set(ids));
  mesh.connect(ids);
}

export async function setMic(on: boolean) {
  if (!mesh) return;
  if (on && !secure()) return toast(getT().secureNeeded, "error");
  if (!on) {
    mesh.userStream.getAudioTracks().forEach((t) => t.stop());
    mesh.setTrack("mic", null, memberIds());
    unwatch("me");
    useRtc.setState({ mic: false });
    return publish();
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const track = stream.getAudioTracks()[0];
    mesh.setTrack("mic", track, memberIds());
    watchStream("me", stream);
    useRtc.setState({ mic: true });
    publish();
  } catch {
    toast(getT().micDenied, "error");
  }
}

export async function setCam(on: boolean) {
  if (!mesh) return;
  if (on && !secure()) return toast(getT().secureNeeded, "error");
  if (!on) {
    mesh.userStream.getVideoTracks().forEach((t) => t.stop());
    mesh.setTrack("cam", null, memberIds());
    useRtc.setState((s) => ({ cam: false, version: s.version + 1 }));
    return publish();
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 320 }, height: { ideal: 320 }, frameRate: { ideal: 20 } } });
    mesh.setTrack("cam", stream.getVideoTracks()[0], memberIds());
    useRtc.setState((s) => ({ cam: true, version: s.version + 1 }));
    publish();
  } catch {
    toast(getT().camDenied, "error");
  }
}

export async function startScreen() {
  if (!mesh) return;
  if (!secure() || !navigator.mediaDevices.getDisplayMedia) return toast(getT().secureNeeded, "error");
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30 } }, audio: true });
  } catch {
    return;
  }
  const video = stream.getVideoTracks()[0];
  const audio = stream.getAudioTracks()[0] ?? null;
  video.contentHint = "detail";
  video.onended = () => void stopScreen();
  mesh.setTrack("screenVideo", video, memberIds());
  mesh.setTrack("screenAudio", audio, memberIds());
  useRtc.setState((s) => ({ screen: true, version: s.version + 1 }));
  publish();
  try {
    await request("screen:start");
  } catch (err) {
    toast(getT().screenFailed, "error");
    void stopScreen(false);
    throw err;
  }
}

/** Stops capturing; tells the room unless the room already moved on. */
export async function stopScreen(tellRoom = true) {
  if (!mesh || !useRtc.getState().screen) return;
  mesh.screenStream?.getTracks().forEach((t) => t.stop());
  mesh.setTrack("screenVideo", null, memberIds());
  mesh.setTrack("screenAudio", null, memberIds());
  useRtc.setState((s) => ({ screen: false, version: s.version + 1 }));
  publish();
  if (tellRoom) await request("screen:stop").catch(() => {});
}

export function setDeafened(on: boolean) {
  useRtc.setState({ deafened: on });
}

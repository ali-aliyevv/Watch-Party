import { useEffect, useRef } from "react";
import { clamp } from "../lib/format";
import { useProfile } from "../store/profile";
import { useRoom } from "../store/room";
import { useRtc } from "../store/rtc";

/** Friends' voices: one hidden audio element per person, at the volume you chose for them. */
export default function RemoteAudio() {
  const remote = useRtc((s) => s.remote);
  const deafened = useRtc((s) => s.deafened);
  const members = useRoom((s) => s.members);
  const personVolume = useProfile((s) => s.prefs.personVolume);
  return (
    <>
      {Object.entries(remote).map(([id, streams]) => {
        const m = members[id];
        const stream = m?.rtc.userStream ? streams[m.rtc.userStream] : undefined;
        if (!m?.online || !stream || !stream.getAudioTracks().length) return null;
        return <PeerAudio key={`${id}:${stream.id}`} stream={stream} volume={personVolume[id] ?? 1} muted={deafened} />;
      })}
    </>
  );
}

function PeerAudio({ stream, volume, muted }: { stream: MediaStream; volume: number; muted: boolean }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const a = ref.current;
    if (!a) return;
    a.srcObject = stream;
    void a.play().catch(() => {});
    return () => {
      a.srcObject = null;
    };
  }, [stream]);
  useEffect(() => {
    const a = ref.current;
    if (!a) return;
    a.volume = clamp(volume, 0, 1);
    a.muted = muted;
  }, [volume, muted]);
  return <audio ref={ref} autoPlay hidden />;
}

import { useEffect, useRef } from "react";
import { seatStyle } from "../lib/format";

interface Props {
  name: string;
  hue: number;
  size?: number;
  stream?: MediaStream | null;
  mirror?: boolean;
  className?: string;
}

/** A person, drawn as the back of a cinema seat with their initial or their camera. */
export default function Seat({ name, hue, size = 32, stream, mirror, className = "" }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (video.current && stream) {
      video.current.srcObject = stream;
      void video.current.play().catch(() => {});
    }
  }, [stream]);
  const initial = [...name.trim()][0]?.toLocaleUpperCase() ?? "?";
  return (
    <span className={`seat ${className}`} style={{ ...seatStyle(hue), "--size": `${size}px` } as React.CSSProperties} aria-hidden="true">
      {initial}
      {stream && <video ref={video} muted playsInline autoPlay style={mirror ? { transform: "scaleX(-1)" } : undefined} />}
    </span>
  );
}

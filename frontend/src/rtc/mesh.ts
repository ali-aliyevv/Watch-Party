import { socket } from "../lib/socket";

type Signal = { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit | null };
type Slot = "mic" | "cam" | "screenVideo" | "screenAudio";

interface Peer {
  id: string;
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  senders: Partial<Record<Slot, RTCRtpSender>>;
}

export interface MeshEvents {
  onStream: (peerId: string, stream: MediaStream) => void;
  onPeerClosed: (peerId: string) => void;
}

/**
 * A full mesh of peer connections using the "perfect negotiation" pattern.
 * Connections open lazily: when this side has something to send, or the other side offers.
 * Tracks are swapped with replaceTrack, so turning a camera off and on needs no renegotiation.
 */
export class Mesh {
  private peers = new Map<string, Peer>();
  private selfId = "";
  private ice: RTCIceServer[] = [];
  private tracks: Partial<Record<Slot, MediaStreamTrack | null>> = {};
  readonly userStream = new MediaStream();
  screenStream: MediaStream | null = null;

  constructor(private events: MeshEvents) {
    socket.on("rtc:signal", this.onSignal);
    socket.on("rtc:left", this.onLeft);
  }

  init(selfId: string, ice: RTCIceServer[]) {
    this.selfId = selfId;
    this.ice = ice;
  }

  get sending() {
    return Object.values(this.tracks).some(Boolean);
  }

  private streamFor(slot: Slot): MediaStream {
    if (slot === "screenVideo" || slot === "screenAudio") {
      this.screenStream ??= new MediaStream();
      return this.screenStream;
    }
    return this.userStream;
  }

  private send(to: string, data: Signal) {
    socket.emit("rtc:signal", { to, data });
  }

  private ensure(id: string): Peer {
    let peer = this.peers.get(id);
    if (peer) return peer;
    const pc = new RTCPeerConnection({ iceServers: this.ice });
    peer = { id, pc, polite: this.selfId > id, makingOffer: false, ignoreOffer: false, senders: {} };
    this.peers.set(id, peer);
    const p = peer;

    pc.onnegotiationneeded = async () => {
      try {
        p.makingOffer = true;
        await pc.setLocalDescription();
        this.send(id, { description: pc.localDescription!.toJSON() });
      } catch (err) {
        console.warn("negotiation", err);
      } finally {
        p.makingOffer = false;
      }
    };
    pc.onicecandidate = ({ candidate }) => this.send(id, { candidate: candidate?.toJSON() ?? null });
    pc.ontrack = ({ streams, track }) => {
      const stream = streams[0] ?? new MediaStream([track]);
      this.events.onStream(id, stream);
      stream.onremovetrack = () => this.events.onStream(id, stream);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") pc.restartIce();
    };

    for (const slot of Object.keys(this.tracks) as Slot[]) {
      const track = this.tracks[slot];
      if (track) p.senders[slot] = pc.addTrack(track, this.streamFor(slot));
    }
    return peer;
  }

  private onSignal = async ({ from, data }: { from: string; data: Signal }) => {
    const peer = this.ensure(from);
    const { pc } = peer;
    try {
      if (data.description) {
        const collision = data.description.type === "offer" && (peer.makingOffer || pc.signalingState !== "stable");
        peer.ignoreOffer = !peer.polite && collision;
        if (peer.ignoreOffer) return;
        await pc.setRemoteDescription(data.description);
        if (data.description.type === "offer") {
          await pc.setLocalDescription();
          this.send(from, { description: pc.localDescription!.toJSON() });
        }
      } else if (data.candidate !== undefined) {
        try {
          await pc.addIceCandidate(data.candidate ?? undefined);
        } catch (err) {
          if (!peer.ignoreOffer) throw err;
        }
      }
    } catch (err) {
      console.warn("signal", err);
    }
  };

  private onLeft = (id: string) => this.close(id);

  /** Opens connections to everyone listed, when there is something to send. */
  connect(ids: string[]) {
    if (!this.sending) return;
    for (const id of ids) if (id !== this.selfId) this.ensure(id);
  }

  setTrack(slot: Slot, track: MediaStreamTrack | null, peerIds: string[]) {
    const prev = this.tracks[slot];
    const stream = this.streamFor(slot);
    if (prev) stream.removeTrack(prev);
    if (track) stream.addTrack(track);
    this.tracks[slot] = track;
    for (const peer of this.peers.values()) {
      const sender = peer.senders[slot];
      if (sender) void sender.replaceTrack(track).catch(() => {});
      else if (track) peer.senders[slot] = peer.pc.addTrack(track, stream);
    }
    if (track) this.connect(peerIds);
  }

  close(id: string) {
    const peer = this.peers.get(id);
    if (!peer) return;
    peer.pc.close();
    this.peers.delete(id);
    this.events.onPeerClosed(id);
  }

  /** Drops connections to people who are no longer in the room. */
  prune(ids: Set<string>) {
    for (const id of [...this.peers.keys()]) if (!ids.has(id)) this.close(id);
  }

  destroy() {
    socket.off("rtc:signal", this.onSignal);
    socket.off("rtc:left", this.onLeft);
    for (const id of [...this.peers.keys()]) this.close(id);
    for (const t of Object.values(this.tracks)) t?.stop();
    this.tracks = {};
  }
}

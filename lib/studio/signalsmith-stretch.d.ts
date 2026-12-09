// signalsmith-stretch ships no types; only what lib/studio/stretch.ts uses.
declare module "signalsmith-stretch" {
  interface StretchSchedule {
    active?: boolean;
    input?: number;
    output?: number;
    rate?: number;
    semitones?: number;
    formantCompensation?: boolean;
    formantBaseHz?: number;
  }
  interface StretchNode extends AudioNode {
    addBuffers(channels: Float32Array[]): Promise<number>;
    schedule(change: StretchSchedule): void;
  }
  export default function SignalsmithStretch(context: BaseAudioContext, options?: AudioWorkletNodeOptions): Promise<StretchNode>;
}

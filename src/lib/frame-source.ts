export interface FrameRgba {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

export interface FrameSource {
  readonly width: number;
  readonly height: number;
  readonly duration: number;
  readFrameRgba(
    timeSeconds: number,
    width: number,
    height: number,
  ): Promise<FrameRgba>;
  close?(): void;
}

export interface StitchedFrame {
  readonly data: Uint8Array;
  readonly width: number;
  readonly height: number;
}

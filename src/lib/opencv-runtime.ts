import cvReadyPromise from "@techstark/opencv-js";
import type cv from "@techstark/opencv-js";

export type Cv = typeof cv;

export async function loadOpenCVRuntime(): Promise<Cv> {
  const ready = await cvReadyPromise;
  return ready as Cv;
}

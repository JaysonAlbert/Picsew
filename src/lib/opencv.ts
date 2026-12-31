import type cv from "@techstark/opencv-js";
import { initWorkerOpenCV } from "./picsew-worker-client";

type Cv = typeof cv;

export async function getOpenCV(): Promise<Cv> {
  if (typeof Worker === "undefined") {
    throw new Error("Web Workers are required to initialize OpenCV.");
  }
  await initWorkerOpenCV();
  return undefined as unknown as Cv;
}

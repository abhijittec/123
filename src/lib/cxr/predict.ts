import rawModel from "./model.json";

export type ClassName = "normal" | "pneumonia";

type LogRegModel = {
  kind: "logreg";
  labels: ["normal", "pneumonia"];
  threshold: number;
  weights: number[];
  bias: number;
  input: { height: number; width: number; channels: number; scale: number };
};

const model = rawModel as unknown as LogRegModel;

const WIDTH = 28;
const HEIGHT = 28;
const PIXELS = WIDTH * HEIGHT;
const PATCH = 4;

export type Prediction = {
  probability: number;
  predicted: ClassName;
  confidence: number;
  heatmap: number[];
};

function sigmoid(z: number): number {
  if (z >= 0) {
    const e = Math.exp(-z);
    return 1 / (1 + e);
  }
  const e = Math.exp(z);
  return e / (1 + e);
}

/** P(pneumonia) from 784 grayscale pixels scaled to 0–1. Labels are not an input. */
export function pneumoniaProbability(pixels: ArrayLike<number>): number {
  if (pixels.length !== PIXELS) {
    throw new Error("Model input must be 28×28 grayscale.");
  }
  if (model.kind !== "logreg" || model.weights.length !== PIXELS) {
    throw new Error("Unsupported model file.");
  }
  let logit = model.bias;
  for (let i = 0; i < PIXELS; i++) {
    logit += model.weights[i] * pixels[i];
  }
  return sigmoid(logit);
}

function classProbability(probability: number, predicted: ClassName): number {
  return predicted === "pneumonia" ? probability : 1 - probability;
}

function occlusionHeatmap(pixels: ArrayLike<number>, predicted: ClassName): number[] {
  let sum = 0;
  for (let i = 0; i < PIXELS; i++) sum += pixels[i];
  const mean = sum / PIXELS;
  const base = classProbability(pneumoniaProbability(pixels), predicted);
  const heat = new Array<number>(PIXELS).fill(0);
  const work = new Array<number>(PIXELS);

  for (let y = 0; y < HEIGHT; y += PATCH) {
    for (let x = 0; x < WIDTH; x += PATCH) {
      for (let i = 0; i < PIXELS; i++) work[i] = pixels[i];
      for (let dy = 0; dy < PATCH; dy++) {
        for (let dx = 0; dx < PATCH; dx++) {
          work[(y + dy) * WIDTH + (x + dx)] = mean;
        }
      }
      const dropped = base - classProbability(pneumoniaProbability(work), predicted);
      const influence = dropped > 0 ? dropped : 0;
      for (let dy = 0; dy < PATCH; dy++) {
        for (let dx = 0; dx < PATCH; dx++) {
          heat[(y + dy) * WIDTH + (x + dx)] = influence;
        }
      }
    }
  }

  let max = 0;
  for (let i = 0; i < PIXELS; i++) if (heat[i] > max) max = heat[i];
  if (max > 1e-8) {
    for (let i = 0; i < PIXELS; i++) heat[i] /= max;
  }
  return heat;
}

export function predictPixels(pixels: ArrayLike<number>): Prediction {
  const probability = pneumoniaProbability(pixels);
  const predicted: ClassName = probability >= model.threshold ? "pneumonia" : "normal";
  return {
    probability,
    predicted,
    confidence: classProbability(probability, predicted),
    heatmap: occlusionHeatmap(pixels, predicted),
  };
}

export function confidenceBand(confidence: number): "low" | "moderate" | "high" {
  if (confidence >= 0.8) return "high";
  if (confidence >= 0.6) return "moderate";
  return "low";
}

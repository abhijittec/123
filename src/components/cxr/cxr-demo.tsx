"use client";

import NextImage from "next/image";
import { useLayoutEffect, useRef, useState } from "react";
import rawSamples from "@/lib/cxr/samples.json";
import {
  confidenceBand,
  predictPixels,
  type ClassName,
  type Prediction,
} from "@/lib/cxr/predict";

type DemoSample = {
  id: string;
  file: string;
  testIndex: number;
  groundTruth: ClassName;
  pixels: number[];
};

type View = Prediction & {
  pixels: number[];
  groundTruth: ClassName | null;
  sourceLabel: string;
};

const samples = (rawSamples.samples as DemoSample[]).map((sample) => {
  if (sample.groundTruth !== "normal" && sample.groundTruth !== "pneumonia") {
    throw new Error("Sample label is missing.");
  }
  if (sample.pixels.length !== 784) {
    throw new Error("Sample is not 28×28.");
  }
  return sample;
});

function formatPercent(value: number): string {
  const clamped = Math.min(1, Math.max(0, value));
  const rounded = (clamped * 100).toFixed(1);
  if (rounded === "100.0" && clamped < 1) return "99.9%";
  if (rounded === "0.0" && clamped > 0) return "0.1%";
  return `${rounded}%`;
}

function classLabel(name: ClassName): string {
  return name === "pneumonia" ? "Pneumonia" : "Normal";
}

function drawImage(
  canvas: HTMLCanvasElement,
  pixels: ArrayLike<number>,
  heatmap: number[] | null,
  scale = 8,
) {
  const off = document.createElement("canvas");
  off.width = 28;
  off.height = 28;
  const offCtx = off.getContext("2d");
  const ctx = canvas.getContext("2d");
  if (!offCtx || !ctx) return;

  const image = offCtx.createImageData(28, 28);
  for (let i = 0; i < 784; i++) {
    const gray = Math.max(0, Math.min(255, Math.round(pixels[i] * 255)));
    const heat = heatmap ? heatmap[i] : 0;
    const mix = heat * 0.72;
    image.data[i * 4] = Math.round(gray * (1 - mix) + 220 * mix);
    image.data[i * 4 + 1] = Math.round(gray * (1 - mix) + 48 * mix);
    image.data[i * 4 + 2] = Math.round(gray * (1 - mix) + 32 * mix);
    image.data[i * 4 + 3] = 255;
  }
  offCtx.putImageData(image, 0, 0);

  canvas.width = 28 * scale;
  canvas.height = 28 * scale;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
}

async function fileToPixels(file: File): Promise<number[]> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = document.createElement("img");
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read that image."));
      el.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = 28;
    canvas.height = 28;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not read that image.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, 28, 28);
    ctx.imageSmoothingEnabled = !(img.naturalWidth === 28 && img.naturalHeight === 28);
    ctx.drawImage(img, 0, 0, 28, 28);
    const data = ctx.getImageData(0, 0, 28, 28).data;
    const pixels = new Array<number>(784);
    for (let i = 0; i < 784; i++) {
      const r = data[i * 4];
      const g = data[i * 4 + 1];
      const b = data[i * 4 + 2];
      pixels[i] = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    }
    return pixels;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function CxrDemo() {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !view) return;
    drawImage(canvas, view.pixels, view.heatmap);
  }, [view]);

  function showSample(sample: DemoSample, index: number) {
    setError(null);
    setActiveId(sample.id);
    const prediction = predictPixels(sample.pixels);
    setView({
      ...prediction,
      pixels: sample.pixels,
      groundTruth: sample.groundTruth,
      sourceLabel: `Test sample ${index + 1}`,
    });
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const pixels = await fileToPixels(file);
      const prediction = predictPixels(pixels);
      setActiveId(null);
      setView({
        ...prediction,
        pixels,
        groundTruth: null,
        sourceLabel: "Uploaded image",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read that image.");
    }
  }

  const band = view ? confidenceBand(view.confidence) : null;

  return (
    <main className="min-h-dvh bg-slate-100 text-slate-900">
      <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
        <p
          role="note"
          className="rounded-lg border border-amber-700 bg-amber-100 px-4 py-3 text-base font-semibold text-amber-950"
        >
          Research demo. Not a medical device and not a diagnosis. Do not use
          this result for medical decisions.
        </p>

        <header className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Try an image</h1>
          <p className="text-sm text-slate-700">
            These images are 28×28 PneumoniaMNIST samples, not full-resolution
            clinical X-rays. The model sees only those grayscale pixels.
          </p>
        </header>

        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-medium text-slate-800">Test samples</h2>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {samples.map((sample, index) => {
              const selected = activeId === sample.id;
              return (
                <button
                  key={sample.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => showSample(sample, index)}
                  className={`flex flex-col items-center gap-1 rounded-md border px-2 py-2 text-xs ${
                    selected
                      ? "border-slate-900 bg-white"
                      : "border-slate-300 bg-white hover:border-slate-500"
                  }`}
                >
                  <NextImage
                    src={sample.file}
                    alt=""
                    width={56}
                    height={56}
                    unoptimized
                    className="h-14 w-14 bg-black [image-rendering:pixelated]"
                  />
                  Sample {index + 1}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="rounded-md border border-slate-400 bg-white px-3 py-2 text-sm font-medium hover:border-slate-600"
            >
              Upload a grayscale image
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                void onFile(file);
                event.target.value = "";
              }}
            />
            <p className="text-xs text-slate-600">
              Uploads are converted to grayscale and resized to 28×28. They
              have no ground truth here.
            </p>
          </div>
          {error ? (
            <p role="alert" className="text-sm text-red-800">
              {error}
            </p>
          ) : null}
        </section>

        <section
          aria-live="polite"
          className="rounded-lg border border-slate-300 bg-white p-4"
        >
          {view ? (
            <div className="flex flex-col gap-4 sm:flex-row">
              <figure className="flex flex-col gap-2">
                <canvas
                  ref={canvasRef}
                  aria-label={`${view.sourceLabel} with occlusion heatmap`}
                  className="h-auto w-56 max-w-full bg-black [image-rendering:pixelated]"
                />
                <figcaption className="max-w-56 text-xs text-slate-600">
                  Occlusion heatmap on {view.sourceLabel}. Brighter red marks
                  patches that raised the predicted class probability.
                </figcaption>
              </figure>
              <div className="flex min-w-0 flex-1 flex-col gap-3 text-sm">
                <p>
                  <span className="text-slate-600">Predicted class: </span>
                  <span className="text-lg font-semibold">
                    {classLabel(view.predicted)}
                  </span>
                </p>
                <p>
                  <span className="text-slate-600">Probability of pneumonia: </span>
                  <span className="font-medium">{formatPercent(view.probability)}</span>
                </p>
                <div>
                  <div className="mb-1 flex items-baseline justify-between gap-3">
                    <span className="text-slate-600">Model confidence</span>
                    <span className="font-medium">
                      {formatPercent(view.confidence)} · {band}
                    </span>
                  </div>
                  <div
                    role="meter"
                    aria-label="Model confidence"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(view.confidence * 100)}
                    className="h-2 overflow-hidden rounded-full bg-slate-200"
                  >
                    <div
                      className="h-full bg-slate-800"
                      style={{ width: `${Math.round(view.confidence * 100)}%` }}
                    />
                  </div>
                </div>
                <p className="rounded-md border border-slate-300 bg-slate-50 px-3 py-2">
                  <span className="font-semibold">Ground truth: </span>
                  {view.groundTruth ? (
                    <>
                      {classLabel(view.groundTruth)}
                      <span className="mt-1 block text-xs text-slate-600">
                        {view.predicted === view.groundTruth
                          ? "Prediction matches ground truth."
                          : "Prediction does not match ground truth."}
                      </span>
                    </>
                  ) : (
                    <span>None. Uploaded images are not labeled in this demo.</span>
                  )}
                </p>
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-600">
              Choose a test sample or upload an image. Ground truth for the
              test samples is shown after the prediction.
            </p>
          )}
        </section>
      </div>
    </main>
  );
}

import { type Canvas, loadImage } from "canvas";
import Konva from "konva";
import "konva/canvas-backend";
import { type EventAnnotation, Shape } from "../models/events/annotations";
import { logger as baseLogger } from "./logger";

const logger = baseLogger.child({ label: "ANNOTATE-IMAGE" });

export async function withImageFallback<T>(
  primaryUrl: string,
  secondaryUrl: string | undefined,
  build: (url: string) => Promise<T>,
): Promise<T> {
  try {
    return await build(primaryUrl);
  } catch (err) {
    if (!secondaryUrl) {
      throw err;
    }
    logger.warn("Primary image failed to load, falling back to secondary", { primaryUrl, err });
    return build(secondaryUrl);
  }
}

export async function buildAnnotatedImage(
  imageUrl: string,
  annotations: EventAnnotation[],
  stageWidth: number,
  stageHeight: number,
): Promise<Buffer> {
  if (stageWidth <= 0 || stageHeight <= 0) {
    throw new Error("`stageWidth` and `stageHeight` must be greater than 0");
  }

  const image = await loadImage(imageUrl);
  const { width, height } = image;
  const scaleX = width / stageWidth;
  const scaleY = height / stageHeight;
  const strokeScale = (scaleX + scaleY) / 2;

  const stage = new Konva.Stage({ width, height });
  try {
    const layer = new Konva.Layer();
    stage.add(layer);
    layer.add(new Konva.Image({ image, width, height }));

    for (const annotation of annotations) {
      layer.add(buildKonvaShape(annotation, scaleX, scaleY, strokeScale));
    }

    layer.draw();
    const canvas = stage.toCanvas() as Canvas;
    return canvas.toBuffer("image/png");
  } finally {
    stage.destroy();
  }
}

function buildKonvaShape(annotation: EventAnnotation, scaleX: number, scaleY: number, strokeScale: number): Konva.Shape {
  const scalePoints = (points: number[]) => points.map((value, index) => (index % 2 === 0 ? value * scaleX : value * scaleY));
  const strokeWidth = annotation.strokeWidth * strokeScale;

  switch (annotation.shape) {
    case Shape.Free:
      return new Konva.Line({
        points: scalePoints(annotation.points),
        stroke: annotation.color,
        strokeWidth,
        tension: 0.5,
        lineCap: "round",
        lineJoin: "round",
      });
    case Shape.Rect:
      return new Konva.Rect({
        x: annotation.x * scaleX,
        y: annotation.y * scaleY,
        width: annotation.width * scaleX,
        height: annotation.height * scaleY,
        stroke: annotation.color,
        strokeWidth,
      });
    case Shape.Ellipse:
      return new Konva.Ellipse({
        x: annotation.cx * scaleX,
        y: annotation.cy * scaleY,
        radiusX: annotation.rx * scaleX,
        radiusY: annotation.ry * scaleY,
        stroke: annotation.color,
        strokeWidth,
      });
    case Shape.Line:
      return new Konva.Line({
        points: scalePoints(annotation.points),
        stroke: annotation.color,
        strokeWidth,
        lineCap: "round",
      });
    case Shape.Arrow:
      return new Konva.Arrow({
        points: scalePoints(annotation.points),
        stroke: annotation.color,
        strokeWidth,
        fill: annotation.color,
        lineCap: "round",
      });
    default: {
      throw new Error("Unhandled annotation shape", annotation);
    }
  }
}

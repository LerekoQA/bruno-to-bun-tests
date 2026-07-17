import { z } from "zod";

import { zHexColor } from "../common/color";

export enum Shape {
  Free = "free",
  Rect = "rect",
  Ellipse = "ellipse",
  Line = "line",
  Arrow = "arrow",
}

const BasicAnnotationPropertiesSchema = z.object({
  color: zHexColor,
  strokeWidth: z.number().positive(),
});

const FreeAnnotationSchema = BasicAnnotationPropertiesSchema.extend({
  shape: z.literal(Shape.Free),
  points: z
    .array(z.number())
    .min(4)
    .refine(pts => pts.length % 2 === 0, { message: "points must contain an even number of values" }),
});

export const RectAnnotationSchema = BasicAnnotationPropertiesSchema.extend({
  shape: z.literal(Shape.Rect),
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});

export const EllipseAnnotationSchema = BasicAnnotationPropertiesSchema.extend({
  shape: z.literal(Shape.Ellipse),
  cx: z.number(),
  cy: z.number(),
  rx: z.number(),
  ry: z.number(),
});

export const LineAnnotationSchema = BasicAnnotationPropertiesSchema.extend({
  shape: z.literal(Shape.Line),
  points: z.tuple([z.number(), z.number(), z.number(), z.number()]),
});

export const ArrowAnnotationSchema = BasicAnnotationPropertiesSchema.extend({
  shape: z.literal(Shape.Arrow),
  points: z.tuple([z.number(), z.number(), z.number(), z.number()]),
});

export const zEventAnnotation = z.discriminatedUnion("shape", [
  FreeAnnotationSchema,
  RectAnnotationSchema,
  EllipseAnnotationSchema,
  LineAnnotationSchema,
  ArrowAnnotationSchema,
]);

export type EventAnnotation = z.infer<typeof zEventAnnotation>;

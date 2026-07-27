import { type RGB, rgb } from "pdf-lib";

import { JobCardPriority, ZoneCategory } from "@/sceneiq/models/jobCardList";

import type { ZonePdfStyle } from "./types";

export const PAGE_W = 595;
export const PAGE_H = 842;
export const MARGIN = 40;
export const HEADER_H = 68;
export const SNAPSHOT_MAX_H = 260;
export const SNAPSHOT_MAX_W = PAGE_W - MARGIN * 2;
export const BOTTOM_LIMIT = 55;

export const PDF_COLORS = {
  headerBg: rgb(0.18, 0.247, 0.549),
  text: rgb(0.117, 0.16, 0.23),
  label: rgb(0.39, 0.454, 0.545),
  muted: rgb(0.55, 0.6, 0.68),
  divider: rgb(0.886, 0.909, 0.941),
  white: rgb(1, 1, 1),
  placeholderBg: rgb(0.886, 0.909, 0.941),
  placeholderText: rgb(0.58, 0.64, 0.72),
} as const satisfies Record<string, RGB>;

export const PRIORITY_PDF_COLOR: Record<JobCardPriority, RGB> = {
  [JobCardPriority.High]: rgb(0.86, 0.149, 0.149),
  [JobCardPriority.Medium]: rgb(0.917, 0.633, 0.031),
  [JobCardPriority.Low]: rgb(0.42, 0.447, 0.5),
};

export const ZONE_PDF_STYLES: Record<ZoneCategory, ZonePdfStyle> = {
  [ZoneCategory.Alert]: {
    fill: "rgba(46,63,140,0.22)",
    stroke: "#2e3f8c",
    dasharray: null,
    labelBg: "rgba(46,63,140,0.93)",
    labelFg: "#ffffff",
  },
  [ZoneCategory.Exclusion]: {
    fill: "rgba(255,200,0,0.20)",
    stroke: "#f5c800",
    dasharray: "3.5,2",
    labelBg: "rgba(200,155,0,0.95)",
    labelFg: "#1a1200",
  },
  [ZoneCategory.ExistingExclusion]: {
    fill: "rgba(220,40,40,0.18)",
    stroke: "#dc2828",
    dasharray: "3.5,2",
    labelBg: "rgba(185,28,28,0.95)",
    labelFg: "#ffffff",
  },
};

export const CARD_TYPE_LABEL_HEALTH = "CAMERA HEALTH";
export const CARD_TYPE_LABEL_EXCLUSION = "EXCLUSION ZONES";
export const WORKFLOW_DISPATCH = "dispatch";
export const WORKFLOW_SELF_SERVICE = "self_service";

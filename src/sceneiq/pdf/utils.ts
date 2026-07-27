import { type PDFFont, type PDFPage, type RGB, rgb } from "pdf-lib";

import type { JobCard } from "@/sceneiq/models/jobCardList";

import { CARD_TYPE_LABEL_EXCLUSION, CARD_TYPE_LABEL_HEALTH, WORKFLOW_DISPATCH, WORKFLOW_SELF_SERVICE } from "./constants";

const DEFAULT_VIEW_W = 2560;
const DEFAULT_VIEW_H = 1024;

export const sanitizePdfText = (s: string): string =>
  s
    .replace(/[‒-―−]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/·/g, "-")
    .replace(/[^\x20-\x7e]/g, "");

type TextOptions = {
  x: number;
  y: number;
  size: number;
  font: PDFFont;
  color: RGB;
};

export const drawText = (page: PDFPage, text: string, options: TextOptions): void => {
  page.drawText(sanitizePdfText(text), options);
};

export const wrapTextToWidth = (text: string, font: PDFFont, size: number, maxWidth: number): string[] => {
  const out: string[] = [];
  let line = "";
  for (const word of sanitizePdfText(text).split(/\s+/)) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && font.widthOfTextAtSize(candidate, size) > maxWidth) {
      out.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) {
    out.push(line);
  }
  return out;
};

export type CssColor = { color: RGB; opacity: number };

export const parseCssColor = (value: string): CssColor => {
  const hexMatch = value.match(/^#([0-9a-f]{6})$/i);
  if (hexMatch?.[1]) {
    const n = Number.parseInt(hexMatch[1], 16);
    return { color: rgb(((n >> 16) & 0xff) / 255, ((n >> 8) & 0xff) / 255, (n & 0xff) / 255), opacity: 1 };
  }
  const rgbaMatch = value.match(/^rgba?\(([^)]+)\)$/i);
  if (rgbaMatch?.[1]) {
    const [r = 0, g = 0, b = 0, a = 1] = rgbaMatch[1].split(",").map(part => Number.parseFloat(part.trim()));
    return { color: rgb(r / 255, g / 255, b / 255), opacity: a };
  }
  return { color: rgb(0, 0, 0), opacity: 1 };
};

export const capitalize = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

export const prettyDate = (iso: string): string => iso.substring(0, 19).replace("T", " ");

export const cardTypeLabel = (cardType: string): string =>
  cardType === "camera_health" ? CARD_TYPE_LABEL_HEALTH : CARD_TYPE_LABEL_EXCLUSION;

export const workflowForCardType = (cardType: string): string => (cardType === "camera_health" ? WORKFLOW_DISPATCH : WORKFLOW_SELF_SERVICE);

const CONFIDENCE_RE = /(\bconfidence:\s*)(\d+(?:\.\d+)?)/gi;

export const formatAuditNote = (note: string | null | undefined): string => {
  if (!note) {
    return "";
  }
  return note.replace(CONFIDENCE_RE, (_full, label, num) => `${label}${Number(num).toFixed(2)}`);
};

// The scene viewBox is the declared image size, expanded to the zones' extents so
// no polygon spills outside it.
export const computeViewBox = (card: JobCard): { viewW: number; viewH: number } => {
  const declaredW = card.imageWidth || DEFAULT_VIEW_W;
  const declaredH = card.imageHeight || DEFAULT_VIEW_H;
  const zones = card.zones ?? [];
  if (zones.length === 0) {
    return { viewW: declaredW, viewH: declaredH };
  }
  let maxX = 0;
  let maxY = 0;
  for (const zone of zones) {
    for (const node of zone.polygonNodes) {
      if (node.x > maxX) {
        maxX = node.x;
      }
      if (node.y > maxY) {
        maxY = node.y;
      }
    }
  }
  const fitW = Math.ceil((maxX + 1) / 8) * 8;
  const fitH = Math.ceil((maxY + 1) / 8) * 8;
  return { viewW: Math.max(declaredW, fitW), viewH: Math.max(declaredH, fitH) };
};

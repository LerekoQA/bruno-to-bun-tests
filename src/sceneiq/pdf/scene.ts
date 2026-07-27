import type { PDFImage } from "pdf-lib";
import sharp from "sharp";

import type { JobCard, Zone } from "@/sceneiq/models/jobCardList";
import { logger as baseLogger } from "@/util/logger";

import { MARGIN, PDF_COLORS, SNAPSHOT_MAX_H, SNAPSHOT_MAX_W, ZONE_PDF_STYLES } from "./constants";
import type { PdfContext } from "./types";
import { computeViewBox, drawText, parseCssColor } from "./utils";

sharp.cache(false);

const logger = baseLogger.child({ label: "SCENEIQ-PDF" });

const embedSceneImage = async (ctx: PdfContext, imageBytes: Uint8Array | null): Promise<PDFImage | null> => {
  if (!imageBytes) {
    return null;
  }
  try {
    const jpeg = await sharp(Buffer.from(imageBytes)).jpeg({ quality: 85 }).toBuffer();
    return await ctx.doc.embedJpg(jpeg);
  } catch (err) {
    logger.warn("Failed to embed scene image in job card PDF", err);
    return null;
  }
};

type SceneRect = { drawX: number; drawY: number; drawW: number; drawH: number };

const drawZoneOverlay = (ctx: PdfContext, card: JobCard, zone: Zone, rect: SceneRect): void => {
  const { page, fontBold } = ctx;
  const { drawX, drawY, drawW, drawH } = rect;
  const { viewW, viewH } = computeViewBox(card);
  const sx = drawW / viewW;
  const sy = drawH / viewH;

  const style = ZONE_PDF_STYLES[zone.category];
  const fill = parseCssColor(style.fill);
  const stroke = parseCssColor(style.stroke);
  const path = `${zone.polygonNodes.map((n, i) => `${i === 0 ? "M" : "L"} ${n.x * sx} ${n.y * sy}`).join(" ")} Z`;
  const dashScale = drawW * 0.006;
  page.drawSvgPath(path, {
    x: drawX,
    y: drawY + drawH,
    color: fill.color,
    opacity: fill.opacity,
    borderColor: stroke.color,
    borderOpacity: stroke.opacity,
    borderWidth: Math.max(1, drawW * 0.004),
    ...(style.dasharray ? { borderDashArray: style.dasharray.split(",").map(v => Number.parseFloat(v.trim()) * dashScale) } : {}),
  });

  const labelBg = parseCssColor(style.labelBg);
  const labelFg = parseCssColor(style.labelFg);
  const xs = zone.polygonNodes.map(n => n.x * sx);
  const topOffset = Math.min(...zone.polygonNodes.map(n => n.y * sy));
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const fs = Math.max(7, drawW * 0.02);
  const padX = fs * 0.4;
  const padY = fs * 0.3;
  const boxW = fontBold.widthOfTextAtSize(zone.label, fs) + padX * 2;
  const boxH = fs + padY * 2;
  const boxX = drawX + Math.max(2, Math.min(drawW - boxW - 2, cx - boxW / 2));
  const boxTopOffset = topOffset < boxH + 4 ? topOffset + 4 : topOffset - boxH - 4;
  const boxY = drawY + drawH - boxTopOffset - boxH;
  page.drawRectangle({ x: boxX, y: boxY, width: boxW, height: boxH, color: labelBg.color, opacity: labelBg.opacity });
  drawText(page, zone.label, { x: boxX + padX, y: boxY + padY + fs * 0.1, size: fs, font: fontBold, color: labelFg.color });
};

export const drawScene = async (ctx: PdfContext, card: JobCard, imageBytes: Uint8Array | null, y: number): Promise<number> => {
  const { page, font } = ctx;
  const zones = card.zones ?? [];
  const image = await embedSceneImage(ctx, imageBytes);

  if (!image && zones.length === 0) {
    return y;
  }

  const { viewW, viewH } = computeViewBox(card);
  const aspect = image ? image.width / image.height : viewW / viewH;
  let drawW = SNAPSHOT_MAX_W;
  let drawH = drawW / aspect;
  if (drawH > SNAPSHOT_MAX_H) {
    drawH = SNAPSHOT_MAX_H;
    drawW = drawH * aspect;
  }
  const drawX = MARGIN + (SNAPSHOT_MAX_W - drawW) / 2;
  const drawY = y - drawH;
  const rect: SceneRect = { drawX, drawY, drawW, drawH };

  if (image) {
    page.drawImage(image, { x: drawX, y: drawY, width: drawW, height: drawH });
  } else {
    page.drawRectangle({ x: drawX, y: drawY, width: drawW, height: drawH, color: PDF_COLORS.placeholderBg });
    const placeholder = "Scene image unavailable";
    const size = Math.max(10, drawW * 0.025);
    const textW = font.widthOfTextAtSize(placeholder, size);
    drawText(page, placeholder, {
      x: drawX + (drawW - textW) / 2,
      y: drawY + drawH / 2 - size / 2,
      size,
      font,
      color: PDF_COLORS.placeholderText,
    });
  }

  for (const zone of zones) {
    drawZoneOverlay(ctx, card, zone, rect);
  }

  return drawY - 20;
};

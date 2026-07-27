import { PDFDocument, StandardFonts } from "pdf-lib";

import type { JobCard } from "@/sceneiq/models/jobCardList";

import { HEADER_H, PAGE_H, PAGE_W } from "./constants";
import { drawScene } from "./scene";
import { drawAuditTrail, drawFooter, drawHeader, drawMetadataGrid, drawTitleAndDescription } from "./sections";
import type { PdfContext } from "./types";

export const buildJobCardPdf = async (card: JobCard, imageBytes: Uint8Array | null): Promise<Uint8Array> => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([PAGE_W, PAGE_H]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ctx: PdfContext = { doc, page, font, fontBold };

  drawHeader(ctx, card);
  let y = PAGE_H - HEADER_H - 16;
  y = await drawScene(ctx, card, imageBytes, y);
  y = drawMetadataGrid(ctx, card, y);
  y = drawTitleAndDescription(ctx, card, y);
  drawAuditTrail(ctx, card, y);
  drawFooter(ctx);

  return doc.save();
};

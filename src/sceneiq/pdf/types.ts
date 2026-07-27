import type { PDFDocument, PDFFont, PDFPage } from "pdf-lib";

export type PdfContext = {
  doc: PDFDocument;
  page: PDFPage;
  font: PDFFont;
  fontBold: PDFFont;
};

export type ZonePdfStyle = {
  fill: string;
  stroke: string;
  dasharray: string | null;
  labelBg: string;
  labelFg: string;
};

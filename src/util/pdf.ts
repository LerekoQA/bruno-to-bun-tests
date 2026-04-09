import { PDFDocument, type PDFImage } from "pdf-lib";
import sharp from "sharp";

export async function createImagePdfFromBuffer(imageBuffer: Buffer): Promise<Buffer> {
  const { format } = await sharp(imageBuffer).metadata();
  const pdf = await PDFDocument.create();
  let img: PDFImage;

  if (format === "jpeg") {
    img = await pdf.embedJpg(imageBuffer);
  } else if (format === "png") {
    img = await pdf.embedPng(imageBuffer);
  } else {
    const pngBuffer = await sharp(imageBuffer).png().toBuffer();
    img = await pdf.embedPng(pngBuffer);
  }

  const page = pdf.addPage([img.width, img.height]);
  page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
  const pdfResult = await pdf.save();

  return Buffer.from(pdfResult);
}

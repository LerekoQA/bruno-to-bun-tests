import { z } from "zod";

export enum CameraBrand {
  Hikvision = "hikvision",
  Dahua = "dahua",
  Uniview = "uniview",
  Vivotek = "vivotek",
}

export const CameraBrandSchema = z.preprocess(
  v => (v === "uniview-nvr" || v === "uniview-camera" ? CameraBrand.Uniview : v),
  z.enum(CameraBrand),
);

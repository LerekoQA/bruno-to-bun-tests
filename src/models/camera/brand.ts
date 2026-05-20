import { z } from "zod";

export enum CameraBrand {
  Hikvision = "hikvision",
  Dahua = "dahua",
  Uniview = "uniview",
  Vivotek = "vivotek",
}

export const CameraBrandSchema = z.enum(CameraBrand);

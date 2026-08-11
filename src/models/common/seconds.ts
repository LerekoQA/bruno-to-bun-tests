import { z } from "zod";

export const SecondSchema = z.number().int().positive();

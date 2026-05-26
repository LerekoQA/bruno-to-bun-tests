import { z } from "zod";

// Aura panic-api speaks camelCase already, so no convertCase hook is needed
// on the AuraClient (unlike the No-IP client).

export const AuraAuthResponseSchema = z.object({
  accessToken: z.string(),
  expiresIn: z.number(),
});

export type AuraAuthResponse = z.infer<typeof AuraAuthResponseSchema>;

export const AuraCalloutSchema = z.object({
  id: z.number(),
  status: z.string(),
  externalRefId: z.string().nullish(),
});

export type AuraCallout = z.infer<typeof AuraCalloutSchema>;

export const AuraCreateCalloutResponseSchema = z.object({
  message: z.string().optional(),
  callout: AuraCalloutSchema,
});

export const AuraGetCalloutResponseSchema = z.object({
  message: z.string().optional(),
  callout: AuraCalloutSchema,
});

// Raw shape of `site.meta.aura` as written by legacy (snake_case keys). Read
// once from the JSONB column and mapped to the camelCased AuraConfig before
// being passed around.
export interface SiteAuraMeta {
  client_id?: string;
  client_secret?: string;
  external_ref?: string;
}

export interface SiteMetaWithAura {
  aura?: SiteAuraMeta;
}

export interface AuraConfig {
  clientId: string;
  clientSecret: string;
  externalRef: string;
}

export interface CachedAuraToken {
  token: string;
  credentialsHash: string;
  baseUrl: string;
}

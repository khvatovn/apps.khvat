import { z } from "zod";

const ALLOWED_URL = /^https:\/\/(?:[a-z0-9-]+\.)*khvat\.(?:org|app)$/;

const gatewaySchema = z.object({
  url: z
    .string()
    .transform((url) => url.trim().toLowerCase().replace(/\/+$/, ""))
    .refine((url) => ALLOWED_URL.test(url)),
  disabled: z.boolean().default(false),
});

const remoteGatewaysSchema = z.object({
  version: z.number().int().nonnegative(),
  gateways: z
    .array(gatewaySchema.nullable().catch(null))
    .transform((gateways) => gateways.filter((gateway) => gateway !== null))
    .refine((gateways) => gateways.length > 0),
});

export type RemoteGateways = z.infer<typeof remoteGatewaysSchema>;

export const parseRemoteGateways = (value: unknown): RemoteGateways | null => {
  const parsed = remoteGatewaysSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

export const readRemoteGateways = (raw: string | null): RemoteGateways | null => {
  if (!raw) return null;

  try {
    return parseRemoteGateways(JSON.parse(raw));
  } catch {
    return null;
  }
};

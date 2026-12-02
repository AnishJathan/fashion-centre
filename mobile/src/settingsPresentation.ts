/** Settings controls use a single column when space or text scaling needs it. */
export function stackSettingsControls(
  width: number,
  fontScale: number,
): boolean {
  const safeWidth = Number.isFinite(width) ? Math.max(0, width) : 390;
  const safeScale = Number.isFinite(fontScale) ? Math.max(1, fontScale) : 1;
  return safeWidth < 360 || safeScale >= 1.3;
}

export function shopifyDomain(value: string): { host: string; valid: boolean } {
  const host = value.trim().toLowerCase();
  return {
    host,
    valid: /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.myshopify\.com$/.test(host),
  };
}

export interface MerchantReadiness {
  ready: boolean;
  connected: boolean;
  published: boolean;
  blockers: string[];
}

export function parseMerchantReadiness(value: unknown): MerchantReadiness {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Error("Invalid readiness response.");
  const data = value as Record<string, unknown>;
  if (
    typeof data.ready !== "boolean" ||
    typeof data.connected !== "boolean" ||
    typeof data.published !== "boolean" ||
    !Array.isArray(data.blockers) ||
    !data.blockers.every((blocker: unknown) => typeof blocker === "string")
  )
    throw new Error("Invalid readiness response.");
  return {
    ready: data.ready,
    connected: data.connected,
    published: data.published,
    blockers: data.blockers,
  };
}

export const storefrontRetryMessage = "Couldn’t update your storefront. Please try again.";

export async function storefrontPublicationError(response: Response): Promise<string | null> {
  if (response.ok) return null;
  if (response.status === 409) {
    const failure = await response.json().catch(() => null);
    if (failure?.code === "shopify_storefront_locked" && typeof failure.message === "string") {
      return failure.message.trim() || storefrontRetryMessage;
    }
  }
  return storefrontRetryMessage;
}

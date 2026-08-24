const HEX_COLOR = /^#([0-9a-fA-F]{6})$/;

export function normalizeHexColor(value?: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();
  const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
  if (!HEX_COLOR.test(withHash)) {
    return undefined;
  }

  return withHash.toLowerCase();
}

export function sanitizeBranding(input?: {
  primaryColor?: unknown;
  sidebarColor?: unknown;
  sidebarTextColor?: unknown;
  buttonTextColor?: unknown;
}): { primaryColor?: string; sidebarColor?: string; sidebarTextColor?: string; buttonTextColor?: string } | undefined {
  if (!input || typeof input !== 'object') {
    return undefined;
  }

  const branding: { primaryColor?: string; sidebarColor?: string; sidebarTextColor?: string; buttonTextColor?: string } = {};
  const primaryColor = normalizeHexColor(input.primaryColor);
  const sidebarColor = normalizeHexColor(input.sidebarColor);
  const sidebarTextColor = normalizeHexColor(input.sidebarTextColor);
  const buttonTextColor = normalizeHexColor(input.buttonTextColor);

  if (primaryColor) {
    branding.primaryColor = primaryColor;
  }
  if (sidebarColor) {
    branding.sidebarColor = sidebarColor;
  }
  if (sidebarTextColor) {
    branding.sidebarTextColor = sidebarTextColor;
  }
  if (buttonTextColor) {
    branding.buttonTextColor = buttonTextColor;
  }

  return Object.keys(branding).length > 0 ? branding : undefined;
}

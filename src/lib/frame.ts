// Teams channel tabs and personal tabs load the app in an iframe.
// The published host may still send its own framing headers; those cannot be loosened from here.
export const FRAME_ANCESTORS = [
  "'self'",
  "https://teams.microsoft.com",
  "https://*.teams.microsoft.com",
  "https://teams.cloud.microsoft",
  "https://*.cloud.microsoft",
  "https://*.office.com",
].join(" ");

export function contentSecurityPolicy(): string {
  return `frame-ancestors ${FRAME_ANCESTORS}`;
}
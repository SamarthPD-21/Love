/**
 * Validate required environment variables at startup so a misconfigured
 * deploy fails fast with a clear message instead of erroring per-request.
 */
export const isProduction = process.env.NODE_ENV === "production";

export function validateEnv(): void {
  const missing = ["MONGODB_URI", "JWT_SECRET"].filter((k) => !process.env[k]);

  const hasCloudinary =
    !!process.env.CLOUDINARY_URL ||
    (!!process.env.CLOUDINARY_CLOUD_NAME &&
      !!process.env.CLOUDINARY_API_KEY &&
      !!process.env.CLOUDINARY_API_SECRET);
  if (missing.length > 0) {
    console.error(`Missing required environment variables: ${missing.join(", ")}`);
    process.exit(1);
  }

  if (isProduction && !hasCloudinary) {
    console.warn("⚠️  Cloudinary is not configured — media uploads will fail.");
  }

  if (isProduction && !process.env.CLIENT_ORIGIN) {
    console.warn("⚠️  CLIENT_ORIGIN is not set — allowing requests from any origin. Set it to your site URL.");
  }

  if (isProduction && (process.env.JWT_SECRET?.length ?? 0) < 32) {
    console.warn("⚠️  JWT_SECRET is shorter than 32 characters — use a long random value in production.");
  }
}

/** The live site's two addresses are always allowed, whatever CLIENT_ORIGIN says. */
const SITE_ORIGINS = ["https://mylove-s5ea.onrender.com", "https://love-weld-seven.vercel.app"];

/**
 * Allowed browser origins: the live site, and any in CLIENT_ORIGIN (comma-separated).
 * Chrome extension origins and origin-less requests (curl, server-to-server)
 * are always allowed — auth is via Bearer JWT, not cookies.
 */
function allowedOrigins(): string[] {
  const raw = process.env.CLIENT_ORIGIN || process.env.CLIENT_URL || "http://localhost:3000";
  return [...SITE_ORIGINS, ...raw.split(",")]
    .map((o) => o.trim().replace(/\/$/, ""))
    .filter(Boolean);
}

export function isOriginAllowed(origin: string | undefined): boolean {
  if (!origin) return true;
  if (origin.startsWith("chrome-extension://")) return true;
  if (!isProduction || !process.env.CLIENT_ORIGIN) return true;
  return allowedOrigins().includes(origin.replace(/\/$/, ""));
}

export function corsOrigin(
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void
): void {
  callback(null, isOriginAllowed(origin));
}

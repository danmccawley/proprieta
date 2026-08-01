export function normalizeSiteUrl(value: string): string {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("SITE_URL must use http or https.");
  }

  url.hash = "";
  url.search = "";
  return url.toString().replace(/\/+$/, "");
}
export function buildHashUrl(
  siteUrl: string,
  path: string,
  params: Record<string, string> = {},
): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const query = new URLSearchParams(params).toString();
  return `${normalizeSiteUrl(siteUrl)}/#${normalizedPath}${
    query ? `?${query}` : ""
  }`;
}

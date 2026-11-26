// Tiny text helpers shared by the server (sitemap) and the browser.
export function splitArtists(a) {
  return String(a || '')
    .split(/[,;/]|\s+(?:&|ft\.?|feat\.?|x)\s+/i)
    .map((x) => x.trim())
    .filter((x) => x.length > 1);
}

/** What to show for a link to a picture. The link is another one in each answer, but the picture stays the same, so it is loaded only once. */
export const fromLink = (link: string) => ({ uri: link, cacheKey: link.split("?")[0]! });

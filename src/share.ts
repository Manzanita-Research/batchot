/** A ready-to-post tweet: the brag, then the link to the run's card. */
export const postUrl = (text: string, url: string): string =>
  `https://x.com/intent/post?${new URLSearchParams({ text, url }).toString()}`

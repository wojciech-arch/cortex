/** Token goes in the fragment, so it never reaches server logs. */
export const shareLinkUrl = (baseURL: string, slug: string, token: string): string =>
  `${baseURL.replace(/\/$/, '')}/${slug}/welcome#t=${token}`;

// Local routes only (the legacy app is retired). Pages ship from WS-H / WS-B; until merged some paths 404.
export const links = {
  programs: "/programs",
  community: "/forum",
  partners: "/partnerships",
  blog: "/blog",
  getStarted: "/start",
  privacy: "/legal/privacy",
  terms: "/legal/terms",
  studyDestinations: "/study-destinations",
  contactEmail: "mailto:info@uniplanr.com",
} as const;

export const nav = [
  { label: "Programs", href: links.programs },
  { label: "Community", href: links.community },
  { label: "Partners", href: links.partners },
  { label: "Blog", href: links.blog },
] as const;

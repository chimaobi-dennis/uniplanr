// Local routes only (the legacy app is retired). Pages ship from WS-H / WS-B; until merged some paths 404.
export const links = {
  programs: "/programs",
  partners: "/partnerships",
  guides: "/guides",
  contact: "/contact",
  login: "/login",
  register: "/register",
  getStarted: "/start",
  privacy: "/legal/privacy",
  terms: "/legal/terms",
  studyDestinations: "/study-destinations",
  contactEmail: "mailto:info@uniplanr.com",
} as const;

export const nav = [
  { label: "Programs", href: links.programs },
  { label: "Partners", href: links.partners },
  { label: "Guides", href: links.guides },
  { label: "Sign in", href: links.login },
] as const;

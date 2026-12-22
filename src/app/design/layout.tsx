import type { ReactNode } from "react";

export default function DesignLayout({ children }: { children: ReactNode }) {
  return <main id="main" className="flex-1">{children}</main>;
}

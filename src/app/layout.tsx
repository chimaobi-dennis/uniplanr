import { ImpersonationBanner } from "@/components/account/impersonation-banner";
import type { Metadata } from "next";
import { DM_Sans, Outfit } from "next/font/google";
import { ToastProvider } from "@/components/ui/toast";
import { ConsentBanner } from "@/components/display/consent-banner";
import { links } from "@/lib/links";
import "./globals.css";

const heading = Outfit({ variable: "--font-heading", subsets: ["latin"] });
const body = DM_Sans({ variable: "--font-body", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Uniplanr – Your Global Study Lifetool",
  description:
    "Find the right university program, manage applications and documents, and get guidance from first thought to final graduation.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${heading.variable} ${body.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[200] focus:rounded-full focus:bg-brand focus:px-4 focus:py-2 focus:font-semibold">
          Skip to content
        </a>
        <ImpersonationBanner />
        <ToastProvider>
          <ConsentBanner privacyHref={links.privacy} />
          {children}
          {/* Analytics scripts must be wrapped in <AnalyticsGate> so they load only after consent. */}
        </ToastProvider>
      </body>
    </html>
  );
}

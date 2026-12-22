import { notFound } from "next/navigation";
import { KitchenSink } from "./kitchen-sink";

export const metadata = { title: "Design system – Uniplanr", robots: { index: false, follow: false } };

// Dev-only: the kitchen sink is not shipped to production.
export default function DesignPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <KitchenSink />;
}

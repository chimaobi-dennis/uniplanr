"use client";
import dynamic from "next/dynamic";
import type { ComponentProps } from "react";
import type { Builder as BuilderType } from "./builder";

const Builder = dynamic(() => import("./builder").then((m) => m.Builder), {
  ssr: false,
  loading: () => <p role="status" className="text-sm text-neutral-600">Loading builder…</p>,
});

export function BuilderLoader(props: ComponentProps<typeof BuilderType>) {
  return <Builder {...props} />;
}

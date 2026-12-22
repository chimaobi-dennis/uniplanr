import { ldString } from "../_lib/jsonld";

export function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldString(data) }} />;
}

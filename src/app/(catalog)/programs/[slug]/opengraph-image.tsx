import { ImageResponse } from "next/og";
import { loadProgramBySlug } from "../../_lib/data";
import { pickCurrent } from "../../_lib/search";
import { LEVEL_LABEL, TERM_LABEL } from "../../_lib/format";

export const alt = "Programme on Uniplanr";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = await loadProgramBySlug(slug);
  const v = data ? pickCurrent(data.views)[0] : undefined;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#0b0b10", color: "#fff", padding: 72 }}>
        <div style={{ fontSize: 32, letterSpacing: 6, color: "#f5b82e" }}>UNIPLANR</div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 64, fontWeight: 700, lineHeight: 1.1 }}>{v?.program.name ?? "Programme"}</div>
          <div style={{ fontSize: 36, marginTop: 24, color: "#cfcfe0" }}>{v ? `${v.university.name}${v.university.city ? ` · ${v.university.city}` : ""}` : ""}</div>
        </div>
        <div style={{ fontSize: 28, color: "#f5b82e" }}>{v ? `${LEVEL_LABEL[v.program.level] ?? ""} · ${TERM_LABEL[v.edition.intakeTerm]} ${v.edition.academicYear}` : ""}</div>
      </div>
    ),
    size,
  );
}

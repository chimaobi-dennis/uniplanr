"use client";
import { useState, useTransition } from "react";
import { Button } from "./ui";
import { UPLOAD_HELP, UPLOAD_TOO_LARGE, progressText, uploadMime, uploadRoute } from "../_lib/upload-limits";
import { putFile, putFailureMessage } from "../_lib/direct-put";
import { uploadAction, createDirectUploadAction, completeDirectUploadAction, abandonDirectUploadAction, confirmProposalAction, dismissProposalAction } from "../actions";

const TYPES = [["transcript", "Transcript"], ["cv", "CV"], ["degree_certificate", "Degree certificate"], ["passport", "Passport"], ["language_test", "Language test"], ["lor", "Recommendation letter"], ["sop", "Statement of purpose"], ["other", "Other"]];

type Done = { id: string; proposalId: string | null };
type Outcome = { ok: true; data: Done } | { ok: false; message: string };
const LOST = "The upload did not go through. Check your connection and try again.";

/** Over 4 MB: reserve the upload on the server, send the bytes straight to file storage, then have the server check and scan them. */
async function directUpload(file: File, docType: string, target: string | undefined, say: (m: string) => void): Promise<Outcome> {
  const mime = uploadMime(file.name, file.type);
  if (!mime) return { ok: false, message: "Unsupported file type. Upload a PDF, DOCX, PNG or JPEG." };
  say("Preparing upload…");
  const created = await createDirectUploadAction({ name: file.name, sizeBytes: file.size, mime, docType, target });
  if (!created.ok) return { ok: false, message: created.error.message };
  const put = await putFile(created.data.uploadUrl, file, mime, (loaded, total) => say(progressText(loaded, total)));
  if (!put.ok) {
    void abandonDirectUploadAction(created.data.fileId).catch(() => {});
    return { ok: false, message: putFailureMessage(put.status) };
  }
  say("Checking and scanning the file…");
  const done = await completeDirectUploadAction(created.data.fileId);
  return done.ok ? { ok: true, data: done.data } : { ok: false, message: done.error.message };
}

export function UploadForm() {
  const [msg, setMsg] = useState<string | null>(null);
  const [proposal, setProposal] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // Plain state, not a transition: updates made inside a transition are held back until it ends, and progress has to show while the upload runs.
  const [busy, setBusy] = useState(false);
  async function submit(form: HTMLFormElement) {
    const fd = new FormData(form);
    const file = fd.get("file");
    const route = file instanceof File ? uploadRoute(file.size) : "empty";
    setProposal(null);
    // Checked here first: a body over the server limit is cut off by the platform and would surface as a generic failure.
    if (route === "empty") { setMsg("Choose a file to upload."); return; }
    if (route === "too_large") { setMsg(UPLOAD_TOO_LARGE); return; }
    setBusy(true);
    try {
      let r: Outcome;
      if (route === "direct") {
        const t = fd.get("target");
        r = await directUpload(file as File, String(fd.get("docType") ?? "other"), typeof t === "string" && t ? t : undefined, setMsg);
      } else {
        setMsg("Uploading…");
        const res = await uploadAction(fd);
        r = res.ok ? { ok: true, data: res.data } : { ok: false, message: res.error.message };
      }
      setMsg(r.ok ? "Uploaded and scanned." : r.message); setProposal(r.ok ? r.data.proposalId : null);
      if (r.ok) form.reset();
    } catch { setMsg(LOST); } finally { setBusy(false); }
  }
  return (
    <div className="mt-3">
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (!busy) void submit(e.currentTarget); }}>
        <label className="text-sm">Type<select name="docType" className="mt-1 block rounded-lg border border-ink/20 p-2">{TYPES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
        <label className="text-sm">File (PDF, DOCX, PNG, JPEG)<input name="file" type="file" accept=".pdf,.docx,.png,.jpg,.jpeg" className="mt-1 block text-sm" required /></label>
        <Button type="submit" loading={busy} size="sm">Upload</Button>
      </form>
      <p className="mt-1 text-xs text-ink/60">{UPLOAD_HELP}</p>
      <p role="status" aria-live="polite" className="mt-2 text-sm">{msg}</p>
      {proposal && (
        <div className="mt-3 rounded-xl border border-ink/10 p-3 text-sm" role="region" aria-label="Profile suggestions">
          <p className="font-medium">We found details we can add to your profile. Nothing is saved until you confirm.</p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" onClick={() => start(async () => { const r = await confirmProposalAction(proposal, ["academic.highestDegree.institution", "academic.highestDegree.level", "academic.highestDegree.field", "academic.highestDegree.completionYear", "academic.grade", "academic.coursework", "academic.languageTests", "academic.workExperience"]); setMsg(r.ok ? "Profile updated." : r.error.message); setProposal(null); })} loading={pending}>Save to profile</Button>
            <Button size="sm" variant="outline" onClick={() => start(async () => { await dismissProposalAction(proposal); setProposal(null); })}>No thanks</Button>
          </div>
        </div>
      )}
    </div>
  );
}

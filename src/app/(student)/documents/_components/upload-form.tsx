"use client";
import { useState, useTransition } from "react";
import { Button } from "./ui";
import { MAX_INLINE_UPLOAD_BYTES, UPLOAD_TOO_LARGE } from "../_lib/upload-limits";
import { uploadAction, confirmProposalAction, dismissProposalAction } from "../actions";

const TYPES = [["transcript", "Transcript"], ["cv", "CV"], ["degree_certificate", "Degree certificate"], ["passport", "Passport"], ["language_test", "Language test"], ["lor", "Recommendation letter"], ["sop", "Statement of purpose"], ["other", "Other"]];

export function UploadForm() {
  const [msg, setMsg] = useState<string | null>(null);
  const [proposal, setProposal] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="mt-3">
      <form className="flex flex-wrap items-end gap-3" action={(fd) => start(async () => {
        const file = fd.get("file");
        // Checked here first: a body over the server limit is cut off by the platform and would surface as a generic failure.
        if (file instanceof File && file.size > MAX_INLINE_UPLOAD_BYTES) { setMsg(UPLOAD_TOO_LARGE); setProposal(null); return; }
        try {
          const r = await uploadAction(fd);
          setMsg(r.ok ? "Uploaded and scanned." : r.error.message); setProposal(r.ok ? r.data.proposalId : null);
        } catch { setMsg("The upload did not go through. Check your connection and try again."); setProposal(null); }
      })}>
        <label className="text-sm">Type<select name="docType" className="mt-1 block rounded-lg border border-ink/20 p-2">{TYPES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
        <label className="text-sm">File (PDF, DOCX, PNG, JPEG)<input name="file" type="file" accept=".pdf,.docx,.png,.jpg,.jpeg" className="mt-1 block text-sm" required /></label>
        <Button type="submit" loading={pending} size="sm">Upload</Button>
      </form>
      <p className="mt-1 text-xs text-ink/60">Up to 4 MB per file. Files are scanned and encrypted. Only you (and an advisor you choose) can open them.</p>
      {msg && <p role="status" className="mt-2 text-sm">{msg}</p>}
      {proposal && (
        <div className="mt-3 rounded-xl border border-ink/10 p-3 text-sm" role="region" aria-label="Profile suggestions">
          <p className="font-medium">We found details we can add to your profile. Nothing is saved until you confirm.</p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" onClick={() => start(async () => { const r = await confirmProposalAction(proposal, ["academic.highestDegree.institution", "academic.highestDegree.level", "academic.highestDegree.field", "academic.highestDegree.completionYear", "academic.grade", "academic.coursework", "academic.languageTests", "academic.workExperience"]); setMsg(r.ok ? "Profile updated." : r.error.message); setProposal(null); })}>Save to profile</Button>
            <Button size="sm" variant="outline" onClick={() => start(async () => { await dismissProposalAction(proposal); setProposal(null); })}>No thanks</Button>
          </div>
        </div>
      )}
    </div>
  );
}

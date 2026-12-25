import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import Link from "next/link";
import { guardPage } from "@/modules/admin";
import { getGuides } from "@/modules/guides";
import { SubmitButton } from "@/components/ui/submit-button";
import { P } from "../catalog/_lib/permissions";
import { listEditionViews, listScholarships, listStudyDestinations, listUniversities, getScholarshipAdmin } from "../catalog/_lib/repo";
import { copyCountrySteps, createStep, createTrack, draftCountryWithAi, generateSteps, importLegacy } from "./actions";
import { HELP, JourneyRows, ScopeFields, countryName, selectCls } from "./_components/journey";
import { countryMatrix, isCountryScopedTrack, LEVEL_LABEL, mapForScope, missingCountryTracks, type Lineage, type ScopeLevel, type ScopeSel } from "./_lib/scope";
import { previewScholarshipPlan } from "./_lib/scholarship-plan";
import { Badge, Card, Labeled, Notice, PageHeader, Table, btn, btnPrimary, inputCls, one, type SP } from "../../_ui";

const LEVELS: ScopeLevel[] = ["global", "destination", "university", "program_edition", "scholarship"];
const STEP_TYPES = ["information", "document", "form", "payment", "registration", "program", "admission", "verification", "appointment", "research", "decision"];

export default async function StepsPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const guides = getGuides();
  const [, q, tracksRaw, templates, universities, editions, schols, destinations] = await Promise.all([
    guardPage(P.stepsEdit), searchParams, guides.listTracks(), guides.listTemplates(), listUniversities(), listEditionViews(), listScholarships(), listStudyDestinations(),
  ]);
  const tracks = [...tracksRaw].sort((a, b) => a.order - b.order);
  const view = one(q.view) === "countries" ? "countries" : one(q.view) === "tools" ? "tools" : "map";
  const trackKey = one(q.track) && tracks.some((t) => t.key === one(q.track)) ? one(q.track)! : tracks[0]?.key ?? "admission";
  const level = (LEVELS as string[]).includes(one(q.scope) ?? "") ? (one(q.scope) as ScopeLevel) : "global";

  // pickers
  // Study destinations come from the Countries list, so a destination can be chosen before any university or step exists. Countries already used by a template stay listed.
  const countries = [...new Set([...destinations.map((c) => c.code), ...templates.flatMap((t) => (t.scope.level === "destination" && t.scope.country ? [t.scope.country] : []))])].sort((a, b) => countryName(a).localeCompare(countryName(b)));
  const uniById = new Map(universities.map((u) => [u.id, u]));
  const editionOpts = editions.map((v) => ({ id: v.edition.id, label: `${v.program.name} · ${v.university.name} · ${v.edition.academicYear} ${v.edition.intakeTerm}`, universityId: v.university.id, country: v.university.country }));
  const schOpts = schols.flatMap((l) => l.editions.map((e) => ({ id: e.id, label: `${l.scholarship.name} · ${e.cycle}`, scholarship: l.scholarship, edition: e })));
  const names: Record<string, string> = {};
  for (const c of countries) names[c] = countryName(c);
  for (const u of universities) names[u.id] = u.name;
  for (const e of editionOpts) names[e.id] = e.label;
  for (const s of schOpts) names[s.id] = s.label;

  const country = one(q.country), university = one(q.university), edition = one(q.edition), scholarship = one(q.scholarship);
  const sel: ScopeSel = level === "destination" ? { level, country } : level === "university" ? { level, targetId: university } : level === "program_edition" ? { level, targetId: edition } : level === "scholarship" ? { level, targetId: scholarship } : { level };
  const selReady = level === "global" || !!(level === "destination" ? country : sel.targetId);
  const parents: Lineage = level === "university" ? { country: uniById.get(university ?? "")?.country } : level === "program_edition" ? { country: editionOpts.find((e) => e.id === edition)?.country, universityId: editionOpts.find((e) => e.id === edition)?.universityId } : {};
  const rows = selReady ? mapForScope(templates, trackKey, sel, parents) : [];
  const nosrcCount = rows.filter((r) => r.template.sources.length === 0).length;
  const track = tracks.find((t) => t.key === trackKey);
  const back = `/admin/steps?track=${trackKey}&scope=${level}${country ? `&country=${country}` : ""}${university ? `&university=${university}` : ""}${edition ? `&edition=${edition}` : ""}${scholarship ? `&scholarship=${scholarship}` : ""}`;

  // student preview (explicit lineage)
  const pvCountry = one(q.pvCountry), pvUni = one(q.pvUniversity), pvEd = one(q.pvEdition);
  const pvSel: ScopeSel = pvEd ? { level: "program_edition", targetId: pvEd } : pvUni ? { level: "university", targetId: pvUni } : { level: "destination", country: pvCountry };
  const pvEditionOpt = editionOpts.find((e) => e.id === pvEd);
  const pvParents: Lineage = { country: pvEditionOpt?.country ?? uniById.get(pvUni ?? "")?.country ?? pvCountry, universityId: pvEditionOpt?.universityId ?? pvUni };
  const pvOn = !!(pvCountry || pvUni || pvEd);
  const preview = pvOn ? mapForScope(templates, trackKey, pvSel, pvParents, { studentOnly: true }) : [];

  // scholarship plan preview
  const schPick = level === "scholarship" && scholarship ? schOpts.find((s) => s.id === scholarship) : undefined;
  const plan = schPick ? previewScholarshipPlan({ scholarship: schPick.scholarship, edition: (await getScholarshipAdmin(schPick.id))?.edition ?? schPick.edition, templates, tracks, country: parents.country }) : null;

  // countries overview
  const cells = view === "countries" ? countryMatrix(templates, tracks, countries) : [];
  const missing = missingCountryTracks(cells, tracks);
  const aiReady = process.env.MODULE_AI === "real";
  const tabHref = (v: string) => `/admin/steps?view=${v}${v === "map" ? `&track=${trackKey}` : ""}`;
  const tab = (v: string, label: string) => <Link key={v} href={tabHref(v)} className={`rounded px-3 py-1.5 text-sm ${view === v ? "bg-ink text-white" : "border border-black/15 bg-white"}`}>{label}</Link>;

  return (
    <div className="mx-auto max-w-6xl p-4">
      <PageHeader title="Steps: the student journey" desc="Each track is a journey. Steps can be global, or specific to a country, university, programme edition or scholarship." />
      <Notice sp={{ ok: one(q.ok), error: one(q.error) }} />
      {one(q.imported) && <p className="mb-3 rounded bg-emerald-50 px-3 py-2 text-sm">Imported {one(q.imported)} legacy steps as drafts ({one(q.dropped)} legacy/credential fields dropped).</p>}
      {one(q.generated) && <p className="mb-3 rounded bg-emerald-50 px-3 py-2 text-sm">{one(q.generated)} draft steps generated{one(q.to) ? ` for ${countryName(one(q.to)!)}` : ""}. Review each before publishing.</p>}
      {one(q.copied) && <p className="mb-3 rounded bg-emerald-50 px-3 py-2 text-sm">Copied {one(q.copied)} steps to {countryName(one(q.to) ?? "")} as drafts. Edit and publish each one.</p>}
      <nav className="mb-4 flex gap-2" aria-label="Steps views">{[tab("map", "Journey map"), tab("countries", "Countries overview"), tab("tools", "New step, track and import")]}</nav>
      <p className="mb-4 text-sm text-ink-soft">{HELP.model}</p>

      {view === "map" && (
        <>
          <form method="get" className="mb-4 flex flex-wrap items-end gap-3 rounded border border-black/10 bg-white p-3">
            <input type="hidden" name="view" value="map" />
            <Labeled label="Track"><select name="track" defaultValue={trackKey} className={selectCls}>{tracks.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}</select></Labeled>
            <Labeled label="Scope" hint={HELP.scope}><select name="scope" defaultValue={level} className={selectCls}>{LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}</select></Labeled>
            <Labeled label="Country (if scope = Country)"><select name="country" defaultValue={country ?? ""} className={selectCls}><option value="">Choose…</option>{countries.map((c) => <option key={c} value={c}>{countryName(c)}</option>)}</select></Labeled>
            <Labeled label="University (if scope = University)"><select name="university" defaultValue={university ?? ""} className={selectCls}><option value="">Choose…</option>{universities.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Labeled>
            <Labeled label="Programme edition (if scope = Programme edition)"><select name="edition" defaultValue={edition ?? ""} className={selectCls}><option value="">Choose…</option>{editionOpts.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}</select></Labeled>
            <Labeled label="Scholarship (if scope = Scholarship)"><select name="scholarship" defaultValue={scholarship ?? ""} className={selectCls}><option value="">Choose…</option>{schOpts.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></Labeled>
            <SubmitButton className={btnPrimary}>Show journey</SubmitButton>
            <Link className={btn} href="/admin/steps?view=tools#new-track">New track</Link>
          </form>

          <Card className="mb-4" title={`${track?.name ?? trackKey} · ${LEVEL_LABEL[level]}${level === "destination" && country ? `: ${countryName(country)}` : level !== "global" && sel.targetId ? `: ${names[sel.targetId] ?? sel.targetId}` : ""}`}>
            {!selReady ? <p className="text-sm text-muted">Choose the {LEVEL_LABEL[level].toLowerCase()} above to see its journey.</p> : rows.length === 0 ? <p className="text-sm text-ink-soft">{HELP.empty}</p> : (
              <>
                <JourneyRows rows={rows} sel={sel} back={back} names={names} canEdit />
                {nosrcCount > 0 && <p className="mt-2 text-xs text-amber-800">{nosrcCount} step(s) here have no source link.</p>}
              </>
            )}
            <p className="mt-3 text-xs text-muted">{HELP.mode} {HELP.publish}</p>
          </Card>

          {selReady && (
            <Card className="mb-4" title={`Add a step here (${LEVEL_LABEL[level]}${level === "destination" && country ? `: ${countryName(country)}` : ""})`}>
              <Form action={createStep} className="grid grid-cols-4 gap-2">
                <input type="hidden" name="trackKey" value={trackKey} />
                <ScopeFields sel={sel} back={back} />
                <Labeled label="Title"><input name="title" required minLength={2} className={inputCls} /></Labeled>
                <Labeled label="Type"><select name="stepType" className={inputCls} defaultValue="information">{STEP_TYPES.map((x) => <option key={x}>{x}</option>)}</select></Labeled>
                <Labeled label="Summary (optional)"><input name="summary" className={inputCls} /></Labeled>
                <div className="flex items-end"><SubmitButton className={btnPrimary}>Create draft step</SubmitButton></div>
              </Form>
              {isCountryScopedTrack(trackKey) && level !== "destination" && <p className="mt-2 text-xs text-amber-800">{track?.name} steps belong to a destination country. Choose Scope = Country above, or use the form under “New step” which defaults to Country.</p>}
            </Card>
          )}

          {plan && schPick && (
            <Card className="mb-4" title={`Scholarship plan preview: ${schPick.label}`}>
              <p className="mb-2 text-xs text-muted">What a student gets when they add this scholarship: steps generated from its requirements, with Scholarships-track templates (global, country, scholarship) applied on top. Real resolver, staff preview.</p>
              {plan.gaps.length > 0 && <ul className="mb-2 list-disc pl-5 text-sm text-red-800">{plan.gaps.map((g) => <li key={g.code}>{g.message}</li>)}</ul>}
              {plan.rows.length === 0 ? <p className="text-sm text-ink-soft">No steps would be generated. Fill the requirements first.</p> : (
                <ol className="space-y-1 text-sm">{plan.rows.map((r, n) => <li key={r.step.instanceKey} className="flex items-center gap-2"><span className="w-6 text-muted">{n + 1}</span><span className="flex-1">{r.step.template.title}</span><Badge tone={r.source === "generated" ? "gray" : "amber"}>{r.tag}</Badge></li>)}</ol>
              )}
              <p className="mt-2 text-xs text-muted">Note: University and funder scopes are not applied to scholarship plans by the resolver yet; use Global, Country or Scholarship scope.</p>
            </Card>
          )}

          <Card className="mb-4" title="Preview as a student">
            <form method="get" className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="view" value="map" /><input type="hidden" name="track" value={trackKey} />
              <Labeled label="Country"><select name="pvCountry" defaultValue={pvCountry ?? ""} className={selectCls}><option value="">Any</option>{countries.map((c) => <option key={c} value={c}>{countryName(c)}</option>)}</select></Labeled>
              <Labeled label="University"><select name="pvUniversity" defaultValue={pvUni ?? ""} className={selectCls}><option value="">Any</option>{universities.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Labeled>
              <Labeled label="Programme edition"><select name="pvEdition" defaultValue={pvEd ?? ""} className={selectCls}><option value="">Any</option>{editionOpts.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}</select></Labeled>
              <SubmitButton className={btn}>Preview</SubmitButton>
            </form>
            {pvOn && (preview.length === 0 ? <p className="mt-3 text-sm text-ink-soft">A student with this selection would see no published {track?.name ?? trackKey} steps. {isCountryScopedTrack(trackKey) ? "Publish country steps to fix this." : ""}</p> : (
              <ol className="mt-3 list-decimal space-y-1 pl-6 text-sm">{preview.map((r) => <li key={r.key}>{r.template.title} <span className="text-xs text-muted">({r.from === "global" ? "global" : names[r.template.scope.targetId ?? r.template.scope.country ?? ""] ?? LEVEL_LABEL[r.from]})</span></li>)}</ol>
            ))}
            <p className="mt-2 text-xs text-muted">Published steps only, most specific scope wins, hidden steps removed: this is the list the student sees.</p>
          </Card>
        </>
      )}

      {view === "countries" && (
        <>
          {missing.length > 0 && <div role="alert" className="mb-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">{missing.map((m) => <p key={m.country + m.trackKey}>Missing {tracks.find((t) => t.key === m.trackKey)?.name.toLowerCase()} steps for {countryName(m.country)}. <Link className="underline" href={`/admin/steps?view=map&track=${m.trackKey}&scope=destination&country=${m.country}`}>Add them</Link></p>)}</div>}
          {countries.length === 0 ? <p className="text-sm text-ink-soft">No destination countries yet. Countries appear once a university is added in the catalogue. {HELP.model}</p> : (
            <Table head={["Country", ...tracks.map((t) => t.name), "Draft with AI"]}>
              {countries.map((c) => (
                <tr key={c}>
                  <td className="px-2 py-2 font-medium">{countryName(c)}</td>
                  {tracks.map((t) => { const cell = cells.find((x) => x.country === c && x.trackKey === t.key)!; return (
                    <td key={t.key} className="px-2 py-2"><Link className="underline" href={`/admin/steps?view=map&track=${t.key}&scope=destination&country=${c}`}>{cell.own} own · {cell.visible} shown</Link><br />
                      <Badge tone={cell.status === "published" ? "green" : cell.status === "draft" ? "amber" : "red"}>{cell.status}</Badge>{cell.drafts > 0 && cell.status === "published" && <span className="ml-1 text-xs text-muted">+{cell.drafts} draft</span>}</td>); })}
                  <td className="px-2 py-2">
                    {aiReady ? (
                      <Form action={draftCountryWithAi} className="flex gap-1"><input type="hidden" name="country" value={c} /><input type="hidden" name="back" value="/admin/steps?view=countries" />
                        <select name="trackKey" defaultValue={tracks.find((t) => isCountryScopedTrack(t.key))?.key} className={`${inputCls} max-w-28`} aria-label={`Track for ${countryName(c)}`}>{tracks.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}</select><SubmitButton className={btn}>Draft</SubmitButton></Form>
                    ) : <span className="text-xs text-muted">AI not configured</span>}
                  </td>
                </tr>
              ))}
            </Table>
          )}
          <Card className="mb-4" title="Copy steps from another country">
            <Form action={copyCountrySteps} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="back" value="/admin/steps?view=countries" />
              <Labeled label="From"><select name="from" required className={selectCls}><option value="">Choose…</option>{countries.map((c) => <option key={c} value={c}>{countryName(c)}</option>)}</select></Labeled>
              <Labeled label="To" hint="Any ISO country code"><input name="to" required maxLength={2} pattern="[A-Za-z]{2}" placeholder="NL" className={`${inputCls} max-w-24 uppercase`} /></Labeled>
              <Labeled label="Track (optional)"><select name="trackKey" className={selectCls}><option value="">All tracks</option>{tracks.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}</select></Labeled>
              <SubmitButton className={btnPrimary}>Copy as drafts</SubmitButton>
            </Form>
            <p className="mt-2 text-xs text-muted">Copies the country-specific steps as drafts (sources cleared: re-verify each against the new country&apos;s official page). Steps the target already has are skipped. {HELP.publish}</p>
          </Card>
        </>
      )}

      {view === "tools" && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-4">
            <Card className="mb-4" title="New step">
              <Form action={createStep} className="space-y-2">
                <select name="trackKey" required className={inputCls} aria-label="Track" defaultValue={trackKey}>{tracks.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}</select>
                <Labeled label="Title"><input name="title" required minLength={2} className={inputCls} /></Labeled>
                <Labeled label="Type"><select name="stepType" className={inputCls} defaultValue="information">{STEP_TYPES.map((x) => <option key={x}>{x}</option>)}</select></Labeled>
                <Labeled label="Scope" hint="Visa and residence tracks default to Country and need one. Otherwise Global is fine."><select name="scopeLevel" className={inputCls} defaultValue={isCountryScopedTrack(trackKey) ? "destination" : "global"}>{LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}</select></Labeled>
                <Labeled label="Country (when scope = Country)"><select name="country" className={inputCls} defaultValue=""><option value="">Choose…</option>{countries.map((c) => <option key={c} value={c}>{countryName(c)}</option>)}</select></Labeled>
                <Labeled label="University / edition / scholarship (when scope needs one)"><select name="targetId" className={inputCls} defaultValue=""><option value="">Choose…</option>
                  <optgroup label="Universities">{universities.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</optgroup>
                  <optgroup label="Programme editions">{editionOpts.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}</optgroup>
                  <optgroup label="Scholarships">{schOpts.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</optgroup></select></Labeled>
                <Labeled label="Summary (optional)"><input name="summary" className={inputCls} /></Labeled>
                <input type="hidden" name="back" value="/admin/steps?view=tools" />
                <SubmitButton className={btnPrimary}>Create draft step</SubmitButton>
                <p className="text-xs text-muted">Opens the builder. {HELP.publish}</p>
              </Form>
            </Card>
            <div id="new-track"><Card className="mb-4" title="New track">
              <Form action={createTrack} className="space-y-2">
                <Labeled label="Name"><input name="name" required minLength={2} className={inputCls} placeholder="Residence permit" /></Labeled>
                <Labeled label="Key (optional)" hint="lower-case letters, digits, - or _"><input name="key" className={inputCls} /></Labeled>
                <Labeled label="Needs entitlement (optional)"><input name="entitlement" className={inputCls} placeholder="scholarshipMatching" /></Labeled>
                <label className="block text-sm"><input type="checkbox" name="requiresAcceptedOffer" /> Unlocks once an offer is accepted</label>
                <SubmitButton className={btnPrimary}>Create track</SubmitButton>
              </Form>
            </Card></div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Card className="mb-4" title="Generate with AI (draft only)">
              {!aiReady && <p className="mb-2 text-xs text-amber-800">AI not configured: generation will fail until a provider key and model are set.</p>}
              <Form action={generateSteps} className="space-y-2">
                <select name="trackKey" className={inputCls} aria-label="Track">{tracks.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}</select>
                <Labeled label="Prompt"><textarea name="prompt" rows={3} required minLength={5} className={inputCls} placeholder="Create the residence-permit track for non-EU students" /></Labeled>
                <Labeled label="Source URL (optional)"><input name="sourceUrl" type="url" className={inputCls} /></Labeled>
                <Labeled label="Or paste source text"><textarea name="sourceText" rows={3} className={inputCls} /></Labeled>
                <SubmitButton className={btnPrimary}>Generate drafts</SubmitButton>
              </Form>
            </Card>
            <Card className="mb-4" title="Import legacy step JSON">
              <Form action={importLegacy} className="space-y-2">
                <select name="trackKey" className={inputCls} aria-label="Track">{tracks.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}</select>
                <textarea name="json" rows={6} required className={`${inputCls} font-mono`} aria-label="Legacy JSON" />
                <p className="text-xs text-muted">Livewire handlers are dropped. Portal-login (externalAccount) blocks and credential fields are never imported.</p>
                <SubmitButton className={btn}>Import as drafts</SubmitButton>
              </Form>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

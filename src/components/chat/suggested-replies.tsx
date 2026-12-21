export function SuggestedReplies({ options, onSelect, disabled }: { options: string[]; onSelect: (text: string) => void; disabled?: boolean }) {
  if (options.length === 0) return null;
  return (
    <ul aria-label="Suggested replies" className="flex flex-wrap gap-2">
      {options.map((o) => (
        <li key={o}>
          <button type="button" disabled={disabled} onClick={() => onSelect(o)} className="min-h-9 rounded-full border border-ink/20 bg-white px-4 py-1.5 text-sm font-medium hover:border-ink disabled:opacity-50">
            {o}
          </button>
        </li>
      ))}
    </ul>
  );
}

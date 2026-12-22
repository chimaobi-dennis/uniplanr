/** Shows text as it arrives. The caret is decorative; `streaming` flips aria-busy so readers wait for the full message. */
export function StreamingText({ text, streaming }: { text: string; streaming: boolean }) {
  return (
    <span aria-busy={streaming}>
      {text}
      {streaming && <span aria-hidden className="up-caret ml-0.5 inline-block h-4 w-1.5 translate-y-0.5 bg-current" />}
    </span>
  );
}

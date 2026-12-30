export function ActionResult({ message }: { message: string }) {
  return (
    <div role="status" aria-atomic="true" className={message ? undefined : "sr-only"}>
      {message && (
        <p className="rounded-[10px] border border-line bg-card px-3 py-2.5 text-base leading-snug font-bold text-ink">
          {message}
        </p>
      )}
    </div>
  );
}

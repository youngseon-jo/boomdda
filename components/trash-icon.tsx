export function TrashIcon() {
  return (
    <span aria-hidden="true" className="relative block size-5">
      <span className="absolute top-px left-[7px] h-[3px] w-[6px] rounded-t-sm border-2 border-current border-b-0" />
      <span className="absolute top-1 left-px h-0.5 w-[18px] rounded-full bg-current" />
      <span className="absolute top-[7px] left-[3px] flex h-3 w-3.5 justify-center gap-0.5 rounded-b-[3px] border-2 border-current border-t-0 pt-0.5">
        <span className="h-1.5 w-px bg-current" />
        <span className="h-1.5 w-px bg-current" />
      </span>
    </span>
  );
}

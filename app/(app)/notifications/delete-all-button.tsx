"use client";

/** Submit button that asks once more: deleting every notification cannot be undone. */
export function DeleteAllButton() {
  return (
    <button className="min-h-10 rounded-lg border border-line px-3 text-sm font-bold"
      onClick={(e) => { if (!window.confirm("알림을 모두 지울까요? 되돌릴 수 없어요.")) e.preventDefault(); }}>
      전체 삭제
    </button>
  );
}

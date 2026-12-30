/** 펼침 표시. 꺾쇠(⌄, 선 화살표)는 폰에서 영문 v처럼 읽혀서 꽉 찬 작은 삼각형으로 그린다. */
export function Chevron({ up = false, className = "" }: { up?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 12 12" width="0.6em" height="0.6em" aria-hidden className={`inline-block align-[0.05em] ${up ? "rotate-180" : ""} ${className}`}>
      <path d="M1.5 3.5h9L6 9.5z" fill="currentColor" />
    </svg>
  );
}

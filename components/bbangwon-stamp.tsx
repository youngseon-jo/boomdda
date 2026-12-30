/**
 * 빵원 성공 도장 (시안 A: 별 세 개 + 빵원 + 성공!). 인주 느낌으로 테두리를 끊어 그린다.
 * compact: 달력 칸처럼 작은 곳 — 별과 "빵원"만. slam: 처음 보일 때 쾅 찍히는 움직임.
 */
export function BbangwonStamp({ size = 84, compact = false, slam = false, className = "" }: {
  size?: number;
  compact?: boolean;
  slam?: boolean;
  className?: string;
}) {
  const star = (x: number, y: number, s: number) =>
    `M${x} ${y - 10 * s}l${4 * s} ${10 * s}l${10 * s} ${1 * s}l${-8 * s} ${6 * s}l${3 * s} ${10 * s}l${-9 * s} ${-6 * s}l${-9 * s} ${6 * s}l${3 * s} ${-10 * s}l${-8 * s} ${-6 * s}l${10 * s} ${-1 * s}z`;
  return (
    <svg
      viewBox="0 0 200 200"
      width={size}
      height={size}
      aria-hidden
      className={`pointer-events-none -rotate-12 text-stamp ${slam ? "stamp-slam" : ""} ${className}`}
    >
      <g fill="none" stroke="currentColor" strokeLinecap="round">
        <circle cx="100" cy="100" r="92" strokeWidth="9" strokeDasharray="60 4 40 3 90 5 70 3" />
        <circle cx="100" cy="100" r="77" strokeWidth="3" />
      </g>
      <g fill="currentColor">
        <path d={star(64, 52, 0.9)} />
        <path d={star(100, 44, 1.15)} />
        <path d={star(136, 52, 0.9)} />
      </g>
      <text x="100" y={compact ? 130 : 117} textAnchor="middle" fill="currentColor" fontSize={compact ? 58 : 50} fontWeight="900" letterSpacing="2">
        빵원
      </text>
      {!compact && (
        <>
          <path d="M48 132h104" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
          <text x="100" y="162" textAnchor="middle" fill="currentColor" fontSize="28" fontWeight="900">
            성공!
          </text>
        </>
      )}
    </svg>
  );
}

/** MemorySmith's symbol, in the color of the theme. */
export function BrandSymbol({ className = '' }: { className?: string }) {
  return (
    <>
      <img src="/symbol.svg" alt="" className={`symbol-light ${className}`} />
      <img src="/symbol-dark.svg" alt="" className={`symbol-dark ${className}`} />
    </>
  );
}

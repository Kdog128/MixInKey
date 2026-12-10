/** Shared ambient overlays: purple/blue glows. (The 40px grid lines were dropped: they cut across the artwork tiles.) */
export function PageAmbientBackground() {
  return (
    <>
      <div
        className="pointer-events-none fixed top-0 left-1/4 h-[500px] w-[500px] rounded-full"
        style={{
          background: "radial-gradient(circle, rgba(168,85,247,0.07) 0%, transparent 70%)",
          filter: "blur(60px)",
        }}
        aria-hidden="true"
      />
      <div
        className="pointer-events-none fixed top-0 right-1/4 h-[500px] w-[500px] rounded-full"
        style={{
          background: "radial-gradient(circle, rgba(59,130,246,0.07) 0%, transparent 70%)",
          filter: "blur(60px)",
        }}
        aria-hidden="true"
      />
    </>
  );
}

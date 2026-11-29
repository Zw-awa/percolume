const particleCount = 34;

export function CompletionCelebration({ burst }: { burst: number }) {
  if (burst === 0) return null;

  return (
    <div className="completion-celebration" aria-hidden="true" key={burst}>
      {Array.from({ length: particleCount }, (_, index) => {
        const angle = (index / particleCount) * Math.PI * 2;
        const distance = 48 + (index % 6) * 8;
        const x = Math.cos(angle) * distance;
        const y = Math.sin(angle) * distance - 16;

        return (
          <i
            key={index}
            style={
              {
                "--x": `${x.toFixed(1)}px`,
                "--y": `${y.toFixed(1)}px`,
                "--delay": `${(index % 8) * 12}ms`,
                "--spin": `${180 + (index % 5) * 90}deg`,
              } as React.CSSProperties
            }
          />
        );
      })}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="empty">
      <span aria-hidden="true">◇</span>
      <p>{children}</p>
    </div>
  );
}
export function ErrorMessage({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="error">
      {children}
    </p>
  );
}

export default function Loading({ message }: { message: string }) {
  return (
    <div className="loading">
      <div className="loading-seal" aria-hidden="true">❦</div>
      <p>{message}</p>
    </div>
  );
}

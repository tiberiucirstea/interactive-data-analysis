// Shown when data could not be loaded.
export default function LoadError({ error, onRetry }) {
  return (
    <div role="alert">
      <p>{error.message}</p>
      <button type="button" onClick={onRetry}>Try again</button>
    </div>
  );
}

function ErrorState({ error, onRetry }) {
  const message = error?.message || String(error || 'Something went wrong');

  return (
    <div className="state-message state-error" role="alert">
      <div>
        <strong>Request failed</strong>
        <p>{message}</p>
      </div>
      {onRetry && (
        <button className="button button-secondary button-small" type="button" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export default ErrorState;

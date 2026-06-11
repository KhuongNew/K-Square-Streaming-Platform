function LoadingState({ label = 'Loading...' }) {
  return (
    <div className="state-message" role="status">
      <span className="spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export default LoadingState;

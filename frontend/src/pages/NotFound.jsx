import { Link } from 'react-router-dom';

function NotFound() {
  return (
    <div className="page not-found">
      <p className="eyebrow">404</p>
      <h1>Page not found</h1>
      <p>The requested page does not exist in this frontend.</p>
      <Link className="button button-primary" to="/">Return home</Link>
    </div>
  );
}

export default NotFound;

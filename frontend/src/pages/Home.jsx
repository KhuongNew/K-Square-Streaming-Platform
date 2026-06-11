import { Link } from 'react-router-dom';

function Home() {
  return (
    <div className="page">
      <section className="home-intro">
        <div>
          <p className="eyebrow">Streaming workspace</p>
          <h1>K-Square</h1>
          <p>
            Browse the shared media catalog, manage your account, and inspect AI-generated
            lyrics and subtitle metadata through one gateway-backed frontend.
          </p>
          <div className="button-row">
            <Link className="button button-primary" to="/media">Browse media</Link>
            <Link className="button button-secondary" to="/login">Log in</Link>
          </div>
        </div>
        <div className="home-mark" aria-hidden="true">
          <img src="/k-square-mark.svg" alt="" />
        </div>
      </section>

      <section className="quick-links" aria-labelledby="quick-links-title">
        <div className="section-heading">
          <p className="eyebrow">Available now</p>
          <h2 id="quick-links-title">Core workflows</h2>
        </div>
        <div className="workflow-grid">
          <Link className="workflow-item" to="/media">
            <strong>Media catalog</strong>
            <span>Search audio, video, and podcast records.</span>
          </Link>
          <Link className="workflow-item" to="/register">
            <strong>Create account</strong>
            <span>Register through the auth service via the API gateway.</span>
          </Link>
          <Link className="workflow-item" to="/media">
            <strong>AI metadata</strong>
            <span>Inspect jobs, lyrics tracks, and subtitle tracks.</span>
          </Link>
        </div>
      </section>
    </div>
  );
}

export default Home;

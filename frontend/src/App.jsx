import { Route, Routes } from 'react-router-dom';

import Layout from './components/Layout';
import Home from './pages/Home';
import ForgotPassword from './pages/ForgotPassword';
import Login from './pages/Login';
import MediaDetail from './pages/MediaDetail';
import MediaList from './pages/MediaList';
import NotFound from './pages/NotFound';
import Plans from './pages/Plans';
import Register from './pages/Register';
import Search from './pages/Search';
import Subscription from './pages/Subscription';

function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/register" element={<Register />} />
        <Route path="/media" element={<MediaList />} />
        <Route path="/media/:id" element={<MediaDetail />} />
        <Route path="/plans" element={<Plans />} />
        <Route path="/subscription" element={<Subscription />} />
        <Route path="/search" element={<Search />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}

export default App;

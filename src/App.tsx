import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Home from './pages/Home';
import Studio from './pages/Studio';
import MeetingRoom from './pages/MeetingRoom';
import HostStudio from './pages/HostStudio';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/studio" element={<Studio />} />
        <Route path="/meet/:slug" element={<MeetingRoom />} />
        <Route path="/host/:slug" element={<HostStudio />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

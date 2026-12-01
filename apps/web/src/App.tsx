import { useEffect } from 'react';
import { Route, Routes } from 'react-router-dom';
import { useIdentity } from './state/identity';
import { Home } from './pages/Home';
import { Room } from './pages/Room';

export function App() {
  const load = useIdentity((s) => s.load);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/r/:roomId" element={<Room />} />
      <Route path="*" element={<Home />} />
    </Routes>
  );
}

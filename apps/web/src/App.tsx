import { lazy, Suspense, useEffect } from 'react';
import { Route, Routes } from 'react-router-dom';
import { useIdentity } from './state/identity';
import { Home } from './pages/Home';
import { Room } from './pages/Room';

// Dev-only accessory gallery: the DEV constant folds to false in production builds, so the chunk is never emitted.
const GearGallery = import.meta.env.DEV ? lazy(() => import('./dev/GearGallery')) : null;

export function App() {
  const load = useIdentity((s) => s.load);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/r/:roomId" element={<Room />} />
      {GearGallery && (
        <Route
          path="/dev/gear"
          element={
            <Suspense fallback={null}>
              <GearGallery />
            </Suspense>
          }
        />
      )}
      <Route path="*" element={<Home />} />
    </Routes>
  );
}

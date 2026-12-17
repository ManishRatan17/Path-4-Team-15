import { Navigate, Route, Routes } from 'react-router-dom';
import { AdminLayout, CustomerLayout, DeliveryLayout } from '@/layouts';
import { PlaceholderPage } from '@/pages';

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/customer" replace />} />

      <Route path="/customer" element={<CustomerLayout />}>
        <Route index element={<PlaceholderPage title="Customer Portal" />} />
      </Route>

      <Route path="/admin" element={<AdminLayout />}>
        <Route index element={<PlaceholderPage title="Admin Portal" />} />
      </Route>

      <Route path="/delivery" element={<DeliveryLayout />}>
        <Route index element={<PlaceholderPage title="Delivery Portal" />} />
      </Route>

      <Route path="*" element={<PlaceholderPage title="Not Found" />} />
    </Routes>
  );
}

export default App;

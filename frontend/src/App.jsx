import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import Layout from './components/Layout';
import Home from './pages/Home';
import AuctionList from './pages/AuctionList';
import AuctionDetail from './pages/AuctionDetail';
import CreateAuction from './pages/CreateAuction';
import Checkout from './pages/Checkout';
import Login from './pages/Login';
import ForgotPassword from './pages/ForgotPassword';
import Profile from './pages/Profile';
import EKyc from './pages/EKyc';
import AdminGuard from './components/admin/AdminGuard';
import AdminLayout from './components/admin/AdminLayout';
import AdminDashboard from './pages/admin/AdminDashboard';
import AdminResourcePage from './pages/admin/AdminResourcePage';
import AdminModerationPage from './pages/admin/AdminModerationPage';
import MyAuctions from './pages/MyAuctions';
import { Navigate } from 'react-router-dom';

function App() {
  return (
    <Router>
      <Routes>
        <Route element={<AdminGuard />}>
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<AdminDashboard />} />
            <Route path="moderation" element={<AdminModerationPage />} />
            <Route path=":resource" element={<AdminResourcePage />} />
            <Route path="*" element={<Navigate to="/admin" replace />} />
          </Route>
        </Route>
        <Route path="/" element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="login" element={<Login />} />
          <Route path="register" element={<Login key="register" register />} />
          <Route path="forgot-password" element={<ForgotPassword />} />
          <Route path="profile" element={<Profile />} />
          <Route path="payment/stripe/success" element={<Profile />} />
          <Route path="my-auctions" element={<MyAuctions />} />
          <Route path="ekyc" element={<EKyc />} />
          <Route path="auctions" element={<AuctionList />} />
          <Route path="auctions/create" element={<CreateAuction />} />
          <Route path="auctions/:id" element={<AuctionDetail />} />
          <Route path="invoices/:invoice_id/checkout" element={<Checkout />} />
        </Route>
      </Routes>
    </Router>
  )
}

export default App;

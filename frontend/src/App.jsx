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

function App() {
  return (
    <Router>
      <Routes>
        <Route path="/" element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="login" element={<Login />} />
          <Route path="forgot-password" element={<ForgotPassword />} />
          <Route path="profile" element={<Profile />} />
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

import React, { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useRestaurant } from './context/RestaurantContext';
import Index from './pages/Index';
import HomePage from './pages/customer/HomePage';
import LandingPage from './pages/customer/LandingPage';
import ItemDescription from './pages/customer/ItemDescription';
import Cart from './pages/customer/Cart';
import Checkout from './pages/customer/Checkout';
import OrderConfirmation from './pages/customer/OrderConfirmation';
import QRMenuLoader from './pages/customer/QRMenuLoader';
import CustomerOrders from './pages/customer/Orders';
import Login from './pages/Login';
import KitchenOrders from './pages/kitchen/Orders';
import WaiterLayout from './pages/waiter/Layout';
import LiveOrders from './pages/waiter/LiveOrders';
import PastOrders from './pages/waiter/PastOrders';
import Profile from './pages/waiter/Profile';
import WaiterSettings from './pages/waiter/Settings';
import TablesManagement from './pages/restaurant/TablesManagement';
import AdminLayout from './pages/admin/AdminLayout';
import AdsManagement from './pages/admin/Adsmanagement';
import RestaurantsManagement from './pages/admin/RestaurentsManagement';
import SubscriptionBillingManagement from './pages/admin/SubscriptionBillingManagement';
import PlanManagement from './pages/admin/PlanManagement';
import CustomMessage from './pages/admin/CustomMessage';
import UsersManagement from './pages/admin/UsersManagement';
import Analytics from './pages/admin/Analytics';
import Settings from './pages/admin/Settings';
import AdminDashboard from './pages/admin/AdminDashboard';
import RestaurantLayout from './pages/restaurant/Layout';
import MenuManagement from './pages/restaurant/MenuManagement';
import CategoryManagement from './pages/restaurant/CategoryManagement';
import About from './pages/About';
import Pricing from './pages/Pricing';
import RegisterRestaurant from './pages/RegisterRestaurant';
import AdvertisementForm from './pages/AdvertisementForm';
import HowItWorks from './pages/HowItWorks';
import Features from './pages/Features';
import DemoPage from './pages/DemoPage';
import RestaurantDashboard from './pages/restaurant/Dashboard';
import StaffManagement from './pages/restaurant/StaffManagement';
import StaffRoster from './pages/restaurant/StaffRoster';
import Orders from './pages/restaurant/Orders';
import RestaurantSettings from './pages/restaurant/Settings';
import RestaurantSubscription from './pages/restaurant/Subscription';
import WaiterAssignment from './pages/restaurant/WaiterAssignment';
import ClickSpark from './components/ui/ClickSpark';
import ErrorBoundary from './components/common/ErrorBoundary';
import { Loader2 } from 'lucide-react';
import { fetchWithRetry } from './utils/api';
import { DialogProvider } from './context/DialogContext';

const validatedSubdomainsCache = new Map();

function SubdomainWrapper({ subdomain, children }) {
  // If already validated in this session, immediately treat as valid
  const [state, setState] = useState(() => ({
    status: validatedSubdomainsCache.has(subdomain) ? 'valid' : 'loading'
  }));
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (validatedSubdomainsCache.has(subdomain)) {
      setState({ status: 'valid' });
      return;
    }

    let cancelled = false;
    setState({ status: 'loading' });

    // No custom headers here: the restaurant slug is already in the path, so this
    // stays a "simple" CORS GET and never triggers an OPTIONS preflight.
    fetchWithRetry(`${import.meta.env.VITE_API_URL}/public/restaurant/${subdomain}/menu`, {}, 2, 1200)
      .then(async (res) => {
        if (cancelled) return;

        // A genuine "restaurant not found" is a 404.
        if (res.status === 404) return setState({ status: 'notFound' });
        if (res.status === 403) {
          const errData = await res.json().catch(() => null);
          if (cancelled) return;
          if (
            !errData?.code ||
            errData.code === 'RESTAURANT_UNAVAILABLE' ||
            errData.code === 'RESTAURANT_PAUSED' ||
            errData.code.startsWith('SUBSCRIPTION_')
          ) {
            return setState({ status: 'paused' });
          }
        }
        // Anything else (5xx, gateway errors, rate limiting) is a TEMPORARY outage.
        if (!res.ok) return setState({ status: 'unavailable', code: res.status });

        const data = await res.json().catch(() => null);
        if (cancelled) return;
        if (data && data.success) {
          validatedSubdomainsCache.set(subdomain, true);
          setState({ status: 'valid' });
        } else {
          setState({ status: 'notFound' });
        }
      })
      .catch(() => {
        // Network error / CORS / DNS failure — also a temporary outage, not a 404.
        if (!cancelled) setState({ status: 'unavailable' });
      });

    return () => { cancelled = true; };
  }, [subdomain, reloadKey]);

  if (['/login', '/restaurant/subscription'].includes(window.location.pathname)) return children;
  if (state.status === 'loading') return <div className="min-h-screen bg-gray-50 flex items-center justify-center"><Loader2 className="animate-spin text-orange-500 w-8 h-8" /></div>;

  if (state.status === 'notFound') return <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-4 text-center"><h1 className="text-4xl text-gray-800 font-bold mb-2">404</h1><p className="text-gray-500 text-lg">Page not available</p></div>;

  if (state.status === 'paused') return (
    <div className="min-h-dvh bg-gray-50 flex flex-col items-center justify-center p-6 text-center">
      <div className="bg-white rounded-3xl shadow-sm border border-gray-100 p-8 max-w-sm w-full">
        <p className="text-lg sm:text-xl font-semibold text-gray-800 leading-relaxed mb-6">
          This restaurant has been paused. Contact admin to resume.
        </p>
        <button
          onClick={() => setReloadKey((k) => k + 1)}
          className="px-6 py-2.5 rounded-full bg-orange-500 text-white font-semibold hover:bg-orange-600 transition-colors cursor-pointer"
        >
          Try again
        </button>
      </div>
    </div>
  );

  if (state.status === 'unavailable') return (
    <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-4 text-center">
      <h1 className="text-3xl text-gray-800 font-bold mb-2">Temporarily unavailable</h1>
      <p className="text-gray-500 text-lg mb-6 max-w-md">We couldn't reach the restaurant right now. This is a temporary problem — please try again in a moment.</p>
      <button
        onClick={() => setReloadKey((k) => k + 1)}
        className="px-6 py-2.5 rounded-full bg-orange-500 text-white font-semibold hover:bg-orange-600 transition-colors"
      >
        Try again
      </button>
    </div>
  );

  return children;
}

function CustomerRoot({ forcedSlug }) {
  const { session } = useRestaurant();
  if (session?.table) {
    return <HomePage forcedSlug={forcedSlug} />;
  }
  return <LandingPage />;
}

function App() {
  const hostname = window.location.hostname;
  let subdomain = null;

  // Detect if we are on a custom subdomain like "test.dynease.in"
  if (hostname.includes('dynease.in') && hostname !== 'dynease.in' && hostname !== 'www.dynease.in') {
    subdomain = hostname.split('.')[0];
  }
  // For local development testing (optional): if you set hosts file for test.localhost
  if (hostname.includes('localhost') && hostname !== 'localhost') {
    subdomain = hostname.split('.')[0];
  }

  const renderRoutes = () => {
    // If a valid restaurant subdomain is detected, isolate the routing to just that restaurant
    if (subdomain && subdomain !== 'admin' && subdomain !== 'www') {
      return (
        <SubdomainWrapper subdomain={subdomain}>
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<CustomerRoot forcedSlug={subdomain} />} />
              {/* QR Entry - resolves token and sets session */}
              <Route path="/t/:qrToken" element={<QRMenuLoader />} />
              <Route path="/menu/:qrToken" element={<QRMenuLoader />} />
              <Route path="/kitchen/orders" element={<KitchenOrders />} />
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<RegisterRestaurant />} />
              <Route path="/advertise" element={<AdvertisementForm />} />
              <Route path="/demo" element={<DemoPage />} />
              <Route path="/item/:id" element={<ItemDescription />} />
              <Route path="/cart" element={<Cart />} />
              <Route path="/checkout" element={<Navigate to="/cart" replace />} />
              <Route path="/order/:orderId" element={<OrderConfirmation />} />
              <Route path="/orders" element={<CustomerOrders />} />
              <Route path="/my-orders" element={<CustomerOrders />} />
              <Route path="/admin" element={<Navigate to="/restaurant" replace />} />
              <Route path="/restaurant" element={<RestaurantLayout />}>
                <Route index element={<RestaurantDashboard />} />
                <Route path="menu" element={<MenuManagement />} />
                <Route path="categories" element={<CategoryManagement />} />
                <Route path="tables" element={<TablesManagement />} />
                <Route path="staff" element={<StaffManagement />} />
                <Route path="roster" element={<StaffRoster />} />
                <Route path="orders" element={<Orders />} />
                <Route path="assignment" element={<WaiterAssignment />} />
                <Route path="subscription" element={<RestaurantSubscription />} />
                <Route path="settings" element={<RestaurantSettings />} />
              </Route>
              <Route path="/waiter" element={<WaiterLayout />}>
                <Route index element={<LiveOrders />} />
                <Route path="past-orders" element={<PastOrders />} />
                <Route path="profile" element={<Profile />} />
                <Route path="settings" element={<WaiterSettings />} />
              </Route>
              <Route path="*" element={<div className="min-h-screen flex flex-col items-center justify-center p-10 text-center font-bold text-gray-400"><h1 className="text-4xl text-gray-800 mb-2">404</h1>Page not found on this restaurant</div>} />
            </Routes>
          </BrowserRouter>
        </SubdomainWrapper>
      );
    }

    // Handle admin subdomain
    if (subdomain === 'admin') {
      return (
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/" element={<AdminLayout />}>
              <Route index element={<AdminDashboard />} />
              <Route path="restaurants" element={<RestaurantsManagement />} />
              <Route path="billing" element={<SubscriptionBillingManagement />} />
              <Route path="plans" element={<PlanManagement />} />
              <Route path="plan-management" element={<PlanManagement />} />
              <Route path="requests" element={<Navigate to="/admin/restaurants?tab=requests" replace />} />
              <Route path="ads" element={<AdsManagement />} />
              <Route path="messages" element={<CustomMessage />} />
              <Route path="users" element={<UsersManagement />} />
              <Route path="analytics" element={<Analytics />} />
              <Route path="settings" element={<Settings />} />
            </Route>
            <Route path="/admin" element={<AdminLayout />}>
              <Route index element={<AdminDashboard />} />
              <Route path="restaurants" element={<RestaurantsManagement />} />
              <Route path="billing" element={<SubscriptionBillingManagement />} />
              <Route path="plans" element={<PlanManagement />} />
              <Route path="plan-management" element={<PlanManagement />} />
              <Route path="requests" element={<Navigate to="/admin/restaurants?tab=requests" replace />} />
              <Route path="ads" element={<AdsManagement />} />
              <Route path="messages" element={<CustomMessage />} />
              <Route path="users" element={<UsersManagement />} />
              <Route path="analytics" element={<Analytics />} />
              <Route path="settings" element={<Settings />} />
            </Route>
            <Route path="*" element={<div className="min-h-screen flex items-center justify-center font-bold text-gray-400">404 Admin Page Not Found</div>} />
          </Routes>
        </BrowserRouter>
      );
    }

    return (
      <BrowserRouter>
        <Routes>
          {/* Public Routes */}
          <Route path="/" element={<Index />} />
          <Route path="/about" element={<About />} />
          <Route path="/pricing" element={<Pricing />} />
          <Route path="/how-it-works" element={<HowItWorks />} />
          <Route path="/features" element={<Features />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<RegisterRestaurant />} />
          <Route path="/advertise" element={<AdvertisementForm />} />
          <Route path="/demo" element={<DemoPage />} />
          
          {/* Customer Routes (Fallback for local dev like /r/test) */}
          <Route path="/r/:slug" element={<CustomerRoot />} />
          <Route path="/item/:id" element={<ItemDescription />} />
          <Route path="/cart" element={<Cart />} />
          <Route path="/checkout" element={<Navigate to="/cart" replace />} />
          <Route path="/order/:orderId" element={<OrderConfirmation />} />
          <Route path="/orders" element={<CustomerOrders />} />
          <Route path="/my-orders" element={<CustomerOrders />} />
          <Route path="/r/:slug/orders" element={<CustomerOrders />} />
          <Route path="/t/:qrToken" element={<QRMenuLoader />} />
          <Route path="/menu/:qrToken" element={<QRMenuLoader />} />
          
          {/* Kitchen Routes */}
          <Route path="/kitchen/orders" element={<KitchenOrders />} />
          
          {/* Restaurant Routes */}
          <Route path="/restaurant" element={<RestaurantLayout />}>
            <Route index element={<RestaurantDashboard />} />
            <Route path="menu" element={<MenuManagement />} />
            <Route path="categories" element={<CategoryManagement />} />
            <Route path="tables" element={<TablesManagement />} />
            <Route path="staff" element={<StaffManagement />} />
            <Route path="roster" element={<StaffRoster />} />
            <Route path="orders" element={<Orders />} />
            <Route path="assignment" element={<WaiterAssignment />} />
            <Route path="subscription" element={<RestaurantSubscription />} />
            <Route path="settings" element={<RestaurantSettings />} />
          </Route>
          
          {/* Waiter Routes */}
          <Route path="/waiter" element={<WaiterLayout />}>
            <Route index element={<LiveOrders />} />
            <Route path="past-orders" element={<PastOrders />} />
            <Route path="profile" element={<Profile />} />
            <Route path="settings" element={<WaiterSettings />} />
          </Route>
          
          {/* Admin Routes */}
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<AdminDashboard />} />
            <Route path="restaurants" element={<RestaurantsManagement />} />
            <Route path="billing" element={<Navigate to="/admin/restaurants?tab=billing" replace />} />
            <Route path="plans" element={<PlanManagement />} />
            <Route path="plan-management" element={<PlanManagement />} />
            <Route path="requests" element={<Navigate to="/admin/restaurants?tab=requests" replace />} />
            <Route path="ads" element={<AdsManagement />} />
            <Route path="messages" element={<CustomMessage />} />
            <Route path="users" element={<UsersManagement />} />
            <Route path="analytics" element={<Analytics />} />
            <Route path="settings" element={<Settings />} />
          </Route>
        </Routes>
      </BrowserRouter>
    );
  };

  return (
    <ClickSpark
      sparkColor="#108a4a"
      sparkSize={10}
      sparkRadius={16}
      sparkCount={8}
      duration={400}
      isGlobal={true}
      desktopOnly={true}
    >
      <ErrorBoundary>
        <DialogProvider>
          {renderRoutes()}
        </DialogProvider>
      </ErrorBoundary>
    </ClickSpark>
  );
}

export default App;

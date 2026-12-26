import React, { useState, useEffect, useCallback } from 'react';
import { io } from 'socket.io-client';
import { Clock, CheckCircle, ChefHat } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

const ordersUrl = import.meta.env.VITE_API_URL + '/restaurant/orders';

export default function KitchenOrders() {
  const [orders, setOrders] = useState([]);
  const [connected, setConnected] = useState(false);
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    try {
      const res = await fetch(ordersUrl + '?type=live', { headers: { Authorization: 'Bearer ' + localStorage.getItem('token') } });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      setOrders(data.data.orders.map(order => ({ ...order, table: order.tableNumber, time: new Date(order.createdAt),
        status: ['ORDERED', 'PENDING'].includes(order.status) ? 'NEW' : order.status })));
      setError('');
    } catch (err) { setError(err.message); }
  }, []);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) {
      navigate('/login');
      return;
    }

    const socketUrl = import.meta.env.VITE_API_URL.replace(/\/api$/, '');
    const socket = io(socketUrl, {
      withCredentials: true,
      auth: { token },
    });

    refresh();
    socket.on('connect', () => { setConnected(true); refresh(); });
    socket.on('disconnect', () => setConnected(false));
    for (const event of ['new_order', 'order_updated', 'order_items_added']) socket.on(event, refresh);
    const fallback = setInterval(() => { if (!socket.connected) refresh(); }, 10000);
    return () => { clearInterval(fallback); socket.disconnect(); };
  }, [navigate, refresh]);

  const moveOrder = async (id, status) => {
    try {
      const res = await fetch(`${ordersUrl}/${id}/status`, {
        method: 'PATCH', headers: { Authorization: 'Bearer ' + localStorage.getItem('token'), 'Content-Type': 'application/json' },
        body: JSON.stringify({ status })
      });
      if (!res.ok) throw new Error((await res.json()).message);
      await refresh();
    } catch (err) { setError(err.message); }
  };

  const renderColumn = (status, title, bgColor, icon) => (
    <div className="flex flex-col flex-1 bg-gray-50 rounded-xl p-3 sm:p-4 overflow-hidden min-w-[280px] shrink-0 md:shrink min-h-[300px]">
      <div className="flex items-center gap-2 mb-3 pb-2 border-b-2 border-gray-200">
        {icon}
        <h2 className="font-bold text-lg sm:text-xl text-gray-800">{title}</h2>
        <span className="ml-auto bg-gray-200 text-gray-700 py-0.5 px-2.5 rounded-full text-xs sm:text-sm font-semibold">
          {orders.filter(o => o.status === status).length}
        </span>
      </div>
      
      <div className="flex-1 overflow-y-auto flex flex-col gap-3 pr-1 sm:pr-2">
        {orders.filter(o => o.status === status).map(order => (
          <div key={order.id} className={`bg-white rounded-lg shadow-sm border-l-4 ${bgColor} p-3 sm:p-4`}>
            <div className="flex justify-between items-start mb-3">
              <div>
                <h3 className="font-bold text-base sm:text-lg">{order.orderNumber || order.id}</h3>
                <span className="text-gray-500 text-xs sm:text-sm">Table {order.table}</span>
              </div>
              <div className="text-right">
                <div className="flex items-center gap-1 text-orange-600 font-medium text-xs sm:text-sm">
                  <Clock size={16} />
                  <span>{Math.floor((Date.now() - order.time) / 60000)}m</span>
                </div>
              </div>
            </div>
            
            <div className="space-y-2 mb-3">
              {order.items.map((item, idx) => (
                <div key={idx} className="bg-gray-50 rounded p-2 text-xs sm:text-sm">
                  <div className="font-medium flex justify-between">
                    <span>{item.quantity}x {item.itemName || item.name}</span>
                  </div>
                  {(item.note || item.addons) && (
                    <div className="text-gray-500 mt-1 pl-2 border-l-2 border-gray-300">
                      {item.note && <div className="italic text-xs">Note: {item.note}</div>}
                      {item.addons && <div className="text-xs">Add: {item.addons?.join(', ')}</div>}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="flex gap-2 mt-auto">
              {status === 'NEW' && (
                <button 
                  onClick={() => moveOrder(order.id, 'PREPARING')}
                  className="flex-1 bg-orange-500 hover:bg-orange-600 text-white py-2 rounded-lg font-medium text-xs sm:text-sm transition-colors"
                >
                  Accept & Prepare
                </button>
              )}
              {status === 'PREPARING' && (
                <button 
                  onClick={() => moveOrder(order.id, 'READY')}
                  className="flex-1 bg-green-500 hover:bg-green-600 text-white py-2 rounded-lg font-medium text-xs sm:text-sm transition-colors"
                >
                  Mark Ready
                </button>
              )}
              {status === 'READY' && (
                <button 
                  onClick={() => moveOrder(order.id, 'SERVED')}
                  className="flex-1 bg-gray-200 hover:bg-gray-300 text-gray-800 py-2 rounded-lg font-medium text-xs sm:text-sm transition-colors"
                >
                  Mark Served
                </button>
              )}
            </div>
          </div>
        ))}
        
        {orders.filter(o => o.status === status).length === 0 && (
          <div className="text-center text-gray-400 py-10 text-xs sm:text-sm">
            No orders here
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen md:h-screen bg-gray-100 p-3 sm:p-4 flex flex-col">
      {error && <p role="alert">{error}</p>}
      <header className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 mb-4 sm:mb-6 bg-white p-4 rounded-xl shadow-sm">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-800">Kitchen Display System</h1>
          <p className="text-gray-500 text-xs sm:text-sm">Paradise Biryani</p>
        </div>
        <div className="flex items-center gap-4">
           <span className={`flex items-center gap-2 px-3 py-1 rounded-full text-xs sm:text-sm font-medium ${connected ? 'text-green-600 bg-green-50' : 'text-red-600 bg-red-50'}`}>
             <div className={`w-2 h-2 rounded-full ${connected ? 'bg-green-500 animate-pulse' : 'bg-red-500'}`}></div>
             {connected ? 'Live' : 'Disconnected'}
           </span>
        </div>
      </header>

      <div className="flex-1 flex flex-col md:flex-row gap-4 overflow-x-auto overflow-y-auto pb-2">
        {renderColumn('NEW', 'New Orders', 'border-blue-500', <Clock className="text-blue-500" />)}
        {renderColumn('PREPARING', 'Preparing', 'border-orange-500', <ChefHat className="text-orange-500" />)}
        {renderColumn('READY', 'Ready', 'border-green-500', <CheckCircle className="text-green-500" />)}
      </div>
    </div>
  );
}

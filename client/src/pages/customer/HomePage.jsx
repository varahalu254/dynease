import React, { useState, useEffect, useRef } from 'react';
import { Search, ShoppingBag, Loader2, Plus, Minus, X, Menu as MenuIcon, ArrowLeft, Bell, Receipt, ArrowRight } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { useRestaurant, getTenantHeaders } from '../../context/RestaurantContext';
import CustomerSidebar from '../../components/customer/CustomerSidebar';
import ServiceRequestModal from '../../components/customer/ServiceRequestModal';
import { getSocket } from '../../lib/socket';
import { fetchWithRetry } from '../../utils/api';

const SIZE_FILTERS = [
  { id: 'ALL', label: 'All Sizes' },
  { id: 'HALF', label: 'Half', keywords: ['half'] },
  { id: 'FULL', label: 'Full', keywords: ['full'] },
  { id: 'SMALL', label: 'Small', keywords: ['small'] },
  { id: 'MEDIUM', label: 'Medium', keywords: ['medium', 'meduim'] },
  { id: 'LARGE', label: 'Large', keywords: ['large'] },
  { id: 'JUMBO', label: 'Jumbo', keywords: ['jumbo'] }
];

export default function HomePage({ forcedSlug }) {
  const { slug: paramSlug } = useParams();
  const activeSlug = forcedSlug || paramSlug;
  const { session, addToCart, removeFromCart, updateQuantity, cart, cartCount, liveOrdersCount, latestLiveOrder } = useRestaurant();
  
  const [restaurant, setRestaurant] = useState(session?.restaurant || null);
  const [categories, setCategories] = useState([]);
  const [activeCategory, setActiveCategory] = useState(null);
  const [search, setSearch] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [activeDiet, setActiveDiet] = useState('ALL');
  const [activeSize, setActiveSize] = useState('ALL');
  const [sizeSelectModalItem, setSizeSelectModalItem] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isServiceModalOpen, setIsServiceModalOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const [banners, setBanners] = useState([]);
  const [currentBannerIndex, setCurrentBannerIndex] = useState(0);
  const categoryRefs = useRef({});
  const searchInputRef = useRef(null);

  useEffect(() => {
    let cancelled = false;

    // Banners are plan-gated server-side (Custom/Enterprise is ad-free), so the
    // request must identify this restaurant even when opened via /r/:slug.
    const restaurantId =
      restaurant?.id ||
      restaurant?._id ||
      restaurant?.restaurantId ||
      session?.restaurant?.id ||
      session?.restaurant?._id ||
      null;
    const slug =
      activeSlug ||
      restaurant?.slug ||
      restaurant?.subdomain ||
      session?.restaurant?.slug ||
      session?.restaurant?.subdomain ||
      null;

    const fetchBanners = async () => {
      try {
        const apiUrl = import.meta.env.VITE_API_URL || '';
        const params = new URLSearchParams();
        if (restaurantId) params.set('restaurantId', restaurantId);
        if (slug) params.set('slug', slug);
        const query = params.toString();
        const res = await fetch(
          `${apiUrl}/public/banners${query ? `?${query}` : ''}`,
          { headers: getTenantHeaders() }
        );
        const json = await res.json();

        if (json.success && json.data?.adsEnabled === false) {
          if (!cancelled) {
            setBanners([]);
            setCurrentBannerIndex(0);
          }
          return;
        }

        const fetchedAds = json.success
          ? (json.data?.banners || json.data?.ads || [])
          : [];

        // Filter active banners (case-insensitive)
        const activeOnly = fetchedAds.filter(ad =>
          !ad.status || String(ad.status).toLowerCase() === 'active'
        );

        if (!cancelled) {
          setBanners(activeOnly);
          setCurrentBannerIndex(0);
        }
      } catch (e) {
        console.warn('Could not fetch banners from /public/banners', e);
      }
    };

    fetchBanners();

    // Realtime: refresh instantly when an admin adds/removes/edits a banner.
    const socket = getSocket();
    const onBannersUpdated = () => fetchBanners();
    socket.on('banners_updated', onBannersUpdated);

    // Refresh periodically and when the tab regains focus so
    // admin changes (add/remove banners) show up without a reload.
    const interval = setInterval(fetchBanners, 5000);
    const handleFocus = () => {
      if (document.visibilityState === 'visible') fetchBanners();
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleFocus);

    return () => {
      cancelled = true;
      socket.off('banners_updated', onBannersUpdated);
      clearInterval(interval);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleFocus);
    };
  }, [restaurant, activeSlug, session]);

  useEffect(() => {
    if (banners.length <= 1) return;
    const interval = setInterval(() => {
      setCurrentBannerIndex((prev) => (prev + 1) % banners.length);
    }, 5000);
    return () => clearInterval(interval);
  }, [banners.length]);

  useEffect(() => {
    const fetchMenu = async () => {
      try {
        setLoading(true);
        let url;
        const headers = getTenantHeaders();

        if (activeSlug) {
          url = `${import.meta.env.VITE_API_URL}/public/restaurant/${activeSlug}/menu`;
        } else {
          url = `${import.meta.env.VITE_API_URL}/public/menu`;
        }

        const res = await fetchWithRetry(url, { headers }, 2, 1200);
        const json = await res.json();
        
        if (json.success) {
          const data = json.data;
          const resolvedRestaurant = data.restaurant || session?.restaurant;
          setRestaurant(resolvedRestaurant);
          const rid = resolvedRestaurant?.id || resolvedRestaurant?._id || resolvedRestaurant?.restaurantId;
          if (rid) getSocket().emit('menu:join', rid);
          if (data.categories && Array.isArray(data.categories) && data.categories[0]?.items) {
            setCategories(data.categories);
            setActiveCategory(data.categories[0]?.name || null);
          } else if (data.menuItems) {
            const grouped = {};
            for (const item of data.menuItems) {
              if (!grouped[item.category]) grouped[item.category] = [];
              grouped[item.category].push({
                id: item._id,
                name: item.name,
                description: item.description,
                price: item.price,
                imageUrl: item.image?.secure_url || null,
                isAvailable: item.isAvailable,
                dietaryPreference: item.dietaryPreference,
                quantities: item.quantities || []
              });
            }
            const cats = Object.entries(grouped).map(([name, items]) => ({ name, items }));
            setCategories(cats);
            setActiveCategory(cats[0]?.name || null);
          }
        } else {
          setError(json.message || 'Failed to load menu.');
          setErrorCode(json.code || '');
        }
      } catch {
        setError('Network error. Please try again.');
      } finally {
        setLoading(false);
      }
    };
    fetchMenu();

    // Realtime: refresh the menu when the restaurant changes it.
    const socket = getSocket();
    const onMenuUpdated = () => fetchMenu();
    socket.on('menu_updated', onMenuUpdated);

    return () => {
      socket.off('menu_updated', onMenuUpdated);
    };
  }, [activeSlug]);

  const getItemVariantForActiveSize = (item, sizeFilterId) => {
    if (!sizeFilterId || sizeFilterId === 'ALL' || !Array.isArray(item.quantities) || item.quantities.length === 0) {
      return null;
    }
    const filter = SIZE_FILTERS.find(f => f.id === sizeFilterId);
    if (!filter || !filter.keywords) return null;
    return item.quantities.find(q => {
      if (!q || !q.size) return false;
      const s = q.size.trim().toLowerCase();
      return filter.keywords.some(kw => s.includes(kw));
    }) || null;
  };

  const getItemQty = (id, size = null) => {
    const targetId = String(id);
    if (size) {
      const norm = String(size).trim().toLowerCase();
      return cart.find(i => String(i.menuItemId) === targetId && (i.size || '').trim().toLowerCase() === norm)?.quantity || 0;
    }
    return cart.filter(i => String(i.menuItemId) === targetId).reduce((sum, i) => sum + i.quantity, 0);
  };

  const handleAdd = (item, chosenSize = null, chosenPrice = null) => {
    if (chosenSize) {
      addToCart({
        menuItemId: String(item.id),
        name: item.name,
        price: chosenPrice !== null ? chosenPrice : item.price,
        imageUrl: item.imageUrl,
        dietaryPreference: item.dietaryPreference,
        size: chosenSize
      });
      return;
    }

    if (activeSize !== 'ALL') {
      const variant = getItemVariantForActiveSize(item, activeSize);
      if (variant) {
        addToCart({
          menuItemId: String(item.id),
          name: item.name,
          price: variant.price,
          imageUrl: item.imageUrl,
          dietaryPreference: item.dietaryPreference,
          size: variant.size
        });
        return;
      }
    }

    if (Array.isArray(item.quantities) && item.quantities.length > 1) {
      setSizeSelectModalItem(item);
      return;
    }

    if (Array.isArray(item.quantities) && item.quantities.length === 1) {
      const q = item.quantities[0];
      addToCart({
        menuItemId: String(item.id),
        name: item.name,
        price: q.price || item.price,
        imageUrl: item.imageUrl,
        dietaryPreference: item.dietaryPreference,
        size: q.size || null
      });
      return;
    }

    addToCart({
      menuItemId: String(item.id),
      name: item.name,
      price: item.price,
      imageUrl: item.imageUrl,
      dietaryPreference: item.dietaryPreference,
      size: null
    });
  };

  const isCategoryMatchingDiet = (cat, diet) => {
    if (!diet || diet === 'ALL') return true;
    const cType = (cat.type || '').toLowerCase();
    const cName = (cat.name || '').toLowerCase();
    const isCatNonVeg = cType === 'non-veg' || cName.includes('non-veg') || cName.includes('non veg') || cName.includes('nonveg');

    if (diet === 'VEG') {
      return !isCatNonVeg;
    }

    if (diet === 'NON_VEG') {
      return isCatNonVeg;
    }

    return true;
  };

  const itemMatchesDiet = (pref, diet) => {
    if (!diet || diet === 'ALL') return true;
    const p = (pref || '').toUpperCase();
    const isNonVeg = p.includes('NON');
    if (diet === 'VEG') return !isNonVeg;
    if (diet === 'NON_VEG') return isNonVeg;
    return true;
  };

  const itemMatchesSize = (item, sizeFilterId) => {
    if (!sizeFilterId || sizeFilterId === 'ALL') return true;
    const filter = SIZE_FILTERS.find(f => f.id === sizeFilterId);
    if (!filter || !filter.keywords) return true;

    if (Array.isArray(item.quantities) && item.quantities.length > 0) {
      const hasSize = item.quantities.some(q => {
        if (!q || !q.size) return false;
        const s = q.size.trim().toLowerCase();
        return filter.keywords.some(kw => s.includes(kw));
      });
      if (hasSize) return true;
    }

    const nameLower = (item.name || '').toLowerCase();
    const descLower = (item.description || '').toLowerCase();
    return filter.keywords.some(kw => nameLower.includes(kw) || descLower.includes(kw));
  };

  const filteredCategories = categories.map(cat => ({
    ...cat,
    items: (cat.items || []).filter(item => {
      const matchesSearch = !search || 
        item.name.toLowerCase().includes(search.toLowerCase()) || 
        (item.description || '').toLowerCase().includes(search.toLowerCase());
      const matchesDiet = selectedCategory ? true : itemMatchesDiet(item.dietaryPreference, activeDiet);
      const matchesSize = itemMatchesSize(item, activeSize);
      return matchesSearch && matchesDiet && matchesSize;
    })
  })).filter(cat => cat.items.length > 0);

  const matchingSearchItems = search.trim() ? categories.flatMap(cat => 
    (cat.items || []).filter(item => {
      const matchesSearch = 
        item.name.toLowerCase().includes(search.toLowerCase()) || 
        (item.description || '').toLowerCase().includes(search.toLowerCase());
      const matchesDiet = itemMatchesDiet(item.dietaryPreference, activeDiet);
      const matchesSize = itemMatchesSize(item, activeSize);
      return matchesSearch && matchesDiet && matchesSize;
    }).map(item => ({ ...item, categoryName: cat.name }))
  ) : [];

  const scrollToCategory = (name) => {
    setActiveCategory(name);
    categoryRefs.current[name]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--color-background)] flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="animate-spin text-[var(--color-primary)] w-8 h-8 mx-auto mb-4" />
          <p className="text-[var(--color-text-muted)] font-serif italic">Curating the menu...</p>
        </div>
      </div>
    );
  }

  if (error) {
    const isPausedError = errorCode === 'RESTAURANT_UNAVAILABLE' || errorCode === 'RESTAURANT_PAUSED' || errorCode.startsWith('SUBSCRIPTION_');
    if (isPausedError) {
      return (
        <div className="min-h-dvh bg-[var(--color-background)] flex flex-col items-center justify-center p-6 text-center">
          <div className="bg-white rounded-[var(--radius-sm)] shadow-sm border border-[var(--color-border)] p-8 max-w-sm w-full">
            <p className="text-lg sm:text-xl text-[var(--color-text)] font-semibold leading-relaxed mb-6">
              This restaurant has been paused. Contact admin to resume.
            </p>
            <button
              onClick={() => window.location.reload()}
              className="bg-[var(--color-primary)] text-white px-6 py-2.5 rounded-[var(--radius-sm)] text-sm uppercase tracking-wider font-medium cursor-pointer"
            >
              Try again
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-[var(--color-background)] flex flex-col items-center justify-center p-6 text-center">
        <div className="bg-white rounded-[var(--radius-sm)] shadow-sm border border-[var(--color-border)] p-8 max-w-sm w-full">
          <h2 className="text-xl font-serif text-[var(--color-text)] mb-3">Notice</h2>
          <p className="text-[var(--color-text-muted)] mb-6 font-light">{error}</p>
          <button onClick={() => window.location.reload()} className="bg-[var(--color-primary)] text-white px-6 py-2.5 rounded-[var(--radius-sm)] text-sm uppercase tracking-wider font-medium">Retry</button>
        </div>
      </div>
    );
  }

  const renderSizeFilterButtons = () => (
    <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide py-1">
      {SIZE_FILTERS.map(btn => {
        const isActive = activeSize === btn.id;
        return (
          <button
            key={btn.id}
            type="button"
            onClick={() => setActiveSize(btn.id)}
            className={`flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all border cursor-pointer ${
              isActive
                ? 'bg-emerald-800 text-white border-emerald-800 shadow-xs'
                : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50 hover:border-gray-300'
            }`}
          >
            <span>{btn.label}</span>
          </button>
        );
      })}
    </div>
  );

  const renderDishItem = (item, categoryName = null) => {
    const variant = getItemVariantForActiveSize(item, activeSize);
    const hasMultipleSizes = Array.isArray(item.quantities) && item.quantities.length > 1;
    const singlePortion = (!hasMultipleSizes && Array.isArray(item.quantities) && item.quantities.length === 1) ? item.quantities[0] : null;

    const displayPrice = variant ? variant.price : (singlePortion ? singlePortion.price : item.price);
    const displaySizeLabel = variant ? variant.size : (singlePortion ? singlePortion.size : null);

    const totalDishQty = getItemQty(item.id);
    const activePortionSize = variant ? variant.size : (singlePortion ? singlePortion.size : null);
    const portionQty = activePortionSize ? getItemQty(item.id, activePortionSize) : totalDishQty;

    return (
      <div key={`${item.id}_${displaySizeLabel || 'default'}`} className="bg-white border border-[var(--color-border)] rounded-xl flex gap-3 p-3 items-center shadow-xs">
        <div className="w-16 h-16 rounded-lg overflow-hidden shrink-0 bg-gray-50 border border-gray-100 relative">
          <img
            src={item.imageUrl || `https://placehold.co/96x96/f5f5f4/1c1917?text=${encodeURIComponent(item.name[0])}`}
            alt={item.name}
            className="w-full h-full object-cover"
          />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 mb-0.5">
            <h4 className="font-serif font-bold text-sm text-[var(--color-text)] truncate">{item.name}</h4>
            {item.dietaryPreference && (
              <span className={`w-2 h-2 rounded-full shrink-0 ${
                (item.dietaryPreference || '').toUpperCase().includes('NON')
                  ? 'bg-red-600'
                  : 'bg-green-600'
              }`} />
            )}
          </div>
          {categoryName && (
            <div className="text-[11px] text-gray-500 font-medium truncate mb-1">
              {categoryName}
            </div>
          )}
          <div className="flex items-center gap-1.5 mb-1 flex-wrap">
            <p className="text-xs font-bold text-[var(--color-text)]">₹{displayPrice}</p>
            {displaySizeLabel ? (
              <span className="text-[9px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-800 border border-emerald-200 px-1.5 py-0.5 rounded">
                {displaySizeLabel}
              </span>
            ) : (activeSize === 'ALL' && hasMultipleSizes && (
              <span className="text-[10px] text-gray-400 font-medium">
                ({item.quantities.length} sizes)
              </span>
            ))}
          </div>

          {/* Quick clickable size chips when on ALL view */}
          {activeSize === 'ALL' && hasMultipleSizes && (
            <div className="flex flex-wrap gap-1 mt-1">
              {item.quantities.map((q, qIdx) => {
                const qQty = getItemQty(item.id, q.size);
                return qQty > 0 ? (
                  <div
                    key={qIdx}
                    className="inline-flex items-center gap-1 text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-300 rounded px-1.5 py-0.5"
                  >
                    <span>{q.size}: ₹{q.price}</span>
                    <div className="flex items-center gap-1 ml-0.5 bg-white border border-emerald-200 rounded px-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          updateQuantity(String(item.id), qQty - 1, q.size);
                        }}
                        className="text-emerald-700 hover:text-emerald-950 font-bold px-0.5 hover:bg-emerald-100 rounded transition-colors cursor-pointer"
                        title={`Decrease ${q.size}`}
                      >
                        <Minus size={9} />
                      </button>
                      <span className="font-bold text-[10px] min-w-[12px] text-center">{qQty}</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          updateQuantity(String(item.id), qQty + 1, q.size);
                        }}
                        className="text-emerald-700 hover:text-emerald-950 font-bold px-0.5 hover:bg-emerald-100 rounded transition-colors cursor-pointer"
                        title={`Increase ${q.size}`}
                      >
                        <Plus size={9} />
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    key={qIdx}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleAdd(item, q.size, q.price);
                    }}
                    className="text-[10px] font-medium bg-gray-50 hover:bg-emerald-50 text-gray-700 hover:text-emerald-800 border border-gray-200 hover:border-emerald-300 px-1.5 py-0.5 rounded transition-all active:scale-95 cursor-pointer"
                    title={`Add ${q.size} (₹${q.price})`}
                  >
                    {q.size}: ₹{q.price} <span className="font-bold text-emerald-700">+</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="shrink-0">
          {activeSize === 'ALL' && hasMultipleSizes ? (
            totalDishQty === 0 ? (
              <button
                onClick={() => setSizeSelectModalItem(item)}
                className="flex items-center gap-1 bg-white border border-emerald-700 text-emerald-800 font-bold px-3 py-1 rounded-lg text-xs hover:bg-emerald-700 hover:text-white transition-colors shadow-xs cursor-pointer"
              >
                <Plus size={12} /> Add
              </button>
            ) : (
              <button
                onClick={() => setSizeSelectModalItem(item)}
                className="flex items-center gap-1.5 bg-emerald-50 hover:bg-emerald-100 border border-emerald-700 text-emerald-800 font-bold px-2.5 py-1 rounded-lg text-xs transition-colors shadow-xs cursor-pointer"
                title="View and adjust sizes"
              >
                <span className="w-4 h-4 rounded-full bg-emerald-700 text-white flex items-center justify-center text-[10px] font-bold">
                  {totalDishQty}
                </span>
                <span>Sizes</span>
              </button>
            )
          ) : portionQty === 0 ? (
            <button
              onClick={() => handleAdd(item, activePortionSize, variant?.price || singlePortion?.price || item.price)}
              className="flex items-center gap-1 bg-white border border-emerald-700 text-emerald-800 font-bold px-3 py-1 rounded-lg text-xs hover:bg-emerald-700 hover:text-white transition-colors shadow-xs cursor-pointer"
            >
              <Plus size={12} /> Add
            </button>
          ) : (
            <div className="flex items-center gap-2 border border-emerald-700 bg-emerald-50/50 rounded-lg text-emerald-800 px-1 py-0.5">
              <button
                onClick={() => updateQuantity(String(item.id), portionQty - 1, activePortionSize)}
                className="p-1 hover:bg-emerald-100 rounded transition-colors cursor-pointer"
                title="Decrease"
              >
                <Minus size={11} />
              </button>
              <span className="font-bold text-xs w-3 text-center">{portionQty}</span>
              <button
                onClick={() => updateQuantity(String(item.id), portionQty + 1, activePortionSize)}
                className="p-1 hover:bg-emerald-100 rounded transition-colors cursor-pointer"
                title="Increase"
              >
                <Plus size={11} />
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  const tableLabel = session?.table?.tableNumber ? `Table ${session.table.tableNumber}` : null;

  return (
    <div className="min-h-screen bg-[var(--color-background)] max-w-md md:max-w-4xl lg:max-w-6xl mx-auto relative shadow-2xl pb-28">
      {/* ── Header ── */}
      <header className="bg-white px-3 sm:px-4 py-3 sticky top-0 z-20 border-b border-[var(--color-border)] shadow-xs">
        <div className="flex justify-between items-center gap-2 min-h-[36px]">
          {isSearchOpen ? (
            <div className="flex items-center gap-2 w-full animate-in fade-in duration-150">
              <div className="relative flex-1">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-emerald-600 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Escape') {
                      setIsSearchOpen(false);
                      setSearch('');
                    }
                  }}
                  placeholder="Search dishes, drinks..."
                  className="w-full bg-gray-50 focus:bg-white border border-gray-200 focus:border-green-600 rounded-full pl-9 pr-8 py-1.5 text-xs text-gray-800 placeholder:text-gray-400 focus:outline-none focus:ring-1 focus:ring-green-600 transition-all font-medium"
                />
                {search && (
                  <button 
                    type="button"
                    onClick={() => {
                      setSearch('');
                      searchInputRef.current?.focus();
                    }} 
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-0.5 rounded-full cursor-pointer"
                    title="Clear search"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsSearchOpen(false);
                  setSearch('');
                }}
                className="px-2.5 py-1 text-xs font-semibold text-gray-500 hover:text-gray-800 rounded-lg hover:bg-gray-100 transition-colors shrink-0 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                {selectedCategory ? (
                  <button 
                    onClick={() => {
                      setSelectedCategory(null);
                      setActiveSize('ALL');
                    }} 
                    className="p-1.5 -ml-1 hover:bg-[var(--color-background)] rounded-[var(--radius-sm)] transition-colors shrink-0 cursor-pointer"
                  >
                    <ArrowLeft size={20} className="text-[var(--color-text)]" />
                  </button>
                ) : (
                  <button 
                    onClick={() => setIsSidebarOpen(true)} 
                    className="p-1.5 -ml-1 hover:bg-[var(--color-background)] rounded-[var(--radius-sm)] transition-colors shrink-0 cursor-pointer"
                  >
                    <MenuIcon size={20} className="text-[var(--color-text)]" />
                  </button>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-col">
                    <h1 className="text-sm sm:text-base font-serif font-bold text-[var(--color-text)] leading-tight tracking-wide truncate">
                      {selectedCategory || restaurant?.name || 'Menu'}
                    </h1>
                    {!selectedCategory && restaurant?.subtitle && (
                      <span className="text-[10px] text-[var(--color-text-muted)] font-medium uppercase tracking-widest truncate mt-0.5">
                        {restaurant.subtitle}
                      </span>
                    )}
                  </div>
                  {tableLabel && !selectedCategory && (
                    <span className="text-[9px] bg-[var(--color-background)] border border-[var(--color-border)] text-[var(--color-text)] font-semibold px-1.5 py-0.5 mt-0.5 inline-block uppercase tracking-wider rounded-xs">
                      {tableLabel}
                    </span>
                  )}
                </div>
              </div>

              {/* Search icon button */}
              <button
                type="button"
                id="search-toggle-btn"
                onClick={() => {
                  setIsSearchOpen(true);
                  setTimeout(() => searchInputRef.current?.focus(), 50);
                }}
                className="p-2 text-gray-600 hover:text-green-700 hover:bg-gray-100 rounded-full transition-colors shrink-0 cursor-pointer"
                title="Search dishes"
                aria-label="Search dishes"
              >
                <Search size={18} />
              </button>

              {/* My Orders icon button with live badge */}
              <Link
                to="/orders"
                id="orders-header-btn"
                className="relative p-2 text-gray-600 hover:text-emerald-700 hover:bg-gray-100 rounded-full transition-colors shrink-0 cursor-pointer"
                title="My Orders"
                aria-label="My Orders"
              >
                <Receipt size={18} />
                {liveOrdersCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-600 text-[10px] font-extrabold text-white shadow-xs animate-pulse">
                    {liveOrdersCount}
                  </span>
                )}
              </Link>
            </>
          )}
        </div>
      </header>

      {!selectedCategory ? (
        <div className="bg-[var(--color-background)] pb-6">
          {/* Two-Part Promotional Banner (hidden entirely when no active banners) */}
          {(() => {
            if (banners.length === 0) return null;

            const activeBanner = banners[currentBannerIndex] || banners[0];

            const handleBannerClick = () => {
              if (activeBanner.targetUrl) {
                if (activeBanner.targetUrl.startsWith('http')) {
                  window.open(activeBanner.targetUrl, '_blank');
                } else if (categories.some(c => c.name.toLowerCase() === activeBanner.targetUrl.toLowerCase())) {
                  setSelectedCategory(activeBanner.targetUrl);
                }
              }
            };

            return (
              <div className="px-4 pt-3 pb-1">
                <div 
                  onClick={handleBannerClick}
                  className={`relative overflow-hidden rounded-2xl bg-gradient-to-r from-emerald-900 via-emerald-800 to-green-950 text-white shadow-md border border-emerald-700/50 transition-all ${activeBanner.targetUrl ? 'cursor-pointer hover:shadow-lg' : ''}`}
                >
                  <div className="grid grid-cols-12 items-stretch min-h-[135px]">
                    <div className="col-span-7 sm:col-span-8 p-4 sm:p-5 flex flex-col justify-between">
                      <div>
                        {activeBanner.badge && (
                          <span className="inline-block text-[9px] sm:text-[10px] font-black uppercase tracking-wider bg-amber-400 text-amber-950 px-2 py-0.5 rounded-full mb-1.5 shadow-sm">
                            {activeBanner.badge}
                          </span>
                        )}
                        <h2 className="font-serif font-bold text-sm sm:text-lg text-white leading-tight line-clamp-2">
                          {activeBanner.title}
                        </h2>
                        {activeBanner.subtitle && (
                          <p className="text-[11px] sm:text-xs text-emerald-100/90 mt-1 line-clamp-2 font-light leading-snug">
                            {activeBanner.subtitle}
                          </p>
                        )}
                      </div>

                      {activeBanner.buttonText && (
                        <div className="mt-2.5">
                          <span className="inline-flex items-center gap-1 text-[10px] sm:text-xs font-bold bg-white/95 hover:bg-white text-emerald-950 px-2.5 py-1 rounded-md shadow-sm transition-transform active:scale-95">
                            {activeBanner.buttonText} →
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="col-span-5 sm:col-span-4 relative overflow-hidden flex items-center justify-center p-2.5">
                      <div className="w-full h-full min-h-[110px] rounded-xl overflow-hidden relative shadow-inner bg-black/25">
                        <img 
                          src={activeBanner.imageUrl} 
                          alt={activeBanner.title}
                          className="w-full h-full object-cover transform hover:scale-105 transition-transform duration-500"
                          onError={(e) => {
                            e.target.src = 'https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=600&q=80';
                          }}
                        />
                        {activeBanner.rightBadge && (
                          <span className="absolute top-1.5 right-1.5 bg-rose-600 text-white font-extrabold text-[9px] px-1.5 py-0.5 rounded shadow uppercase tracking-wider">
                            {activeBanner.rightBadge}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {banners.length > 1 && (
                    <div className="absolute bottom-1 left-1/2 -translate-x-1/2 flex items-center gap-1.5 z-10 bg-black/30 px-2 py-0.5 rounded-full backdrop-blur-xs">
                      {banners.map((_, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCurrentBannerIndex(idx);
                          }}
                          className={`h-1.5 rounded-full transition-all ${
                            idx === currentBannerIndex ? 'bg-amber-400 w-3.5' : 'bg-white/50 w-1.5 hover:bg-white'
                          }`}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Dietary Buttons */}
          <div className="px-4 pt-3 pb-3">
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide py-1">
              {[
                { id: 'ALL', label: 'All' },
                { id: 'VEG', label: 'Veg', dot: 'bg-green-600' },
                { id: 'NON_VEG', label: 'Non-Veg', dot: 'bg-red-600' }
              ].map(dietBtn => {
                const isActive = activeDiet === dietBtn.id;
                return (
                  <button
                    key={dietBtn.id}
                    onClick={() => setActiveDiet(dietBtn.id)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all border cursor-pointer ${
                      isActive
                        ? 'bg-emerald-800 text-white border-emerald-800 shadow-sm'
                        : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50 hover:border-gray-300'
                    }`}
                  >
                    {dietBtn.dot && (
                      <span className={`w-2 h-2 rounded-full ${dietBtn.dot} shrink-0`} />
                    )}
                    <span>{dietBtn.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Search Results */}
          {search.trim() ? (
            <div className="px-4 pt-2 pb-6">
              <div className="flex justify-between items-center mb-3">
                <h3 className="font-serif font-bold text-sm text-[var(--color-text)]">
                  Dishes matching "{search}" ({matchingSearchItems.length})
                </h3>
                <button 
                  onClick={() => setSearch('')} 
                  className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
                >
                  Clear search
                </button>
              </div>

              {matchingSearchItems.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4">
                  {matchingSearchItems.map(item => renderDishItem(item, item.categoryName))}
                </div>
              ) : (
                <div className="text-center py-10 bg-white rounded-xl border border-dashed border-gray-300 p-6">
                  <Search size={28} className="mx-auto text-gray-300 mb-2" />
                  <p className="font-serif font-bold text-sm text-gray-700">No dishes match "{search}"</p>
                  <p className="text-xs text-gray-400 mt-1">Try another keyword or select another type filter</p>
                </div>
              )}
            </div>
          ) : (
            /* Categories Grid */
            <div className="p-4 sm:p-6 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3 sm:gap-4 mt-1">
              {categories.filter(cat => isCategoryMatchingDiet(cat, activeDiet)).map(cat => {
                const catImage = cat.image || cat.items.find(i => i.imageUrl)?.imageUrl;
                return (
                  <div 
                    key={cat.name} 
                    onClick={() => {
                      setSelectedCategory(cat.name);
                      setActiveSize('ALL');
                    }}
                    className="bg-white rounded-[var(--radius-sm)] border border-[var(--color-border)] p-2 flex flex-col items-center text-center cursor-pointer hover:border-[var(--color-primary-light)] transition-colors group shadow-xs hover:shadow-sm"
                  >
                    <div className="w-full aspect-[4/3] bg-[var(--color-background)] rounded-[var(--radius-sm)] mb-3 overflow-hidden border border-[var(--color-border)]">
                      {catImage ? (
                        <img src={catImage} alt={cat.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[var(--color-text-muted)]">
                          <span className="font-serif text-2xl opacity-50">{cat.name[0]}</span>
                        </div>
                      )}
                    </div>
                    <h3 className="font-serif font-semibold text-[var(--color-text)] text-sm leading-tight tracking-wide">{cat.name}</h3>
                  </div>
                );
              })}
              {categories.filter(cat => isCategoryMatchingDiet(cat, activeDiet)).length === 0 && (
                <div className="col-span-2 text-center py-10 bg-white rounded-xl border border-dashed border-gray-300 p-6">
                  <p className="font-serif font-bold text-sm text-gray-700">No categories found</p>
                  <p className="text-xs text-gray-400 mt-1">No categories match the selected type filter</p>
                  <button onClick={() => setActiveDiet('ALL')} className="mt-3 text-xs text-emerald-700 font-bold hover:underline cursor-pointer">
                    Show all categories
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="bg-[var(--color-background)] pb-6">
          {/* Filters in category view: quantities / sizes only */}
          <div className="bg-white px-4 py-2 sticky top-[57px] z-10 border-b border-[var(--color-border)]">
            {renderSizeFilterButtons()}
          </div>

          {/* Items List */}
          <div className="px-4 sm:px-6 pt-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4">
            {filteredCategories
              .filter(cat => cat.name === selectedCategory)
              .map(cat => cat.items.map(item => renderDishItem(item)))}
            
            {filteredCategories.filter(cat => cat.name === selectedCategory).length === 0 && (
              <div className="text-center py-16 text-[var(--color-text-muted)] border border-[var(--color-border)] bg-white rounded-xl">
                <p className="font-serif text-lg mb-1">No items found</p>
                <p className="text-sm font-light">Try adjusting your portion size filter</p>
                <button
                  onClick={() => setActiveSize('ALL')}
                  className="mt-3 text-xs font-bold text-emerald-700 hover:underline cursor-pointer"
                >
                  Show all sizes
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Size Selection Modal ── */}
      {sizeSelectModalItem && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150">
          <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-gray-100 overflow-hidden flex flex-col max-h-[85vh]">
            <div className="p-4 border-b border-gray-100 flex items-center justify-between bg-gray-50">
              <div>
                <h3 className="font-serif font-bold text-base text-gray-900 leading-tight">
                  {sizeSelectModalItem.name}
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">Select your preferred portion / size</p>
              </div>
              <button
                onClick={() => setSizeSelectModalItem(null)}
                className="p-1.5 rounded-full hover:bg-gray-200 text-gray-500 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-2.5">
              {sizeSelectModalItem.quantities?.map((qtyItem, qIdx) => {
                const qtyInCart = getItemQty(sizeSelectModalItem.id, qtyItem.size);
                return (
                  <div
                    key={qIdx}
                    className="flex items-center justify-between p-3 rounded-xl border border-gray-200 hover:border-emerald-500 hover:bg-emerald-50/30 transition-all bg-white"
                  >
                    <div>
                      <span className="font-bold text-sm text-gray-900 block">{qtyItem.size}</span>
                      <span className="text-xs font-semibold text-emerald-700">₹{qtyItem.price}</span>
                    </div>
                    <div>
                      {qtyInCart === 0 ? (
                        <button
                          onClick={() => handleAdd(sizeSelectModalItem, qtyItem.size, qtyItem.price)}
                          className="flex items-center gap-1 bg-emerald-700 hover:bg-emerald-800 text-white font-bold px-3 py-1.5 rounded-lg text-xs shadow-xs transition-colors cursor-pointer"
                        >
                          <Plus size={12} /> Add
                        </button>
                      ) : (
                        <div className="flex items-center gap-2 border border-emerald-700 bg-emerald-50 rounded-lg text-emerald-800 px-1 py-0.5">
                          <button
                            onClick={() => updateQuantity(String(sizeSelectModalItem.id), qtyInCart - 1, qtyItem.size)}
                            className="p-1 hover:bg-emerald-100 rounded transition-colors cursor-pointer"
                          >
                            <Minus size={12} />
                          </button>
                          <span className="font-bold text-xs w-4 text-center">{qtyInCart}</span>
                          <button
                            onClick={() => updateQuantity(String(sizeSelectModalItem.id), qtyInCart + 1, qtyItem.size)}
                            className="p-1 hover:bg-emerald-100 rounded transition-colors cursor-pointer"
                          >
                            <Plus size={12} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="p-3 bg-gray-50 border-t border-gray-100 flex justify-end">
              <button
                onClick={() => setSizeSelectModalItem(null)}
                className="w-full py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Floating Live Order Tracker Bar ── */}
      {liveOrdersCount > 0 && latestLiveOrder && (
        <div className="fixed bottom-22 left-0 right-0 z-40 px-4 pointer-events-none">
          <div className="w-full max-w-md md:max-w-4xl lg:max-w-6xl mx-auto pointer-events-auto">
            <Link
              to="/orders"
              className="flex items-center justify-between p-3.5 bg-gray-900/95 backdrop-blur-md text-white rounded-2xl shadow-2xl border border-gray-800 hover:bg-black transition-all group"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="relative flex h-3 w-3 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-emerald-400 flex items-center gap-1.5 truncate">
                    <span>Order {latestLiveOrder.orderNumber || ''}</span>
                    <span className="text-[10px] bg-emerald-950 text-emerald-300 px-1.5 py-0.2 rounded font-semibold border border-emerald-800/50">
                      {latestLiveOrder.status}
                    </span>
                  </p>
                  <p className="text-[11px] text-gray-300 truncate">
                    {latestLiveOrder.items?.length || 1} items · Tap to view live progress
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 text-emerald-400 text-xs font-semibold shrink-0 pl-2">
                <span>Track</span>
                <ArrowRight size={14} className="group-hover:translate-x-0.5 transition-transform" />
              </div>
            </Link>
          </div>
        </div>
      )}

      {/* ── Floating Action Buttons (Cart & Call Waiter) ── */}
      <div className="fixed bottom-6 left-0 right-0 z-50 pointer-events-none px-4 flex justify-between">
        <div className="w-full max-w-md md:max-w-4xl lg:max-w-6xl mx-auto flex items-center justify-between">
          {session?.table && (
            <button
              onClick={() => setIsServiceModalOpen(true)}
              aria-label="Call Waiter"
              className="pointer-events-auto flex items-center gap-2 px-3.5 py-3 bg-white/95 backdrop-blur-md border border-emerald-600/30 text-emerald-800 shadow-xl rounded-full text-xs font-bold hover:bg-emerald-50 transition-all hover:scale-105 active:scale-95"
            >
              <span className="relative flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-600"></span>
              </span>
              <Bell size={16} className="text-emerald-600" />
              <span>Call Waiter</span>
            </button>
          )}

          <div className="ml-auto">
            <Link
              to="/cart"
              aria-label="View cart"
              className="pointer-events-auto relative p-4 bg-[var(--color-primary)] text-white shadow-lg hover:bg-[var(--color-primary-light)] transition-colors flex items-center justify-center rounded-none"
            >
              <ShoppingBag size={22} className="text-white" />
              {cartCount > 0 && (
                <span className="absolute top-0 right-0 -mt-2 -mr-2 w-6 h-6 bg-[var(--color-accent)] text-white text-xs flex items-center justify-center font-medium border-2 border-white">
                  {cartCount}
                </span>
              )}
            </Link>
          </div>
        </div>
      </div>

      <CustomerSidebar 
        isOpen={isSidebarOpen} 
        onClose={() => setIsSidebarOpen(false)} 
        tableLabel={tableLabel} 
        onOpenServiceRequest={() => setIsServiceModalOpen(true)}
      />

      <ServiceRequestModal
        isOpen={isServiceModalOpen}
        onClose={() => setIsServiceModalOpen(false)}
      />

    </div>
  );
}

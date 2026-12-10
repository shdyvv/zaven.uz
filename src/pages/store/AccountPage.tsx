import React, { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  User,
  Phone,
  MapPin,
  Package,
  Plus,
  Edit3,
  Trash2,
  CheckCircle2,
  RotateCcw,
  ChevronRight,
  Clock,
  CreditCard,
  Send,
  RefreshCw,
  AlertCircle,
  ExternalLink,
  ShoppingBag,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useThemeLanguage } from '../../context/ThemeLanguageContext';
import { getPublicTelegramBotUrl, isTelegramMiniApp } from '../../lib/telegram';
import { CustomerAddress, Order, OrderStatus } from '../../types';
import {
  formatUZS,
  formatOrderNumber,
  formatUzbekPhone,
  isValidUzbekPhone,
  formatDateUz,
  normalizeTelegramUsername,
  isValidTelegramUsername,
} from '../../utils/format';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Input, Select } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { EmptyState } from '../../components/ui/EmptyState';
import {
  ConfirmedMapLocationPayload,
  DeliveryMapModal,
} from '../../components/checkout/DeliveryMapModal';
import { UZBEKISTAN_REGIONS } from '../../utils/uzbekistanLocations';

type AccountTab = 'orders' | 'addresses';

const getPublicTelegramProfileUrl = (username?: string): string | null => {
  if (!username) return null;
  const clean = username.trim().replace(/^@+/, '');
  if (!/^[A-Za-z0-9_]{5,32}$/.test(clean)) return null;
  return `https://t.me/${clean}`;
};

const ORDER_STATUS_META: Record<
  OrderStatus,
  {
    label: string;
    badgeVariant:
      | 'info'
      | 'gold'
      | 'warning'
      | 'success'
      | 'danger'
      | 'neutral';
    stepIndex: number;
  }
> = {
  new: { label: 'Yangi / Новый / New', badgeVariant: 'info', stepIndex: 1 },
  confirmed: {
    label: 'Tasdiqlandi / Подтвержден / Confirmed',
    badgeVariant: 'gold',
    stepIndex: 2,
  },
  preparing: {
    label: 'Tayyorlanmoqda / Сборка / Preparing',
    badgeVariant: 'warning',
    stepIndex: 3,
  },
  shipped: {
    label: 'Yoʻlda / В пути / Shipped',
    badgeVariant: 'info',
    stepIndex: 4,
  },
  delivered: {
    label: 'Yetkazildi / Доставлен / Delivered',
    badgeVariant: 'success',
    stepIndex: 5,
  },
  cancelled: {
    label: 'Bekor qilindi / Отменен / Cancelled',
    badgeVariant: 'danger',
    stepIndex: 0,
  },
};

export const AccountPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    currentCustomer,
    isCustomerAuthRestoring,
    customerAuthRestoreFailed,
    customerAuthError,
    customerProfileSyncError,
    clearCustomerAuthError,
    orders,
    products,
    storeSettings,
    retryTelegramMiniAppAuth,
    updateCustomerProfile,
    addToCart,
  } = useStore();
  const { t } = useThemeLanguage();

  const inTelegramMiniApp = isTelegramMiniApp();
  const isVerifiedTelegramCustomer = Boolean(currentCustomer?.telegramVerified);
  const telegramBotUrl = useMemo(() => {
    const configured = getPublicTelegramBotUrl();
    if (configured) return configured;
    const handle = (storeSettings.supportTelegram || '').trim().replace(/^@+/, '');
    return handle ? `https://t.me/${handle}` : '';
  }, [storeSettings.supportTelegram]);
  const telegramProfileUrl = useMemo(
    () => getPublicTelegramProfileUrl(currentCustomer?.telegramUsername),
    [currentCustomer?.telegramUsername]
  );

  const [activeTab, setActiveTab] = useState<AccountTab>('orders');
  const [isRetryingTelegram, setIsRetryingTelegram] = useState(false);

  // Profile Edit State
  const [profileName, setProfileName] = useState<string>('');
  const [profilePhone, setProfilePhone] = useState<string>('');
  const [profileTelegram, setProfileTelegram] = useState<string>('');
  const [isProfileEditorOpen, setIsProfileEditorOpen] = useState(false);
  const [profileError, setProfileError] = useState<string>('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);

  // Saved Addresses Modal State
  const [isAddressModalOpen, setIsAddressModalOpen] = useState<boolean>(false);
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [addrTitle, setAddrTitle] = useState<string>('');
  const [addrRegion, setAddrRegion] = useState<string>('Toshkent shahri');
  const [addrDistrict, setAddrDistrict] = useState<string | undefined>();
  const [addrLine, setAddrLine] = useState<string>('');
  const [addrCoordinates, setAddrCoordinates] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [isAddressMapOpen, setIsAddressMapOpen] = useState(false);
  const [addrDefault, setAddrDefault] = useState<boolean>(false);
  const [addressActionError, setAddressActionError] = useState('');
  const [isSavingAddress, setIsSavingAddress] = useState(false);
  const [deletingAddressId, setDeletingAddressId] = useState<string | null>(null);

  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);

  const enabledRegions = useMemo(
    () => storeSettings.delivery.regions.filter((r) => r.isEnabled),
    [storeSettings.delivery.regions]
  );

  useEffect(() => {
    if (currentCustomer) {
      setProfileName(currentCustomer.fullName);
      setProfilePhone(currentCustomer.phone || '+998 ');
      setProfileTelegram(currentCustomer.telegramUsername || '');
    }
  }, [currentCustomer]);

  const customerOrders = useMemo(() => {
    if (!currentCustomer) return [];
    const cleanCustomerPhone = currentCustomer.phone.replace(/\D/g, '');

    return orders
      .filter((o) => {
        if (o.customerId && o.customerId === currentCustomer.id) return true;
        if (
          cleanCustomerPhone.length >= 9 &&
          o.customerPhone.replace(/\D/g, '') === cleanCustomerPhone
        ) {
          return true;
        }
        return false;
      })
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
  }, [currentCustomer, orders]);

  useEffect(() => {
    if (!selectedOrder) return;
    const latestOrder = orders.find(
      (order) =>
        order.id === selectedOrder.id ||
        order.orderNumber === selectedOrder.orderNumber
    );
    if (latestOrder && latestOrder !== selectedOrder) {
      setSelectedOrder(latestOrder);
    }
  }, [orders, selectedOrder]);

  useEffect(() => {
    if (!inTelegramMiniApp || isCustomerAuthRestoring) {
      return;
    }
    const needsRefresh =
      !isVerifiedTelegramCustomer || !String(currentCustomer?.phone || '').trim();
    if (!needsRefresh) return;

    let requestInFlight = false;
    let lastAttemptAt = 0;
    const recheckOnReturn = () => {
      if (
        document.visibilityState !== 'visible' ||
        requestInFlight ||
        Date.now() - lastAttemptAt < 1500
      ) {
        return;
      }

      requestInFlight = true;
      lastAttemptAt = Date.now();
      void retryTelegramMiniAppAuth()
        .catch(() => undefined)
        .finally(() => {
          requestInFlight = false;
        });
    };

    window.addEventListener('focus', recheckOnReturn);
    document.addEventListener('visibilitychange', recheckOnReturn);
    return () => {
      window.removeEventListener('focus', recheckOnReturn);
      document.removeEventListener('visibilitychange', recheckOnReturn);
    };
  }, [
    inTelegramMiniApp,
    isVerifiedTelegramCustomer,
    isCustomerAuthRestoring,
    currentCustomer?.phone,
    retryTelegramMiniAppAuth,
  ]);

  if (isCustomerAuthRestoring) {
    return (
      <div className="zaven-page-container flex min-h-56 items-center justify-center py-10">
        <div
          role="status"
          className="flex items-center gap-2 text-sm font-semibold text-gray-600 dark:text-gray-300"
        >
          <RefreshCw className="h-4 w-4 animate-spin" />
          {t('account.restoringSession')}
        </div>
      </div>
    );
  }

  const handleRetryTelegram = async () => {
    setIsRetryingTelegram(true);
    clearCustomerAuthError();
    try {
      await retryTelegramMiniAppAuth();
    } finally {
      setIsRetryingTelegram(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError('');

    if (isVerifiedTelegramCustomer) {
      setProfileError('Telegram profil maʼlumotlarini kabinetdan tahrirlab bo‘lmaydi.');
      return;
    }

    if (profileName.trim().length < 2) {
      setProfileError(t('cart.fullName'));
      return;
    }
    if (!isValidUzbekPhone(profilePhone)) {
      setProfileError('+998 XX XXX-XX-XX');
      return;
    }
    if (!isValidTelegramUsername(profileTelegram)) {
      setProfileError(t('cart.telegramInvalidError'));
      return;
    }

    setIsSavingProfile(true);
    setProfileSaved(false);
    try {
      const profileResult = await updateCustomerProfile(
        {
          fullName: profileName.trim(),
          phone: profilePhone.trim(),
          telegramUsername: normalizeTelegramUsername(profileTelegram),
        },
        { suppressSuccessToast: true }
      );
      if (!profileResult.ok) {
        setProfileError(
          profileResult.error || 'Profilni saqlab boʻlmadi. Qayta urinib koʻring.'
        );
        return;
      }

      setProfileSaved(true);
      setIsProfileEditorOpen(false);
    } catch {
      setProfileError(
        'Profilni saqlashda xatolik yuz berdi. Maʼlumotlar oynada qoldi; qayta urinib koʻring.'
      );
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleOpenAddressModal = (address?: CustomerAddress) => {
    setAddressActionError('');
    if (address) {
      setEditingAddressId(address.id);
      setAddrTitle(address.title);
      setAddrRegion(address.region);
      setAddrDistrict(address.district);
      setAddrLine(address.addressLine);
      setAddrCoordinates(address.locationCoordinates || null);
      setAddrDefault(address.isDefault);
    } else {
      setEditingAddressId(null);
      setAddrTitle('');
      setAddrRegion(enabledRegions[0]?.regionName || 'Toshkent shahri');
      setAddrDistrict(undefined);
      setAddrLine('');
      setAddrCoordinates(null);
      setAddrDefault(
        !currentCustomer || currentCustomer.addresses.length === 0
      );
    }
    setIsAddressModalOpen(true);
  };

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddressActionError('');
    if (isSavingAddress) return;
    if (!currentCustomer) {
      setAddressActionError('Manzilni saqlash uchun Telegram orqali kiring.');
      return;
    }
    if (!addrTitle.trim() || !addrLine.trim()) {
      setAddressActionError('Manzil nomi va ko‘cha/uy manzilini kiriting.');
      return;
    }

    const existingList = currentCustomer.addresses || [];
    let updatedAddresses: CustomerAddress[];

    if (editingAddressId) {
      updatedAddresses = existingList.map((item) =>
        item.id === editingAddressId
          ? {
              ...item,
              title: addrTitle.trim(),
              region: addrRegion,
              district: addrDistrict,
              addressLine: addrLine.trim(),
              locationCoordinates: addrCoordinates || undefined,
              isDefault: addrDefault,
            }
          : addrDefault
          ? { ...item, isDefault: false }
          : item
      );
    } else {
      const newAddress: CustomerAddress = {
        id: `addr-${Date.now()}`,
        title: addrTitle.trim(),
        region: addrRegion,
        district: addrDistrict,
        addressLine: addrLine.trim(),
        locationCoordinates: addrCoordinates || undefined,
        isDefault: addrDefault || existingList.length === 0,
      };
      updatedAddresses = newAddress.isDefault
        ? [
            newAddress,
            ...existingList.map((item) => ({ ...item, isDefault: false })),
          ]
        : [...existingList, newAddress];
    }

    setIsSavingAddress(true);
    try {
      const result = await updateCustomerProfile(
        { addresses: updatedAddresses },
        { suppressSuccessToast: true }
      );
      if (!result.ok) {
        setAddressActionError(
          result.error || 'Manzil saqlanmadi. Qayta urinib ko‘ring.'
        );
        return;
      }
      setIsAddressModalOpen(false);
      setIsAddressMapOpen(false);
    } catch {
      setAddressActionError(
        'Manzil saqlanmadi. Internetni tekshirib, qayta urinib ko‘ring.'
      );
    } finally {
      setIsSavingAddress(false);
    }
  };

  const handleAddressMapConfirm = ({
    coords,
    reverseGeocodedAddress,
    matchedRegion,
    matchedDistrict,
  }: ConfirmedMapLocationPayload) => {
    setAddrCoordinates(coords);
    if (reverseGeocodedAddress) setAddrLine(reverseGeocodedAddress);
    if (matchedRegion) setAddrRegion(matchedRegion.nameUz);
    setAddrDistrict(matchedDistrict || undefined);
    setIsAddressMapOpen(false);
  };

  const handleDeleteAddress = async (addressId: string) => {
    if (!currentCustomer || deletingAddressId) return;
    setAddressActionError('');
    setDeletingAddressId(addressId);
    try {
      const remaining = currentCustomer.addresses.filter(
        (a) => a.id !== addressId
      );
      if (
        currentCustomer.addresses.find((a) => a.id === addressId)?.isDefault &&
        remaining.length > 0
      ) {
        remaining[0] = { ...remaining[0], isDefault: true };
      }
      const result = await updateCustomerProfile(
        { addresses: remaining },
        { suppressSuccessToast: true }
      );
      if (!result.ok) {
        setAddressActionError(
          result.error || 'Manzil o‘chirilmadi. Qayta urinib ko‘ring.'
        );
      }
    } catch {
      setAddressActionError(
        'Manzil o‘chirilmadi. Internetni tekshirib, qayta urinib ko‘ring.'
      );
    } finally {
      setDeletingAddressId(null);
    }
  };

  const handleReorder = (order: Order) => {
    order.items.forEach((item) => {
      const liveProduct = products.find((p) => p.id === item.productId);
      if (
        liveProduct &&
        liveProduct.status === 'active' &&
        liveProduct.stock > 0
      ) {
        addToCart(liveProduct.id, Math.min(liveProduct.stock, item.quantity));
      }
    });
    setSelectedOrder(null);
    navigate('/cart');
  };

  // ===========================================================================
  // GUEST / UNVERIFIED CABINET VIEW (No email/password UI)
  // ===========================================================================
  if (!isVerifiedTelegramCustomer || !currentCustomer) {
    return (
      <div className="zaven-page-container py-6 sm:py-12">
        <div className="mx-auto max-w-xl overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-card dark:border-[#28453B] dark:bg-[#12211C]">
          <div className="space-y-2 bg-[#0F3D2E] px-4 py-5 text-white sm:px-6">
            <div className="inline-flex items-center gap-2 rounded-full bg-[#C89D54]/20 px-3 py-1 text-[11px] font-extrabold text-[#F3D79B]">
              <Send className="h-3.5 w-3.5" />
              <span>ZAVEN Telegram Mini App</span>
            </div>
            <h1 className="text-xl font-extrabold leading-tight text-white sm:text-2xl">
              {inTelegramMiniApp
                ? 'Telegram sessiyasini tasdiqlash'
                : 'Kabinet Telegram orqali ochiladi'}
            </h1>
            <p className="text-xs leading-relaxed text-emerald-100/90 sm:text-sm">
              {inTelegramMiniApp
                ? 'Botda telefon raqamingizni ulashganingizdan keyin kabinet avtomatik ochiladi. Xatolik ko‘rinsa, qayta urinib ko‘ring.'
                : 'Brauzerda mahsulotlarni koʻrishingiz va savatga qoʻshishingiz mumkin. Buyurtmalar tarixi, saqlangan manzillar va xaridni rasmiylashtirish uchun ZAVEN ilovasini Telegramda oching.'}
            </p>
          </div>

          <div className="space-y-4 p-4 sm:p-6">
            {(customerAuthError || customerProfileSyncError || customerAuthRestoreFailed) && (
              <div
                role="alert"
                className="flex min-w-0 items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs font-semibold text-red-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="min-w-0 break-words leading-relaxed [overflow-wrap:anywhere]">
                  {customerAuthError ||
                    customerProfileSyncError ||
                    t('account.sessionRestoreError')}
                </span>
              </div>
            )}

            {inTelegramMiniApp ? (
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <Button
                  type="button"
                  variant="primary"
                  size="lg"
                  fullWidth
                  isLoading={isRetryingTelegram}
                  disabled={isRetryingTelegram}
                  leftIcon={<RefreshCw className="h-4 w-4 text-[#C89D54]" />}
                  onClick={handleRetryTelegram}
                >
                  Qayta tekshirish
                </Button>
                {telegramBotUrl && <a
                  href={telegramBotUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg border border-gray-300 bg-surface-card px-4 py-2.5 text-sm font-semibold text-gray-800 transition-colors hover:border-brand-green dark:border-[#2F5246] dark:bg-[#12211C] dark:text-gray-100"
                >
                  <Send className="h-4 w-4 text-brand-green" />
                  <span>Telegramda ochish</span>
                </a>}
              </div>
            ) : (
              <div className="space-y-3">
                {telegramBotUrl ? <a
                  href={telegramBotUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/30 bg-[#0F3D2E] px-5 py-3 text-sm font-extrabold text-white shadow-sm transition-colors hover:bg-[#16533F] active:bg-[#09261C] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C89D54]"
                >
                  <Send className="h-4 w-4 text-[#C89D54] shrink-0" />
                  <span>Telegramda ochish</span>
                  <ExternalLink className="h-4 w-4 shrink-0 opacity-80" />
                </a> : (
                  <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm font-medium text-amber-900">
                    Telegram bot havolasi hali sozlanmagan.
                  </p>
                )}

                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  fullWidth
                  leftIcon={<ShoppingBag className="h-4 w-4" />}
                  onClick={() => navigate('/catalog')}
                >
                  Katalogni koʻrish
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ===========================================================================
  // VERIFIED TELEGRAM CABINET DASHBOARD
  // ===========================================================================
  return (
    <div className="zaven-page-container py-5 sm:py-8 space-y-6 sm:space-y-8">
      {customerProfileSyncError && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs font-semibold text-amber-900 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span className="min-w-0 break-words leading-relaxed [overflow-wrap:anywhere]">
              {customerProfileSyncError}
            </span>
          </div>
          {inTelegramMiniApp && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={handleRetryTelegram}
            >
              Qayta urinish
            </Button>
          )}
        </div>
      )}

      {/* Verified Telegram Customer Header Card */}
      <div className="bg-white dark:bg-[#12211C] rounded-2xl border border-gray-200 dark:border-[#28453B] p-4 sm:p-6 shadow-card flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          {currentCustomer.telegramPhotoUrl ? (
            <img
              src={currentCustomer.telegramPhotoUrl}
              alt={currentCustomer.fullName}
              className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl object-cover border border-[#C89D54]/50 shrink-0"
            />
          ) : (
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-[#0F3D2E] text-[#C89D54] flex items-center justify-center font-extrabold text-xl shrink-0">
              {(currentCustomer.fullName || 'Z').charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {telegramProfileUrl ? (
                <a
                  href={telegramProfileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-lg sm:text-2xl font-extrabold text-gray-900 dark:text-gray-100 truncate hover:text-brand-green dark:hover:text-[#E5C992] hover:underline"
                >
                  {currentCustomer.fullName}
                </a>
              ) : (
                <h1 className="text-lg sm:text-2xl font-extrabold text-gray-900 dark:text-gray-100 truncate">
                  {currentCustomer.fullName}
                </h1>
              )}
              <Badge variant="success" size="sm">
                <CheckCircle2 className="w-3 h-3 mr-1" />
                Telegram orqali tasdiqlangan
              </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-gray-300 mt-0.5">
              {currentCustomer.phone && <span>{currentCustomer.phone}</span>}
              {currentCustomer.telegramUsername &&
                (telegramProfileUrl ? (
                  <a
                    href={telegramProfileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-brand-green dark:text-[#E5C992] font-semibold hover:underline"
                  >
                    {currentCustomer.phone ? '• ' : ''}
                    {currentCustomer.telegramUsername}
                  </a>
                ) : (
                  <span className="text-brand-green font-semibold">
                    {currentCustomer.phone ? '• ' : ''}
                    {currentCustomer.telegramUsername}
                  </span>
                ))}
            </div>
            {profileSaved && (
              <p
                role="status"
                className="mt-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
              >
                {t('account.savedSuccess')}
              </p>
            )}
          </div>
        </div>

        {!isVerifiedTelegramCustomer && (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              aria-label={t('account.editProfile')}
              title={t('account.editProfile')}
              onClick={() => {
                setProfileName(currentCustomer.fullName);
                setProfilePhone(currentCustomer.phone || '+998 ');
                setProfileTelegram(currentCustomer.telegramUsername || '');
                setIsProfileEditorOpen(true);
                setProfileError('');
                setProfileSaved(false);
              }}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-gray-200 px-3 text-sm font-bold text-gray-700 hover:border-brand-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold dark:border-[#2F5246] dark:text-gray-200"
            >
              <Edit3 className="h-4 w-4" />
              <span>{t('account.editProfile')}</span>
            </button>
          </div>
        )}
      </div>

      {!isVerifiedTelegramCustomer && isProfileEditorOpen && (
        <section className="mt-4 bg-white dark:bg-[#12211C] rounded-2xl border border-gray-200 dark:border-[#28453B] p-5 sm:p-6 shadow-card">
          <form onSubmit={handleSaveProfile} className="max-w-lg space-y-4">
            {profileError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold leading-relaxed text-red-700 break-words"
              >
                {profileError}
              </div>
            )}

            <Input
              label={t('cart.fullName')}
              required
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              leftIcon={<User className="w-4 h-4" />}
            />
            <Input
              label={t('cart.phone')}
              required
              type="tel"
              value={profilePhone}
              onChange={(e) =>
                setProfilePhone(formatUzbekPhone(e.target.value))
              }
              leftIcon={<Phone className="w-4 h-4" />}
            />
            <Input
              label={t('cart.telegramOptional')}
              value={profileTelegram}
              onChange={(e) => setProfileTelegram(e.target.value)}
              placeholder={t('cart.telegramPlaceholder')}
              leftIcon={<Send className="w-4 h-4" />}
            />

            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button
                type="button"
                variant="outline"
                size="md"
                fullWidth
                className="sm:w-auto"
                disabled={isSavingProfile}
                onClick={() => {
                  setIsProfileEditorOpen(false);
                  setProfileError('');
                }}
              >
                {t('footer.cancelBtn')}
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="md"
                fullWidth
                className="sm:w-auto"
                isLoading={isSavingProfile}
              >
                {t('account.saveChanges')}
              </Button>
            </div>
          </form>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="lg:col-span-3 bg-white dark:bg-[#12211C] rounded-xl border border-gray-200 dark:border-[#28453B] p-3 shadow-card space-y-1">
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-sm font-bold transition-colors ${
              activeTab === 'orders'
                ? 'bg-[#0F3D2E] text-white'
                : 'text-gray-700 hover:bg-gray-100'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Package className="w-4 h-4" />
              <span>{t('account.myOrders')}</span>
            </div>
            <span className="text-xs px-2 py-0.5 rounded-full bg-[#C89D54] text-[#09261C] font-extrabold">
              {customerOrders.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('addresses')}
            className={`w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-sm font-bold transition-colors ${
              activeTab === 'addresses'
                ? 'bg-[#0F3D2E] text-white'
                : 'text-gray-700 hover:bg-gray-100'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <MapPin className="w-4 h-4" />
              <span>{t('account.savedAddresses')}</span>
            </div>
            <span className="text-xs px-2 py-0.5 rounded-full bg-[#C89D54] text-[#09261C] font-extrabold">
              {currentCustomer.addresses.length}
            </span>
          </button>
        </aside>

        {/* Tappable Order Cards & Saved Addresses */}
        <div className="lg:col-span-9">
          {activeTab === 'orders' && (
            <div className="space-y-3.5">
              {customerOrders.length > 0 ? (
                customerOrders.map((order) => {
                  const statusMeta = ORDER_STATUS_META[order.status];
                  const totalUnits = order.items.reduce(
                    (s, i) => s + i.quantity,
                    0
                  );

                  return (
                    <article
                      key={order.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedOrder(order)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedOrder(order);
                        }
                      }}
                      className="group cursor-pointer bg-white dark:bg-[#12211C] rounded-2xl border border-gray-200 dark:border-[#28453B] hover:border-brand-green dark:hover:border-brand-gold overflow-hidden shadow-card transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold"
                    >
                      <div className="px-4 py-3 sm:px-5 sm:py-3.5 bg-gray-50 dark:bg-[#162923] border-b border-gray-200 dark:border-[#28453B] flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="font-mono text-sm font-extrabold text-brand-green group-hover:underline">
                            #{formatOrderNumber(order.orderNumber)}
                          </span>
                          <span className="text-xs text-gray-500">
                            • {formatDateUz(order.createdAt, true)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant={statusMeta.badgeVariant} size="sm">
                            {statusMeta.label}
                          </Badge>
                          {order.paymentVerificationStatus ===
                            'pending_verification' && (
                            <Badge variant="warning" size="sm">
                              {t('transfer.statusPending')}
                            </Badge>
                          )}
                          {order.paymentVerificationStatus === 'verified' && (
                            <Badge variant="success" size="sm">
                              {t('transfer.statusVerified')}
                            </Badge>
                          )}
                          {order.paymentVerificationStatus === 'rejected' && (
                            <Badge variant="danger" size="sm">
                              {t('transfer.statusRejected')}
                            </Badge>
                          )}
                        </div>
                      </div>

                      <div className="p-4 sm:p-5 flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="flex items-center -space-x-2 shrink-0">
                            {order.items.slice(0, 3).map((item) => (
                              <img
                                key={item.productId}
                                src={item.image}
                                alt={item.productName}
                                className="w-11 h-11 rounded-xl object-cover border-2 border-white dark:border-[#12211C] bg-gray-100"
                              />
                            ))}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-bold text-gray-900 dark:text-gray-100 truncate">
                              {order.items.map((i) => i.productName).join(', ')}
                            </p>
                            <p className="text-xs text-gray-500 mt-0.5 truncate">
                              {totalUnits} {t('product.units')} • {order.region}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="text-right">
                            <span className="text-sm sm:text-base font-extrabold text-brand-green block">
                              {formatUZS(order.totalAmount)}
                            </span>
                          </div>
                          <ChevronRight className="w-5 h-5 text-gray-400 group-hover:text-brand-green group-hover:translate-x-0.5 transition-transform" />
                        </div>
                      </div>
                    </article>
                  );
                })
              ) : (
                <EmptyState
                  title={t('account.myOrders')}
                  description=""
                  actionLabel={t('nav.catalog')}
                  onAction={() => navigate('/catalog')}
                />
              )}
            </div>
          )}

          {activeTab === 'addresses' && (
            <div className="bg-white dark:bg-[#12211C] rounded-2xl border border-gray-200 dark:border-[#28453B] p-4 sm:p-5 shadow-card space-y-4">
              {addressActionError && (
                <p
                  role="alert"
                  className="rounded-xl border border-red-300 bg-red-50 px-3.5 py-3 text-sm font-semibold text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
                >
                  {addressActionError}
                </p>
              )}
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base sm:text-lg font-extrabold text-gray-900">
                  {t('account.savedAddresses')}
                </h2>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  className="shrink-0"
                  leftIcon={<Plus className="w-4 h-4" />}
                  onClick={() => handleOpenAddressModal()}
                >
                  Manzil qo‘shish
                </Button>
              </div>

              {currentCustomer.addresses.length === 0 ? (
                <div className="rounded-xl border border-dashed border-gray-300 p-5 text-sm text-gray-600 dark:border-[#365B4D] dark:text-gray-300">
                  Hozircha saqlangan manzil yo‘q. Yetkazib berish manzilini qo‘shing.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {currentCustomer.addresses.map((addr) => (
                    <div
                      key={addr.id}
                      className="min-w-0 rounded-xl border border-gray-200 bg-gray-50/70 p-3 sm:p-3.5 flex flex-col gap-2.5 transition-colors hover:border-emerald-300 dark:border-[#28453B] dark:bg-[#102019] dark:hover:border-[#3C6A56]"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="break-words text-sm font-bold text-gray-900 dark:text-gray-100">
                            {addr.title}
                          </p>
                          {addr.isDefault && (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200">
                              Asosiy
                            </span>
                          )}
                        </div>
                        <p className="mt-1 break-words text-xs leading-relaxed text-gray-600 dark:text-gray-300 [overflow-wrap:anywhere]">
                          {addr.region}
                          {addr.district ? ` · ${addr.district}` : ''},{' '}
                          {addr.addressLine}
                        </p>
                      </div>
                      <div className="flex items-center justify-end gap-1 border-t border-gray-200/80 pt-1.5 text-xs dark:border-[#28453B]">
                        <button
                          type="button"
                          onClick={() => handleOpenAddressModal(addr)}
                          aria-label={`${addr.title} manzilini tahrirlash`}
                          className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 font-semibold text-brand-green transition-colors hover:bg-emerald-50 dark:hover:bg-[#1A332A]"
                        >
                          <Edit3 className="w-4 h-4" /> Tahrirlash
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteAddress(addr.id)}
                          disabled={Boolean(deletingAddressId)}
                          aria-label={`${addr.title} manzilini o‘chirish`}
                          className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:opacity-50 dark:hover:bg-red-950/30"
                        >
                          <Trash2 className="w-4 h-4" />{' '}
                          {deletingAddressId === addr.id
                            ? 'O‘chirilmoqda…'
                            : 'O‘chirish'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Address Modal */}
      <Modal
        isOpen={isAddressModalOpen && !isAddressMapOpen}
        onClose={() => {
          if (!isSavingAddress) setIsAddressModalOpen(false);
        }}
        title={t('account.savedAddresses')}
        maxWidth="md"
        footer={
          <div className="w-full grid grid-cols-2 gap-3">
            <Button
              variant="outline"
              size="md"
              fullWidth
              onClick={() => setIsAddressModalOpen(false)}
              disabled={isSavingAddress}
            >
              {t('footer.cancelBtn')}
            </Button>
            <Button
              type="submit"
              form="customer-address-form"
              variant="primary"
              size="md"
              fullWidth
              isLoading={isSavingAddress}
              disabled={isSavingAddress}
            >
              {t('account.saveChanges')}
            </Button>
          </div>
        }
      >
        <form
          id="customer-address-form"
          onSubmit={handleSaveAddress}
          className="space-y-4"
        >
          {addressActionError && (
            <p
              role="alert"
              className="rounded-xl border border-red-300 bg-red-50 px-3.5 py-3 text-sm font-semibold text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
            >
              {addressActionError}
            </p>
          )}
          <Input
            label={t('account.addressTitle')}
            required
            value={addrTitle}
            onChange={(e) => setAddrTitle(e.target.value)}
          />
          <Select
            label={t('cart.region')}
            required
            value={addrRegion}
            onChange={(e) => {
              setAddrRegion(e.target.value);
              setAddrDistrict(undefined);
              setAddrCoordinates(null);
            }}
            options={enabledRegions.map((r) => ({
              value: r.regionName,
              label: r.regionName,
            }))}
          />
          <Button
            type="button"
            variant="secondary"
            size="md"
            fullWidth
            leftIcon={<MapPin className="w-4 h-4 text-brand-green" />}
            onClick={() => setIsAddressMapOpen(true)}
          >
            {t('cart.openMapBtn')}
          </Button>
          <Input
            label={t('cart.address')}
            required
            value={addrLine}
            onChange={(e) => setAddrLine(e.target.value)}
          />
          <label className="flex min-h-10 items-center gap-2 text-sm font-semibold text-gray-800 dark:text-gray-200">
            <input
              type="checkbox"
              checked={addrDefault}
              onChange={(event) => setAddrDefault(event.target.checked)}
              className="h-4 w-4 accent-emerald-700"
            />
            Asosiy manzil sifatida belgilash
          </label>
        </form>
      </Modal>

      <DeliveryMapModal
        isOpen={isAddressMapOpen}
        onClose={() => setIsAddressMapOpen(false)}
        initialCoords={
          addrCoordinates ||
          UZBEKISTAN_REGIONS.find((region) => region.nameUz === addrRegion)
            ?.approxCenter ||
          UZBEKISTAN_REGIONS[0].approxCenter
        }
        initialAddress={addrLine}
        onConfirmLocation={handleAddressMapConfirm}
      />

      {/* Structured Order Details Modal */}
      <Modal
        isOpen={Boolean(selectedOrder)}
        onClose={() => setSelectedOrder(null)}
        title={
          selectedOrder
            ? `${t('cart.orderNumberLabel')}: #${formatOrderNumber(selectedOrder.orderNumber)}`
            : ''
        }
        maxWidth="xl"
        footer={
          selectedOrder ? (
            <div className="w-full grid grid-cols-2 gap-3">
              <Button
                type="button"
                variant="outline"
                size="md"
                fullWidth
                onClick={() => setSelectedOrder(null)}
              >
                {t('product.close')}
              </Button>
              <Button
                type="button"
                variant="primary"
                size="md"
                fullWidth
                leftIcon={<RotateCcw className="w-4 h-4 text-[#C89D54]" />}
                onClick={() => handleReorder(selectedOrder)}
              >
                {t('product.addToCart')}
              </Button>
            </div>
          ) : undefined
        }
      >
        {selectedOrder && (
          <div className="space-y-4 text-xs sm:text-sm">
            <div className="p-3.5 rounded-xl bg-[#F8F9FA] dark:bg-[#162923] border border-gray-200 dark:border-[#28453B] flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-mono font-extrabold text-brand-green text-sm">
                  #{formatOrderNumber(selectedOrder.orderNumber)}
                </span>
                <p className="text-xs text-gray-500 mt-0.5">
                  {formatDateUz(selectedOrder.createdAt, true)}
                </p>
              </div>
              <Badge
                variant={ORDER_STATUS_META[selectedOrder.status].badgeVariant}
                size="md"
              >
                {ORDER_STATUS_META[selectedOrder.status].label}
              </Badge>
            </div>

            <div className="p-3 rounded-xl bg-brand-green-light/60 border border-brand-green/20 flex items-center justify-between gap-2">
              <span className="font-semibold text-gray-800 dark:text-gray-200 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-brand-green shrink-0" />
                <span>{t('delivery.estimateLabel')}</span>
              </span>
              <Badge variant="gold" size="sm">
                {t('delivery.estimateValue')}
              </Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl bg-[#F8F9FA] dark:bg-[#162923] border border-gray-200 dark:border-[#28453B] space-y-1">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-gray-400 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-brand-green" />
                  <span>{t('cart.addressHeading')}</span>
                </p>
                <p className="font-bold text-gray-900 dark:text-gray-100">
                  {selectedOrder.region}
                  {selectedOrder.district ? `, ${selectedOrder.district}` : ''}
                </p>
                <p className="min-w-0 text-xs text-gray-600 dark:text-gray-300 break-words [overflow-wrap:anywhere]">
                  {selectedOrder.address}
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-[#F8F9FA] dark:bg-[#162923] border border-gray-200 dark:border-[#28453B] space-y-1">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-gray-400 flex items-center gap-1">
                  <CreditCard className="w-3.5 h-3.5 text-brand-green" />
                  <span>{t('cart.paymentHeading')}</span>
                </p>
                <p className="font-bold text-gray-900 dark:text-gray-100 break-words [overflow-wrap:anywhere]">
                  {selectedOrder.paymentMethodLabel}
                </p>
                <div className="pt-1">
                  {selectedOrder.paymentVerificationStatus ===
                    'pending_verification' && (
                    <Badge variant="warning" size="sm">
                      {t('transfer.statusPending')}
                    </Badge>
                  )}
                  {selectedOrder.paymentVerificationStatus === 'verified' && (
                    <Badge variant="success" size="sm">
                      {t('transfer.statusVerified')}
                    </Badge>
                  )}
                  {selectedOrder.paymentVerificationStatus === 'rejected' && (
                    <Badge variant="danger" size="sm">
                      {t('transfer.statusRejected')}
                    </Badge>
                  )}
                </div>
                {selectedOrder.paymentVerificationStatus === 'rejected' &&
                  selectedOrder.paymentReviewNote?.trim() && (
                    <p className="break-words [overflow-wrap:anywhere] rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium leading-relaxed text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
                      <span className="font-bold">
                        {t('transfer.rejectionReason')}:
                      </span>{' '}
                      {selectedOrder.paymentReviewNote}
                    </p>
                  )}
              </div>
            </div>

            <div className="border border-gray-200 dark:border-[#28453B] rounded-xl divide-y divide-gray-200 dark:divide-[#28453B] overflow-hidden">
              {selectedOrder.items.map((item) => (
                <div
                  key={item.productId}
                  className="p-3 flex items-center justify-between gap-3 bg-white dark:bg-[#12211C]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={item.image}
                      alt={item.productName}
                      className="w-11 h-11 rounded-lg object-cover border border-gray-200 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="font-bold text-gray-900 dark:text-gray-100 truncate">
                        {item.productName}
                      </p>
                      <p className="text-xs text-gray-500">
                        {item.quantity} × {formatUZS(item.unitPrice)}
                      </p>
                    </div>
                  </div>
                  <span className="font-extrabold text-brand-green shrink-0">
                    {formatUZS(item.totalPrice)}
                  </span>
                </div>
              ))}
            </div>

            <div className="p-4 rounded-xl bg-[#F8F9FA] dark:bg-[#162923] border border-gray-200 dark:border-[#28453B] space-y-2">
              <div className="flex justify-between text-gray-700 dark:text-gray-300">
                <span>{t('cart.productsSubtotal')}:</span>
                <span className="font-bold">
                  {formatUZS(selectedOrder.subtotal)}
                </span>
              </div>
              {selectedOrder.discountAmount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Promokod:</span>
                  <span className="font-bold">
                    -{formatUZS(selectedOrder.discountAmount)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-gray-700 dark:text-gray-300">
                <span>{t('cart.deliveryService')}:</span>
                <span className="font-bold">
                  {selectedOrder.deliveryFee === 0
                    ? t('cart.freeDelivery')
                    : formatUZS(selectedOrder.deliveryFee)}
                </span>
              </div>
              <div className="pt-2 border-t border-gray-200 dark:border-[#28453B] flex justify-between items-baseline text-base">
                <span className="font-extrabold text-gray-900 dark:text-gray-100">
                  {t('cart.totalAmount')}
                </span>
                <span className="text-lg font-extrabold text-brand-green">
                  {formatUZS(selectedOrder.totalAmount)}
                </span>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Cpu, CheckCircle, RotateCcw, User, Phone, Tag, Calendar,
  CreditCard, Laptop, Truck, History, Package, Sparkles,
  MapPin, FileText, Hash, ShoppingBag
} from 'lucide-react';
import { useToast } from '../../contexts/notification/NguCanhThongBao';
import { useAuth } from '../../contexts/NguCanhXacThuc';
import { apiLinhKien, crmApi } from '../../api';
import {
  formatCurrency, parseCurrency, getTodayDateString,
  normalizePhoneInput, isValidVietnamPhone, taoThongTinKhachVangLai
} from '../../utils/dinh_dang';
import KhuVucChonLinhKien from './components/KhuVucChonLinhKien';
import BangGioHangLinhKien from './components/BangGioHangLinhKien';
import ModalHoanTatDonLinhKien from './components/ModalHoanTatDonLinhKien';

export default function TrangBanLinhKien() {
  const navigate = useNavigate();
  const { showToast, confirm } = useToast();
  const { hasPermission } = useAuth();

  // Danh mục linh kiện khả dụng
  const [availableParts, setAvailableParts] = useState([]);
  const [isLoadingParts, setIsLoadingParts] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');

  // Giỏ hàng linh kiện
  const [cartItems, setCartItems] = useState([]);

  // Thông tin khách hàng & đơn hàng
  const [saleDate, setSaleDate] = useState(() => getTodayDateString());
  const [salesperson, setSalesperson] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [crmMatch, setCrmMatch] = useState(null);
  const [targetDevice, setTargetDevice] = useState('');
  const [saleNote, setSaleNote] = useState('');
  const [discount, setDiscount] = useState('');

  // Tùy chọn Giao hàng / Ship COD
  const [isShipping, setIsShipping] = useState(false);
  const [shippingCarrier, setShippingCarrier] = useState('');
  const [trackingCode, setTrackingCode] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [depositAmount, setDepositAmount] = useState('');

  // Submit state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [completedOrder, setCompletedOrder] = useState(null);

  const fetchAvailableParts = useCallback(async () => {
    setIsLoadingParts(true);
    try {
      const res = await apiLinhKien.getAvailable();
      setAvailableParts(res.data?.data || res.data || []);
    } catch (err) {
      console.error('Lỗi tải danh sách linh kiện:', err);
      showToast('Không thể tải danh sách linh kiện tồn kho', 'danger');
    } finally {
      setIsLoadingParts(false);
    }
  }, [showToast]);

  useEffect(() => {
    fetchAvailableParts();
  }, [fetchAvailableParts]);

  // Tự động tra khách hàng cũ trong CRM khi nhập đủ 10 số SĐT hợp lệ
  useEffect(() => {
    const cleanPhone = normalizePhoneInput(customerPhone);
    if (!isValidVietnamPhone(cleanPhone)) {
      setCrmMatch(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await crmApi.searchCustomers({ keyword: cleanPhone, page: 0, size: 5 });
        const payload = res.data?.data || res.data || {};
        const list = payload.content || payload.items || (Array.isArray(payload) ? payload : []);
        const exact = list.find((c) => normalizePhoneInput(c.phone || c.customerPhone || '') === cleanPhone);
        if (!cancelled && exact) {
          setCrmMatch(exact);
          setCustomerName((prev) => (prev.trim() ? prev : (exact.fullName || exact.customerName || '')));
          if (exact.address) {
            setShippingAddress((prev) => (prev.trim() ? prev : exact.address));
          }
        } else if (!cancelled) {
          setCrmMatch(null);
        }
      } catch {
        if (!cancelled) setCrmMatch(null);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [customerPhone]);

  const handleAddPart = (part) => {
    if (!part || (part.quantity || 0) <= 0) return;
    setCartItems((prev) => {
      const existing = prev.find((it) => !it.isCustom && it.sku === part.sku);
      if (existing) {
        if (existing.quantity + 1 > part.quantity) {
          showToast(`Số lượng không được vượt quá tồn kho hiện có (${part.quantity})`, 'warning');
          return prev;
        }
        return prev.map((it) =>
          !it.isCustom && it.sku === part.sku ? { ...it, quantity: it.quantity + 1 } : it
        );
      }
      const defaultMonths = Number(part.warrantyMonths) || 0;
      return [
        ...prev,
        {
          cartKey: part.sku,
          partId: part.id,
          sku: part.sku,
          name: part.name,
          category: part.category,
          maxStock: part.quantity,
          isCustom: false,
          quantity: 1,
          retailPrice: Number(part.retailPrice) || 0,
          upgradePrice: Number(part.upgradePrice) || 0,
          unitPrice: Number(part.retailPrice) || 0,
          priceTier: 'RETAIL',
          warrantyValue: defaultMonths,
          warrantyUnit: 'THANG',
          serialNumber: '',
          note: '',
        },
      ];
    });
  };

  const handleAddCustomPart = (rawName = '', defaultCat = 'KHAC') => {
    const cleanName = String(rawName || '').trim();
    const cat = defaultCat && defaultCat !== 'ALL' ? defaultCat : 'KHAC';
    const customKey = `CUSTOM-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setCartItems((prev) => [
      ...prev,
      {
        cartKey: customKey,
        partId: null,
        sku: 'NGOAI-KHO',
        name: cleanName,
        category: cat,
        maxStock: null,
        isCustom: true,
        quantity: 1,
        retailPrice: 0,
        upgradePrice: 0,
        unitPrice: 0,
        priceTier: 'CUSTOM',
        warrantyValue: 0,
        warrantyUnit: 'THANG',
        serialNumber: '',
        note: '',
      },
    ]);
    setSearchTerm('');
  };

  const handleUpdateItem = (itemKey, patch) => {
    setCartItems((prev) =>
      prev.map((it) => ((it.cartKey || it.sku) === itemKey ? { ...it, ...patch } : it))
    );
  };

  const handleChangePriceTier = (itemKey, tier) => {
    setCartItems((prev) =>
      prev.map((it) => {
        if ((it.cartKey || it.sku) !== itemKey) return it;
        const newPrice = tier === 'UPGRADE' ? it.upgradePrice : it.retailPrice;
        return { ...it, priceTier: tier, unitPrice: newPrice };
      })
    );
  };

  const handleRemoveItem = (itemKey) => {
    setCartItems((prev) => prev.filter((it) => (it.cartKey || it.sku) !== itemKey));
  };

  // Tính toán tổng tiền
  const totalQuantity = cartItems.reduce((sum, it) => sum + (Number(it.quantity) || 1), 0);
  const totalAmount = cartItems.reduce(
    (sum, it) => sum + (Number(it.unitPrice) || 0) * (Number(it.quantity) || 1),
    0
  );
  const discountNum = parseInt(parseCurrency(discount), 10) || 0;
  const finalAmount = Math.max(0, totalAmount - discountNum);
  const depositNum = isShipping ? (parseInt(parseCurrency(depositAmount), 10) || 0) : 0;
  const codAmount = isShipping ? Math.max(0, finalAmount - depositNum) : 0;

  const resetForm = () => {
    setCartItems([]);
    setCustomerName('');
    setCustomerPhone('');
    setCrmMatch(null);
    setTargetDevice('');
    setSaleNote('');
    setDiscount('');
    setIsShipping(false);
    setShippingCarrier('');
    setTrackingCode('');
    setShippingAddress('');
    setDepositAmount('');
    setSearchTerm('');
    setSaleDate(getTodayDateString());
    setSalesperson('');
  };

  const handleSubmitOrder = async () => {
    if (cartItems.length === 0) {
      showToast('Vui lòng chọn hoặc nhập ít nhất 1 linh kiện để bán', 'danger');
      return;
    }
    const emptyCustomItem = cartItems.find((it) => it.isCustom && !(it.name || '').trim());
    if (emptyCustomItem) {
      showToast('Vui lòng nhập đầy đủ tên cho linh kiện ngoài kho', 'danger');
      return;
    }
    if (!customerName.trim() || !customerPhone.trim()) {
      showToast('Vui lòng nhập Tên khách hàng và Số điện thoại', 'danger');
      return;
    }
    const cleanPhone = normalizePhoneInput(customerPhone);
    if (!isValidVietnamPhone(cleanPhone)) {
      showToast('Số điện thoại không hợp lệ (Vui lòng nhập 10 chữ số, bắt đầu bằng 03, 05, 07, 08, 09)', 'danger');
      return;
    }

    const totalQty = cartItems.reduce((sum, it) => sum + it.quantity, 0);
    const isConfirmed = await confirm(
      `Xác nhận xuất bán ${cartItems.length} mã linh kiện (${totalQty} sản phẩm) với tổng thanh toán ${formatCurrency(finalAmount)} đ?`
    );
    if (!isConfirmed) return;

    setIsSubmitting(true);
    try {
      const payload = {
        saleDate,
        salesperson: salesperson.trim(),
        customerName: customerName.trim(),
        customerPhone: cleanPhone,
        targetDevice: targetDevice.trim(),
        saleNote: saleNote.trim(),
        discount: discountNum,
        isShipping,
        isDelivered: !isShipping,
        shippingCarrier: isShipping ? shippingCarrier.trim() : null,
        trackingCode: isShipping ? trackingCode.trim() : null,
        shippingAddress: isShipping ? shippingAddress.trim() : null,
        depositAmount: isShipping ? depositNum : 0,
        codAmount: isShipping ? codAmount : 0,
        parts: cartItems.map((it) => {
          const val = parseInt(it.warrantyValue, 10) || 0;
          const unit = it.warrantyUnit || 'THANG';
          let months = val;
          let periodText = 'Không BH';
          if (val > 0) {
            if (unit === 'NAM') {
              months = val * 12;
              periodText = `${val} Năm`;
            } else if (unit === 'NGAY') {
              months = Math.ceil(val / 30);
              periodText = `${val} Ngày`;
            } else {
              months = val;
              periodText = `${val} Tháng`;
            }
          }
          return {
            sku: it.isCustom ? 'NGOAI-KHO' : it.sku,
            isCustom: !!it.isCustom,
            name: (it.name || '').trim(),
            category: it.category || 'KHAC',
            quantity: it.quantity,
            unitPrice: it.unitPrice,
            priceTier: it.priceTier,
            warrantyValue: val,
            warrantyUnit: unit,
            warrantyMonths: months,
            warrantyPeriod: periodText,
            serialNumber: it.serialNumber?.trim() || '',
            note: it.note?.trim() || '',
          };
        }),
      };

      const res = await apiLinhKien.sellStandalone(payload);
      const orderData = res.data?.data || res.data;
      setCompletedOrder(orderData);
      showToast(`Xuất bán linh kiện thành công! Mã đơn #${orderData.orderCode}`, 'success');
      resetForm();
      fetchAvailableParts();
    } catch (err) {
      showToast(err.userMessage || err.message || 'Lỗi khi tạo đơn bán linh kiện', 'danger');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="container-fluid py-3 px-3 px-xl-4 min-vh-100" style={{ backgroundColor: '#f4f6f9' }}>
      {/* TOP BAR HIỆN ĐẠI */}
      <div className="bg-white rounded-4 shadow-sm px-3 py-2.5 mb-3 d-flex flex-wrap justify-content-between align-items-center gap-2 border border-light-subtle">
        <div className="d-flex align-items-center gap-3">
          <div
            className="text-white rounded-3 d-flex align-items-center justify-content-center shadow-sm"
            style={{
              width: '42px',
              height: '42px',
              background: 'linear-gradient(135deg, #0d6efd 0%, #0a58ca 100%)',
            }}
          >
            <Cpu size={22} />
          </div>
          <div>
            <div className="d-flex align-items-center gap-2">
              <h5 className="m-0 fw-bold text-dark tracking-tight">Bán Linh Kiện Lẻ</h5>
              <span className="badge bg-primary-subtle text-primary rounded-pill fw-semibold" style={{ fontSize: '11px' }}>
                POS
              </span>
            </div>
            <div className="text-muted" style={{ fontSize: '12px' }}>
              Xuất kho nhanh • Tự động kích hoạt bảo hành điện tử
            </div>
          </div>
        </div>

        {/* Điều hướng nhanh */}
        <div className="d-flex align-items-center gap-2">
          {(hasPermission('PART_HISTORY') || hasPermission('SALE_PART')) && (
            <button
              type="button"
              className="btn btn-sm btn-light border text-dark fw-semibold d-flex align-items-center gap-1.5 px-3 py-1.5 rounded-3"
              onClick={() => navigate('/lich-su-ban-linh-kien')}
            >
              <History size={15} className="text-primary" />
              <span>Lịch sử đơn</span>
            </button>
          )}
          {(hasPermission('INVENTORY_PART') || hasPermission('PART_MANAGE')) && (
            <button
              type="button"
              className="btn btn-sm btn-light border text-dark fw-semibold d-flex align-items-center gap-1.5 px-3 py-1.5 rounded-3"
              onClick={() => navigate('/ton-kho-linh-kien')}
            >
              <Package size={15} className="text-secondary" />
              <span>Kho linh kiện</span>
            </button>
          )}
        </div>
      </div>

      {/* KHÔNG GIAN LÀM VIỆC 2 CỘT */}
      <div className="row g-3 align-items-start">
        {/* CỘT TRÁI (67%): KHO CHỌN NHANH & CHI TIẾT GIỎ HÀNG */}
        <div className="col-12 col-lg-8 d-flex flex-column gap-3">
          <div className="rounded-4 overflow-hidden shadow-sm bg-white">
            <KhuVucChonLinhKien
              availableParts={availableParts}
              cartItems={cartItems}
              searchTerm={searchTerm}
              setSearchTerm={setSearchTerm}
              selectedCategory={selectedCategory}
              setSelectedCategory={setSelectedCategory}
              isLoadingParts={isLoadingParts}
              onAddPart={handleAddPart}
              onAddCustomPart={handleAddCustomPart}
            />
          </div>

          <div className="rounded-4 overflow-hidden shadow-sm bg-white">
            <BangGioHangLinhKien
              cartItems={cartItems}
              saleDate={saleDate}
              isShipping={isShipping}
              onUpdateItem={handleUpdateItem}
              onRemoveItem={handleRemoveItem}
              onChangePriceTier={handleChangePriceTier}
            />
          </div>
        </div>

        {/* CỘT PHẢI (33% - STICKY): BẢNG ĐIỀU KHIỂN KHÁCH HÀNG & CHỐT ĐƠN */}
        <div className="col-12 col-lg-4 d-flex flex-column gap-3" style={{ position: 'sticky', top: '12px' }}>
          {/* KHỐI 1: THÔNG TIN KHÁCH HÀNG & GIAO NHẬN */}
          <div className="card border-0 shadow-sm rounded-4 overflow-hidden">
            {/* Header thẻ khách hàng */}
            <div className="card-header bg-white border-bottom border-light-subtle py-2.5 px-3 d-flex justify-content-between align-items-center">
              <div className="d-flex align-items-center gap-2">
                <div className="bg-primary-subtle text-primary p-1.5 rounded-2 d-flex">
                  <User size={15} />
                </div>
                <span className="fw-bold text-dark" style={{ fontSize: '14px' }}>
                  Thông tin khách hàng
                </span>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-primary-subtle text-primary fw-semibold px-2.5 py-1 rounded-pill border-0"
                style={{ fontSize: '11.5px' }}
                onClick={() => {
                  const walkIn = taoThongTinKhachVangLai();
                  setCustomerName(walkIn.customerName);
                  setCustomerPhone(walkIn.customerPhone);
                }}
              >
                + Khách vãng lai
              </button>
            </div>

            <div className="card-body p-3 d-flex flex-column gap-2.5">
              {/* Số điện thoại + Badge CRM */}
              <div>
                <div className="d-flex justify-content-between align-items-center mb-1">
                  <label className="form-label text-secondary fw-semibold m-0" style={{ fontSize: '12px' }}>
                    Số điện thoại <span className="text-danger">*</span>
                  </label>
                  {crmMatch && (
                    <span
                      className="badge bg-success-subtle text-success border border-success-subtle rounded-pill d-inline-flex align-items-center gap-1 px-2"
                      style={{ fontSize: '11px' }}
                    >
                      <Sparkles size={10} /> Khách quen CRM
                      {crmMatch.totalOrders ? ` (${crmMatch.totalOrders} đơn)` : ''}
                    </span>
                  )}
                </div>
                <div className="input-group input-group-sm">
                  <span className="input-group-text bg-light border-end-0 text-muted px-2.5">
                    <Phone size={14} />
                  </span>
                  <input
                    className="form-control bg-light border-start-0 ps-1 fw-semibold text-dark"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="09xx xxx xxx (tự tìm khách cũ)..."
                  />
                </div>
              </div>

              {/* Tên khách hàng */}
              <div>
                <label className="form-label text-secondary fw-semibold mb-1" style={{ fontSize: '12px' }}>
                  Tên khách hàng <span className="text-danger">*</span>
                </label>
                <div className="input-group input-group-sm">
                  <span className="input-group-text bg-light border-end-0 text-muted px-2.5">
                    <User size={14} />
                  </span>
                  <input
                    className="form-control bg-light border-start-0 ps-1 fw-semibold text-dark"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Nhập họ tên khách hàng..."
                  />
                </div>
              </div>

              {/* Ngày bán, Nhân viên bán, Thiết bị lắp đặt & Ghi chú luôn hiển thị */}
              <div className="pt-1">
                <div className="p-2.5 rounded-3 bg-light border border-light-subtle">
                    <div className="row g-2">
                      <div className="col-6">
                        <label className="form-label text-muted mb-1" style={{ fontSize: '11px' }}>
                          Ngày bán
                        </label>
                        <div className="input-group input-group-sm">
                          <span className="input-group-text bg-white text-muted border-end-0 px-2">
                            <Calendar size={12} />
                          </span>
                          <input
                            type="date"
                            className="form-control border-start-0 ps-1 bg-white"
                            value={saleDate}
                            onChange={(e) => setSaleDate(e.target.value)}
                          />
                        </div>
                      </div>
                      <div className="col-6">
                        <label className="form-label text-muted mb-1" style={{ fontSize: '11px' }}>
                          Nhân viên bán
                        </label>
                        <div className="input-group input-group-sm">
                          <span className="input-group-text bg-white text-muted border-end-0 px-2">
                            <Tag size={12} />
                          </span>
                          <input
                            className="form-control border-start-0 ps-1 bg-white"
                            value={salesperson}
                            onChange={(e) => setSalesperson(e.target.value)}
                            placeholder="Tên NV..."
                          />
                        </div>
                      </div>
                      <div className="col-12">
                        <label className="form-label text-muted mb-1" style={{ fontSize: '11px' }}>
                          Thiết bị lắp đặt
                        </label>
                        <div className="input-group input-group-sm">
                          <span className="input-group-text bg-white text-muted border-end-0 px-2">
                            <Laptop size={13} />
                          </span>
                          <input
                            className="form-control border-start-0 ps-1 bg-white"
                            value={targetDevice}
                            onChange={(e) => setTargetDevice(e.target.value)}
                            placeholder="VD: Dell Latitude 7420, ThinkPad T14..."
                          />
                        </div>
                      </div>
                      <div className="col-12">
                        <label className="form-label text-muted mb-1" style={{ fontSize: '11px' }}>
                          Ghi chú đơn hàng
                        </label>
                        <div className="input-group input-group-sm">
                          <span className="input-group-text bg-white text-muted border-end-0 px-2">
                            <FileText size={13} />
                          </span>
                          <input
                            className="form-control border-start-0 ps-1 bg-white"
                            value={saleNote}
                            onChange={(e) => setSaleNote(e.target.value)}
                            placeholder="Thay lấy ngay, xuất hóa đơn VAT..."
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

              {/* Khối Giao hàng / Ship COD */}
              <div className="pt-0.5">
                <div
                  className={`rounded-3 border transition-all ${
                    isShipping
                      ? 'border-warning bg-warning-subtle bg-opacity-25'
                      : 'border-light-subtle bg-light'
                  }`}
                >
                  <div className="form-check form-switch px-3 py-2 ps-5 d-flex align-items-center justify-content-between m-0">
                    <label
                      className="form-check-label fw-semibold text-dark d-flex align-items-center gap-2"
                      htmlFor="switchShipPart"
                      style={{ cursor: 'pointer', fontSize: '12.5px' }}
                    >
                      <Truck size={15} className={isShipping ? 'text-warning-emphasis' : 'text-primary'} />
                      <span>Giao hàng / Ship COD</span>
                    </label>
                    <input
                      className="form-check-input m-0"
                      type="checkbox"
                      id="switchShipPart"
                      checked={isShipping}
                      onChange={(e) => setIsShipping(e.target.checked)}
                    />
                  </div>

                  {isShipping && (
                    <div className="px-2.5 pb-2.5 pt-1 border-top border-warning-subtle">
                      <div className="row g-2">
                        <div className="col-6">
                          <label className="form-label text-muted mb-0.5" style={{ fontSize: '11px' }}>
                            Đơn vị vận chuyển
                          </label>
                          <input
                            className="form-control form-control-sm bg-white"
                            value={shippingCarrier}
                            onChange={(e) => setShippingCarrier(e.target.value)}
                            placeholder="GHTK, GHN, Viettel..."
                          />
                        </div>
                        <div className="col-6">
                          <label className="form-label text-muted mb-0.5" style={{ fontSize: '11px' }}>
                            Mã vận đơn
                          </label>
                          <div className="input-group input-group-sm">
                            <span className="input-group-text bg-white text-muted border-end-0 px-1.5">
                              <Hash size={12} />
                            </span>
                            <input
                              className="form-control border-start-0 ps-1 bg-white"
                              value={trackingCode}
                              onChange={(e) => setTrackingCode(e.target.value)}
                              placeholder="Mã bill..."
                            />
                          </div>
                        </div>
                        <div className="col-12">
                          <label className="form-label text-muted mb-0.5" style={{ fontSize: '11px' }}>
                            Địa chỉ nhận hàng
                          </label>
                          <div className="input-group input-group-sm">
                            <span className="input-group-text bg-white text-muted border-end-0 px-2">
                              <MapPin size={12} />
                            </span>
                            <input
                              className="form-control border-start-0 ps-1 bg-white"
                              value={shippingAddress}
                              onChange={(e) => setShippingAddress(e.target.value)}
                              placeholder="Số nhà, đường, phường/xã, tỉnh/thành..."
                            />
                          </div>
                        </div>
                        <div className="col-6">
                          <label className="form-label text-muted mb-0.5" style={{ fontSize: '11px' }}>
                            Khách đặt cọc
                          </label>
                          <div className="input-group input-group-sm">
                            <input
                              type="text"
                              inputMode="numeric"
                              className="form-control text-end bg-white fw-semibold"
                              value={formatCurrency(depositAmount)}
                              onChange={(e) => setDepositAmount(e.target.value.replace(/\D/g, ''))}
                              placeholder="0"
                            />
                            <span className="input-group-text bg-white text-muted px-1.5">đ</span>
                          </div>
                        </div>
                        <div className="col-6">
                          <label className="form-label text-danger fw-semibold mb-0.5" style={{ fontSize: '11px' }}>
                            Thu hộ (COD)
                          </label>
                          <input
                            type="text"
                            className="form-control form-control-sm text-end bg-white fw-bold text-danger border-danger-subtle"
                            value={`${formatCurrency(codAmount)} đ`}
                            readOnly
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* KHỐI 2: TỔNG KẾT THANH TOÁN & CHỐT ĐƠN */}
          <div className="card border-0 shadow-sm rounded-4 overflow-hidden bg-white">
            <div className="card-body p-3">
              {/* Tóm tắt số lượng */}
              <div className="d-flex justify-content-between align-items-center mb-2 pb-2 border-bottom border-light-subtle">
                <span className="text-secondary small d-flex align-items-center gap-1.5">
                  <ShoppingBag size={14} className="text-primary" />
                  <span>
                    Tạm tính ({cartItems.length} mã • {totalQuantity} SP)
                  </span>
                </span>
                <span className="fw-bold text-dark">{formatCurrency(totalAmount)} đ</span>
              </div>

              {/* Giảm giá */}
              <div className="d-flex justify-content-between align-items-center gap-2 mb-2.5">
                <span className="text-secondary small fw-medium">Chiết khấu / Giảm giá</span>
                <div className="input-group input-group-sm" style={{ maxWidth: '155px' }}>
                  <input
                    type="text"
                    inputMode="numeric"
                    className="form-control text-end text-success fw-bold bg-light border-end-0"
                    value={formatCurrency(discount)}
                    onChange={(e) => setDiscount(e.target.value.replace(/\D/g, ''))}
                    placeholder="0"
                  />
                  <span className="input-group-text bg-light text-success fw-bold border-start-0">đ</span>
                </div>
              </div>

              {/* Khung tổng tiền khách cần trả */}
              <div
                className="p-2.5 rounded-3 mb-3 d-flex justify-content-between align-items-center"
                style={{ backgroundColor: '#eef4ff', border: '1px solid #cfe2ff' }}
              >
                <div>
                  <div className="text-primary fw-bold" style={{ fontSize: '12px', letterSpacing: '0.3px' }}>
                    KHÁCH CẦN TRẢ
                  </div>
                  <div className="text-muted" style={{ fontSize: '11px' }}>
                    {isShipping ? 'Đã gồm cọc & COD' : 'Thanh toán tại quầy'}
                  </div>
                </div>
                <div className="fw-bolder text-primary fs-3 text-nowrap lh-1">
                  {formatCurrency(finalAmount)} <span className="fs-6 fw-bold">đ</span>
                </div>
              </div>

              {/* Cụm nút hành động */}
              <div className="d-flex gap-2">
                <button
                  type="button"
                  className="btn btn-light border text-secondary px-3 rounded-3 d-flex align-items-center justify-content-center"
                  onClick={resetForm}
                  title="Làm mới đơn hàng"
                >
                  <RotateCcw size={18} />
                </button>
                <button
                  type="button"
                  className="btn btn-primary flex-grow-1 py-2.5 rounded-3 shadow-sm fw-bold d-flex justify-content-center align-items-center gap-2"
                  style={{
                    background: 'linear-gradient(135deg, #0d6efd 0%, #0b5ed7 100%)',
                    letterSpacing: '0.4px',
                  }}
                  onClick={handleSubmitOrder}
                  disabled={isSubmitting || cartItems.length === 0}
                >
                  {isSubmitting ? (
                    <>
                      <span className="spinner-border spinner-border-sm" />
                      <span>ĐANG XUẤT ĐƠN...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle size={18} />
                      <span>HOÀN TẤT ĐƠN HÀNG</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* MODAL HOÀN TẤT & IN PHIẾU */}
      <ModalHoanTatDonLinhKien
        order={completedOrder}
        onClose={() => setCompletedOrder(null)}
      />
    </div>
  );
}
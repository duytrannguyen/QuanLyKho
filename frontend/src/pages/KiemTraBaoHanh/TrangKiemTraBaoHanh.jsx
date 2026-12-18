import React, { useState, useMemo } from 'react';
import { Search, ShieldCheck, AlertCircle, FileText, XCircle, X, Laptop, ShoppingBag, Wrench, Cpu, Info, CheckCircle2, Edit3, Truck, Clock, Calendar, Lock, Printer } from 'lucide-react';
import { inPhieuBanLinhKien } from '../BanLinhKien/utils/inPhieuBanLinhKien';
import { apiBaoHanh } from '../../api';
import { useToast } from '../../contexts/notification/NguCanhThongBao';
import { useAuth } from '../../contexts/NguCanhXacThuc';
import ModalChiTietDonHang from './ModalChiTietDonHang';
import ModalSuaDonMay from './ModalSuaDonMay';
import ModalSuaDonPhuKien from './ModalSuaDonPhuKien';
import ModalSuaDonSuaChua from './ModalSuaDonSuaChua';
import ModalXacNhanGiaoHang from './ModalXacNhanGiaoHang';
import ModalChiTietSuaChua from './ModalChiTietSuaChua';
import ModalChiTietPhuKien from './ModalChiTietPhuKien';
import ModalHoanTraMay from './ModalHoanTraMay';
import { getCleanWarrantyType, formatCurrency, formatDate, getTodayDateString, getItemExpiryStatus, parseCurrency, getIntakeWarrantyMeta } from '../../utils/dinh_dang';
import BoLocNgayVaSapXep, { filterAndSortByDate } from '../../components/common/BoLocNgayVaSapXep';

export default function TrangKiemTraBaoHanh() {
  const { showToast, confirm } = useToast();
  const { hasPermission, requirePermission } = useAuth();
  const canEditOrder = hasPermission('ORDER_EDIT');
  const canRepairService = hasPermission('SERVICE_REPAIR');
  const canEditRepairOrder = canEditOrder || canRepairService;
  const canManageShip = hasPermission('SHIP_MANAGE');
  const canReturnOrder = hasPermission('ORDER_RETURN');
  const [keyword, setKeyword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  // Dữ liệu tra cứu hợp nhất
  const [machines, setMachines] = useState([]);
  const [accessories, setAccessories] = useState([]);
  const [parts, setParts] = useState([]);
  const [repairs, setRepairs] = useState([]);

  // Phân loại tìm kiếm: 'MACHINES' | 'ACCESSORIES' | 'REPAIRS' (chỉ tìm trong danh mục đang chọn)
  const [searchCategory, setSearchCategory] = useState('MACHINES');

  // Active Tab hiển thị kết quả: 'MACHINES' | 'ACCESSORIES' | 'REPAIRS'
  const [activeTab, setActiveTab] = useState('MACHINES');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sortOrder, setSortOrder] = useState('DESC');
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [selectedRepairOrder, setSelectedRepairOrder] = useState(null);
  const [selectedAccessoryOrder, setSelectedAccessoryOrder] = useState(null);

  // Modal chỉnh sửa các hóa đơn
  const [editingMachineOrder, setEditingMachineOrder] = useState(null);
  const [editingAccessoryOrder, setEditingAccessoryOrder] = useState(null);
  const [editingRepairOrder, setEditingRepairOrder] = useState(null);

  // Modal xác nhận khách đã nhận hàng (Đơn ship xa)
  const [confirmingDeliveryOrder, setConfirmingDeliveryOrder] = useState(null);
  const [confirmDeliveryDate, setConfirmDeliveryDate] = useState(getTodayDateString());
  const [isConfirmingDelivery, setIsConfirmingDelivery] = useState(false);

  // Modal hoàn trả / đổi trả máy về kho
  const [returningOrder, setReturningOrder] = useState(null);
  const [returnReason, setReturnReason] = useState('Khách đổi trả / Hoàn trả máy về kho');
  const [returnState, setReturnState] = useState('READY');
  const [restoreCharger, setRestoreCharger] = useState(true);
  const [restoreAccessories, setRestoreAccessories] = useState(true);
  const [restoreUpgradeParts, setRestoreUpgradeParts] = useState(true);
  const [returnSalePrice, setReturnSalePrice] = useState('');
  const [isSubmittingReturn, setIsSubmittingReturn] = useState(false);

  const handleOpenConfirmDelivery = (order) => {
    if (!requirePermission('SHIP_MANAGE', showToast, 'Xác nhận khách nhận hàng đơn ship xa')) return;
    setConfirmingDeliveryOrder(order);
    setConfirmDeliveryDate(getTodayDateString());
  };

  const handleOpenEditMachineOrder = (order) => {
    if (!requirePermission('ORDER_EDIT', showToast, 'Chỉnh sửa thông tin đơn máy đã bán')) return;
    setEditingMachineOrder(order);
  };

  const handleOpenEditAccessoryOrder = (order) => {
    if (!requirePermission('ORDER_EDIT', showToast, 'Chỉnh sửa hóa đơn phụ kiện đã bán')) return;
    setEditingAccessoryOrder(order);
  };

  const handleOpenEditRepairOrder = (order) => {
    if (!hasPermission('ORDER_EDIT') && !hasPermission('SERVICE_REPAIR')) {
      showToast('Bạn không có quyền chỉnh sửa phiếu dịch vụ sửa chữa (Cần quyền ORDER_EDIT hoặc SERVICE_REPAIR)', 'danger');
      return;
    }
    setEditingRepairOrder(order);
  };

  const handleOpenReturnOrder = (order) => {
    if (!requirePermission('ORDER_RETURN', showToast, 'Hoàn trả / Thu hồi máy vào kho')) return;
    setReturningOrder(order);
    setReturnReason('Khách hoàn trả / Đổi trả máy từ màn hình Tra cứu bảo hành');
    setReturnState('READY');
    setRestoreCharger(true);
    setRestoreAccessories(true);
    setRestoreUpgradeParts(true);

    // Tự động xác định giá gốc niêm yết của máy (ưu tiên grossRevenue lúc xuất bán, fallback defaultSalePrice)
    const origPrice = Number(order.grossRevenue) > 0
      ? Number(order.grossRevenue)
      : (Number(order.defaultSalePrice) > 0 ? Number(order.defaultSalePrice) : Number(order.salePrice));
    setReturnSalePrice(origPrice > 0 ? String(origPrice) : '');
  };

  const handleReturnSubmit = async (e) => {
    e?.preventDefault();
    if (!returningOrder) return;

    setIsSubmittingReturn(true);
    try {
      const parsedPrice = parseCurrency(returnSalePrice);
      await apiBaoHanh.returnOrder(returningOrder.cycleId, {
        reason: returnReason,
        returnState,
        restoreCharger,
        restoreAccessories,
        restoreUpgradeParts,
        salePrice: parsedPrice > 0 ? parsedPrice : null
      });
      showToast(`Đã hoàn trả máy ${returningOrder.serialKey} về kho với giá gốc niêm yết!`, 'success');
      setReturningOrder(null);
      setSelectedOrder(null);
      handleSearch();
    } catch (err) {
      showToast(err.userMessage || err.message || 'Lỗi khi hoàn trả máy về kho', 'danger');
    } finally {
      setIsSubmittingReturn(false);
    }
  };

  const handleConfirmDeliverySubmit = async (e) => {
    e?.preventDefault();
    if (!confirmingDeliveryOrder || !confirmDeliveryDate) return;

    setIsConfirmingDelivery(true);
    try {
      const res = await apiBaoHanh.confirmDelivery(confirmingDeliveryOrder.cycleId, {
        deliveryDate: confirmDeliveryDate
      });
      const updatedOrder = res.data?.data || res.data;
      showToast(`Đã xác nhận khách nhận máy ${confirmingDeliveryOrder.serialKey}! Bảo hành đã được kích hoạt.`, 'success');

      setMachines(prev => prev.map(m => m.cycleId === confirmingDeliveryOrder.cycleId ? { ...m, ...updatedOrder } : m));
      if (selectedOrder && selectedOrder.cycleId === confirmingDeliveryOrder.cycleId) {
        setSelectedOrder(prev => ({ ...prev, ...updatedOrder }));
      }
      setConfirmingDeliveryOrder(null);
    } catch (err) {
      showToast(err.userMessage || err.message || 'Lỗi khi xác nhận nhận hàng', 'danger');
    } finally {
      setIsConfirmingDelivery(false);
    }
  };

  const handleSearch = async (e) => {
    e?.preventDefault();
    if (!keyword.trim()) return;

    setIsLoading(true);
    setHasSearched(true);
    try {
      const res = await apiBaoHanh.checkWarranty(keyword.trim());
      const data = res.data?.data || res.data || {};
      
      if (Array.isArray(data)) {
        if (searchCategory === 'MACHINES') {
          setMachines(data);
        } else {
          setMachines([]);
        }
        setAccessories([]);
        setParts([]);
        setRepairs([]);
        setActiveTab(searchCategory);
      } else {
        const m = data.machines || [];
        const a = data.accessories || [];
        const p = data.parts || [];
        const r = data.repairs || [];

        // Chỉ lưu và hiển thị đúng danh mục người dùng đã chọn
        if (searchCategory === 'MACHINES') {
          setMachines(m);
          setAccessories([]);
          setParts([]);
          setRepairs([]);
          setActiveTab('MACHINES');
          if (selectedOrder) {
            const updated = m.find(item => item.cycleId === selectedOrder.cycleId);
            if (updated) setSelectedOrder(updated);
          }
        } else if (searchCategory === 'ACCESSORIES') {
          setMachines([]);
          setAccessories(a);
          setParts([]);
          setRepairs([]);
          setActiveTab('ACCESSORIES');
          if (selectedAccessoryOrder) {
            const updated = a.find(item => item.id === selectedAccessoryOrder.id);
            if (updated) setSelectedAccessoryOrder(updated);
          }
        } else if (searchCategory === 'PARTS') {
          setMachines([]);
          setAccessories([]);
          setParts(p);
          setRepairs([]);
          setActiveTab('PARTS');
        } else if (searchCategory === 'REPAIRS') {
          setMachines([]);
          setAccessories([]);
          setParts([]);
          setRepairs(r);
          setActiveTab('REPAIRS');
          if (selectedRepairOrder) {
            const updated = r.find(item => item.id === selectedRepairOrder.id);
            if (updated) setSelectedRepairOrder(updated);
          }
        }
      }

    } catch (err) {
      showToast(err.userMessage || err.message || 'Lỗi khi tra cứu bảo hành', 'danger');
      setMachines([]);
      setAccessories([]);
      setParts([]);
      setRepairs([]);
    } finally {
      setIsLoading(false);
    }
  };

  const clearSearch = () => {
    setKeyword('');
    setMachines([]);
    setAccessories([]);
    setParts([]);
    setRepairs([]);
    setHasSearched(false);
    setSelectedOrder(null);
  };

  const getWarrantyStatus = (saleDate, warrantyPeriod, isVoided, warrantyExpiry, isInStock, isShipping, isDelivered, deliveryDate, closeType, warrantyCancelled) => {
    // Đơn hàng đã thu lại hoặc đã vô hiệu hóa vòng bán
    if (isVoided || closeType === 'CUSTOMER_RETURN' || warrantyCancelled) {
      return {
        status: 'VOIDED',
        text: 'Đã hủy BH (Đã thu máy)',
        badge: 'bg-danger bg-opacity-10 text-danger border border-danger border-opacity-50 fw-bold',
        icon: XCircle,
        endDate: null
      };
    }

    if (isInStock) {
      const now = new Date();
      let end = warrantyExpiry ? new Date(warrantyExpiry) : null;
      if (end) {
        end.setHours(23, 59, 59, 999);
        const diffTime = end.getTime() - now.getTime();
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        if (now > end) {
          return {
            status: 'IN_STOCK_EXPIRED',
            text: 'Tồn kho (Hết BH)',
            badge: 'bg-warning bg-opacity-25 text-dark border border-warning',
            icon: AlertCircle,
            endDate: end,
            diffDays: Math.abs(diffDays)
          };
        }
        return {
          status: 'IN_STOCK',
          text: 'Tồn kho (Còn BH)',
          badge: 'bg-primary bg-opacity-10 text-primary border border-primary border-opacity-25',
          icon: ShieldCheck,
          endDate: end,
          diffDays
        };
      }
      return {
        status: 'IN_STOCK',
        text: 'Tồn kho (Chưa bán)',
        badge: 'bg-primary bg-opacity-10 text-primary border border-primary border-opacity-25',
        icon: ShieldCheck,
        endDate: null
      };
    }

    // Đơn ship xa chưa nhận hàng: Ghi nhận là Chờ, chưa tính thời gian bảo hành
    if (isShipping && !isDelivered) {
      return {
        status: 'PENDING_DELIVERY',
        text: 'Chờ khách nhận hàng',
        badge: 'bg-warning bg-opacity-25 text-warning-emphasis border border-warning',
        icon: Truck,
        endDate: null,
        diffDays: undefined,
        isShippingPending: true
      };
    }

    if (!saleDate && !warrantyExpiry && !deliveryDate) {
      return {
        status: 'UNKNOWN',
        text: 'Không xác định',
        badge: 'bg-secondary bg-opacity-10 text-secondary border border-secondary border-opacity-25',
        icon: AlertCircle,
        endDate: null
      };
    }

    const now = new Date();
    let end;

    const baseDate = (isShipping && isDelivered && deliveryDate) ? deliveryDate : saleDate;

    if (warrantyExpiry) {
      end = new Date(warrantyExpiry);
      end.setHours(23, 59, 59, 999);
    } else if (warrantyPeriod) {
      const dateMatch = warrantyPeriod.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
      if (dateMatch) {
        const day = parseInt(dateMatch[1]);
        const month = parseInt(dateMatch[2]) - 1;
        const year = parseInt(dateMatch[3]);
        end = new Date(year, month, day, 23, 59, 59, 999);
      } else if (warrantyPeriod.toLowerCase().includes('tháng')) {
        const monthMatch = warrantyPeriod.match(/(\d+)/);
        if (monthMatch && baseDate) {
          const months = parseInt(monthMatch[1]);
          const sale = new Date(baseDate);
          end = new Date(sale.setMonth(sale.getMonth() + months));
          end.setHours(23, 59, 59, 999);
        }
      } else if (warrantyPeriod.toLowerCase().includes('năm')) {
        const yearMatch = warrantyPeriod.match(/(\d+)/);
        if (yearMatch && baseDate) {
          const years = parseInt(yearMatch[1]);
          const sale = new Date(baseDate);
          end = new Date(sale.setFullYear(sale.getFullYear() + years));
          end.setHours(23, 59, 59, 999);
        }
      } else if (warrantyPeriod.toLowerCase().includes('ngày')) {
        const dayMatch = warrantyPeriod.match(/(\d+)/);
        if (dayMatch && baseDate) {
          const days = parseInt(dayMatch[1]);
          const sale = new Date(baseDate);
          end = new Date(sale.setDate(sale.getDate() + days));
          end.setHours(23, 59, 59, 999);
        }
      }
    }

    if (isVoided) {
      return {
        status: 'VOIDED',
        text: 'Đã thu lại (Vô hiệu)',
        badge: 'bg-dark bg-opacity-10 text-dark border border-dark border-opacity-25',
        icon: XCircle,
        endDate: end
      };
    }

    if (end) {
      const diffTime = end.getTime() - now.getTime();
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

      if (now > end) {
        return {
          status: 'EXPIRED',
          text: 'Hết hạn bảo hành',
          badge: 'bg-danger bg-opacity-10 text-danger border border-danger border-opacity-25',
          icon: AlertCircle,
          endDate: end,
          diffDays: Math.abs(diffDays)
        };
      } else {
        return {
          status: 'VALID',
          text: 'Còn hạn bảo hành',
          badge: 'bg-success bg-opacity-10 text-success border border-success border-opacity-25',
          icon: ShieldCheck,
          endDate: end,
          diffDays
        };
      }
    }

    return {
      status: 'CUSTOM',
      text: 'Theo thỏa thuận',
      badge: 'bg-info bg-opacity-10 text-info border border-info border-opacity-25',
      icon: FileText,
      endDate: null
    };
  };

  const filteredMachines = useMemo(
    () => filterAndSortByDate(machines, (m) => m.saleDate || m.closedAt || m.createdAt, fromDate, toDate, sortOrder),
    [machines, fromDate, toDate, sortOrder]
  );
  const filteredAccessories = useMemo(
    () => filterAndSortByDate(accessories, (a) => a.saleDate || a.createdAt, fromDate, toDate, sortOrder),
    [accessories, fromDate, toDate, sortOrder]
  );
  const filteredParts = useMemo(
    () => filterAndSortByDate(parts, (p) => p.saleDate || p.createdAt, fromDate, toDate, sortOrder),
    [parts, fromDate, toDate, sortOrder]
  );
  const filteredRepairs = useMemo(
    () => filterAndSortByDate(repairs, (r) => r.createdDate || r.createdAt, fromDate, toDate, sortOrder),
    [repairs, fromDate, toDate, sortOrder]
  );

  const totalResults = filteredMachines.length + filteredAccessories.length + filteredParts.length + filteredRepairs.length;

  return (
    <div className="container-fluid py-4 bg-light min-vh-100 d-flex flex-column gap-4">
      {/* HEADER */}
      <div className="d-flex justify-content-between align-items-center">
        <div>
          <h2 className="m-0 fw-bold text-dark d-flex align-items-center gap-3">
            <div className="bg-primary bg-opacity-10 text-primary p-2 rounded-3 d-flex align-items-center justify-content-center">
              <ShieldCheck size={28} />
            </div>
            <div>
              Tra Cứu Bảo Hành & Đơn Hàng
              <div className="text-secondary fw-normal fs-6 mt-1">Đồng bộ tra cứu Máy tính, Phụ kiện, Linh kiện và Dịch vụ sửa chữa</div>
            </div>
          </h2>
        </div>
      </div>

      {/* SEARCH SECTION */}
      <div className="card shadow-sm border-0 rounded-4 overflow-hidden">
        <div className="card-body p-4 p-md-5 bg-white">
          <div className="row justify-content-center">
            <div className="col-12 col-xl-9 text-center">
              <h5 className="fw-bold text-dark mb-3">Lựa chọn danh mục và nhập thông tin tra cứu</h5>

              {/* Bộ chọn danh mục: Chỉ tìm theo 1 danh mục cụ thể */}
              <div className="d-flex flex-wrap justify-content-center gap-2 mb-4">
                <button
                  type="button"
                  className={`btn rounded-pill px-4 py-2 fw-semibold d-flex align-items-center gap-2 transition-all ${
                    searchCategory === 'MACHINES'
                      ? 'btn-primary shadow-sm'
                      : 'btn-light text-secondary border'
                  }`}
                  onClick={() => {
                    setSearchCategory('MACHINES');
                    setActiveTab('MACHINES');
                    setAccessories([]);
                    setParts([]);
                    setRepairs([]);
                  }}
                >
                  <Laptop size={18} />
                  <span>Máy tính {hasSearched && searchCategory === 'MACHINES' ? `(${machines.length})` : '(Shop)'}</span>
                </button>
                <button
                  type="button"
                  className={`btn rounded-pill px-4 py-2 fw-semibold d-flex align-items-center gap-2 transition-all ${
                    searchCategory === 'ACCESSORIES'
                      ? 'btn-primary shadow-sm'
                      : 'btn-light text-secondary border'
                  }`}
                  onClick={() => {
                    setSearchCategory('ACCESSORIES');
                    setActiveTab('ACCESSORIES');
                    setMachines([]);
                    setParts([]);
                    setRepairs([]);
                  }}
                >
                  <ShoppingBag size={18} />
                  <span>Phụ kiện {hasSearched && searchCategory === 'ACCESSORIES' ? `(${accessories.length})` : '(Lẻ)'}</span>
                </button>
                <button
                  type="button"
                  className={`btn rounded-pill px-4 py-2 fw-semibold d-flex align-items-center gap-2 transition-all ${
                    searchCategory === 'PARTS'
                      ? 'btn-primary shadow-sm'
                      : 'btn-light text-secondary border'
                  }`}
                  onClick={() => {
                    setSearchCategory('PARTS');
                    setActiveTab('PARTS');
                    setMachines([]);
                    setAccessories([]);
                    setRepairs([]);
                  }}
                >
                  <Cpu size={18} />
                  <span>Linh kiện {hasSearched && searchCategory === 'PARTS' ? `(${parts.length})` : '(Lẻ)'}</span>
                </button>
                <button
                  type="button"
                  className={`btn rounded-pill px-4 py-2 fw-semibold d-flex align-items-center gap-2 transition-all ${
                    searchCategory === 'REPAIRS'
                      ? 'btn-primary shadow-sm'
                      : 'btn-light text-secondary border'
                  }`}
                  onClick={() => {
                    setSearchCategory('REPAIRS');
                    setActiveTab('REPAIRS');
                    setMachines([]);
                    setAccessories([]);
                    setParts([]);
                  }}
                >
                  <Wrench size={18} />
                  <span>Sửa chữa {hasSearched && searchCategory === 'REPAIRS' ? `(${repairs.length})` : '(Dịch vụ)'}</span>
                </button>
              </div>

              {/* Ô input tìm kiếm */}
              <form onSubmit={handleSearch} className="row g-3 align-items-center justify-content-center">
                <div className="col-12 col-md-9 position-relative">
                  <Search className="position-absolute top-50 translate-middle-y text-muted ms-3" size={22} style={{ left: '15px' }} />
                  <input
                    type="text"
                    className="form-control form-control-lg rounded-pill ps-5 pe-5 shadow-sm border-2"
                    style={{ backgroundColor: '#fdfdfe', borderColor: '#e9ecef', height: '56px' }}
                    placeholder={
                      searchCategory === 'MACHINES'
                        ? 'Nhập Serial máy, SĐT khách hàng, Tên model laptop...'
                        : searchCategory === 'ACCESSORIES'
                        ? 'Nhập SĐT khách hàng, Tên phụ kiện, Mã đơn hàng...'
                        : searchCategory === 'PARTS'
                        ? 'Nhập SĐT khách hàng, Mã đơn LK..., Tên linh kiện, Serial tem...'
                        : searchCategory === 'REPAIRS'
                        ? 'Nhập SĐT khách hàng, Mã phiếu sửa chữa, Model máy...'
                        : 'Nhập SĐT khách hàng, Số Serial, Tên khách hoặc Mã đơn...'
                    }
                    value={keyword}
                    onChange={e => setKeyword(e.target.value)}
                    disabled={isLoading}
                    autoFocus
                  />
                  {keyword && (
                    <X
                      className="position-absolute top-50 translate-middle-y text-muted hover-dark"
                      size={20}
                      style={{ right: '25px', cursor: 'pointer' }}
                      onClick={clearSearch}
                    />
                  )}
                </div>

                <div className="col-12 col-md-3">
                  <button
                    type="submit"
                    className="btn btn-primary btn-lg rounded-pill w-100 d-flex align-items-center justify-content-center fw-bold shadow-sm"
                    style={{ height: '56px' }}
                    disabled={isLoading || !keyword.trim()}
                  >
                    {isLoading ? (
                      <span className="spinner-border spinner-border-sm me-2" role="status" aria-hidden="true"></span>
                    ) : (
                      <Search size={20} className="me-2" />
                    )}
                    Tra cứu ngay
                  </button>
                </div>
              </form>

            </div>
          </div>
        </div>
      </div>

      {/* RESULTS SECTION */}
      {hasSearched && (
        <div className="card shadow-sm border-0 rounded-4 overflow-hidden mb-4">
          <div className="card-header bg-white border-bottom py-3 px-4 d-flex flex-wrap justify-content-between align-items-center gap-3">
            <div>
              <h5 className="card-title fw-bold m-0 text-dark">
                Kết quả tra cứu cho "{keyword}"
              </h5>
              <div className="text-secondary small mt-1 d-flex align-items-center gap-1">
                <Info size={14} className="text-primary" />
                <span>Tìm thấy tổng cộng <strong>{totalResults}</strong> bản ghi bảo hành khớp dữ liệu</span>
              </div>
            </div>

            {/* Category Indicator */}
            <div className="d-flex align-items-center">
              {searchCategory === 'MACHINES' && (
                <div className="badge bg-primary bg-opacity-10 text-primary fs-6 px-3 py-2 rounded-pill d-flex align-items-center gap-2">
                  <Laptop size={18} />
                  <span>Danh mục: Máy tính ({machines.length})</span>
                </div>
              )}
              {searchCategory === 'ACCESSORIES' && (
                <div className="badge bg-primary bg-opacity-10 text-primary fs-6 px-3 py-2 rounded-pill d-flex align-items-center gap-2">
                  <ShoppingBag size={18} />
                  <span>Danh mục: Phụ kiện ({accessories.length})</span>
                </div>
              )}
              {searchCategory === 'PARTS' && (
                <div className="badge bg-primary bg-opacity-10 text-primary fs-6 px-3 py-2 rounded-pill d-flex align-items-center gap-2">
                  <Cpu size={18} />
                  <span>Danh mục: Linh kiện ({parts.length})</span>
                </div>
              )}
              {searchCategory === 'REPAIRS' && (
                <div className="badge bg-primary bg-opacity-10 text-primary fs-6 px-3 py-2 rounded-pill d-flex align-items-center gap-2">
                  <Wrench size={18} />
                  <span>Danh mục: Dịch vụ sửa chữa ({filteredRepairs.length})</span>
                </div>
              )}
            </div>
            <div className="w-100 pt-2 border-top">
              <BoLocNgayVaSapXep
                fromDate={fromDate}
                onFromDateChange={setFromDate}
                toDate={toDate}
                onToDateChange={setToDate}
                sortOrder={sortOrder}
                onSortOrderChange={setSortOrder}
              />
            </div>
          </div>

          <div className="card-body p-0">
            {isLoading ? (
              <div className="text-center py-5">
                <div className="spinner-border text-primary mb-3" role="status"></div>
                <h6 className="text-muted fw-semibold">Đang tổng hợp dữ liệu bảo hành từ hệ thống...</h6>
              </div>
            ) : totalResults === 0 ? (
              <div className="text-center py-5 my-3">
                <div className="bg-light rounded-circle d-inline-flex p-4 mb-3 shadow-sm">
                  <FileText size={48} className="text-secondary opacity-50" />
                </div>
                <h5 className="fw-bold text-dark">Không tìm thấy thông tin phù hợp</h5>
                <p className="text-muted mb-3">Không có máy tính, phụ kiện hay phiếu sửa chữa nào khớp với từ khóa <strong className="text-dark">"{keyword}"</strong></p>
                <button className="btn btn-outline-primary rounded-pill px-4 fw-semibold" onClick={clearSearch}>
                  Xóa tìm kiếm & Thử lại
                </button>
              </div>
            ) : (
              <>
                {/* TAB 1: MÁY MUA TẠI SHOP */}
                {activeTab === 'MACHINES' && (
                  filteredMachines.length > 0 ? (
                    <div className="table-responsive">
                      <table className="table table-hover align-middle mb-0 bg-white">
                        <thead className="table-light text-secondary small text-uppercase fw-semibold">
                          <tr>
                            <th className="ps-3 py-3" style={{ width: '22%' }}>Máy & Cấu hình</th>
                            <th className="py-3" style={{ width: '11%' }}>Số Serial</th>
                            <th className="py-3" style={{ width: '13%' }}>Khách hàng</th>
                            <th className="py-3" style={{ width: '11%' }}>Giá & Ngày bán</th>
                            <th className="py-3 text-center" style={{ width: '10%' }}>Gói bảo hành</th>
                            <th className="py-3" style={{ width: '10%' }}>Ngày hết hạn</th>
                            <th className="py-3 text-center" style={{ width: '10%' }}>Trạng thái</th>
                            <th className="py-3 text-end pe-3" style={{ width: '13%' }}>Thao tác</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredMachines.map((item, index) => {
                            const statusInfo = getWarrantyStatus(item.saleDate, item.warrantyPeriod, item.isVoided, item.warrantyExpiry, item.isInStock, item.isShipping, item.isDelivered, item.deliveryDate, item.closeType, item.warrantyCancelled);
                            const StatusIcon = statusInfo.icon;
                            const isReturnedMachine = item.isVoided || item.closeType === 'CUSTOMER_RETURN' || item.warrantyCancelled;
                            return (
                              <tr key={item.cycleId || index} onClick={() => setSelectedOrder(item)} style={{ cursor: 'pointer' }} title="Bấm để xem chi tiết đơn hàng">
                                <td className="ps-3 py-3">
                                  <div className="fw-bold text-dark">{item.sourceModelText || 'Không rõ dòng máy'}</div>
                                  {item.configInfo && (
                                    <div className="small text-muted mt-1 line-clamp-2" title={item.configInfo}>{item.configInfo}</div>
                                  )}
                                </td>
                                <td className="py-3">
                                  <span className="font-monospace fw-semibold bg-light px-2 py-1 rounded border text-dark">{item.serialKey}</span>
                                </td>
                                <td className="py-3">
                                  <div className="fw-semibold text-dark d-flex align-items-center gap-1 flex-wrap">
                                    <span>{item.customerName || 'Khách lẻ'}</span>
                                    {isReturnedMachine && (
                                      <span className="badge bg-danger-subtle text-danger border border-danger-subtle fw-bold" style={{ fontSize: '10px' }}>
                                        Đã thu máy
                                      </span>
                                    )}
                                  </div>
                                  <div className="small text-muted">{item.customerPhone}</div>
                                </td>
                                <td className="py-3">
                                  <div className="fw-semibold text-primary mb-1">{item.salePrice ? formatCurrency(item.salePrice) + ' đ' : '—'}</div>
                                  {Number(item.discount) > 0 && (
                                    <div className="small text-danger fw-medium" style={{ fontSize: '11px' }}>
                                      (Giảm: -{formatCurrency(item.discount)} đ)
                                    </div>
                                  )}
                                  <div className="small text-secondary">{item.saleDate ? new Date(item.saleDate).toLocaleDateString('vi-VN') : '—'}</div>
                                </td>
                                <td className="py-3 text-center">
                                  {isReturnedMachine ? (
                                    <span className="badge bg-danger-subtle text-danger border border-danger-subtle px-2 py-1 fw-bold">
                                      Đã hủy gói BH
                                    </span>
                                  ) : (
                                    <span className="badge bg-light text-dark border px-2 py-1 fw-semibold">{getCleanWarrantyType(item.warrantyPeriod)}</span>
                                  )}
                                </td>
                                <td className="py-3">
                                  {isReturnedMachine ? (
                                    <span className="text-danger small fw-medium">Đã hủy (Đã thu máy)</span>
                                  ) : item.isInStock ? (
                                    statusInfo.endDate ? (
                                      <div>
                                        <div className="fw-medium text-dark">{statusInfo.endDate.toLocaleDateString('vi-VN')}</div>
                                        <div className="small text-muted">(Hạn hãng)</div>
                                      </div>
                                    ) : (
                                      <span className="badge bg-light text-secondary border font-monospace">Kích hoạt khi bán</span>
                                    )
                                  ) : statusInfo.status === 'PENDING_DELIVERY' ? (
                                    <div>
                                      <div className="text-warning-emphasis fw-medium small d-flex align-items-center">
                                        <Clock size={13} className="me-1 text-warning flex-shrink-0" />
                                        <span>Chờ nhận hàng</span>
                                      </div>
                                      <div className="small text-muted" style={{ fontSize: '11px' }}>Kích hoạt khi nhận</div>
                                    </div>
                                  ) : statusInfo.endDate ? (
                                    <div>
                                      <div className="fw-medium text-dark">{statusInfo.endDate.toLocaleDateString('vi-VN')}</div>
                                      {statusInfo.diffDays !== undefined && (
                                        <div className={`small fw-medium ${statusInfo.status === 'EXPIRED' ? 'text-danger' : 'text-muted'}`}>
                                          {statusInfo.status === 'EXPIRED' ? `Hết hạn ${statusInfo.diffDays} ngày` : `Còn ${statusInfo.diffDays} ngày`}
                                        </div>
                                      )}
                                    </div>
                                  ) : '—'}
                                </td>
                                <td className="py-3 text-center">
                                  <span className={`badge rounded-pill px-2 py-1 small fw-semibold ${statusInfo.badge}`}>
                                    <StatusIcon size={14} className="me-1 mb-1 d-inline" />
                                    {statusInfo.text}
                                  </span>
                                  {item.currentMachineStateText && (
                                    <div className="mt-1">
                                      <span
                                        className={`badge ${item.isInStockNow ? 'bg-primary-subtle text-primary border border-primary-subtle' : 'bg-light text-secondary border'}`}
                                        style={{ fontSize: '10px', whiteSpace: 'normal', display: 'inline-block', lineHeight: 1.2 }}
                                        title="Trạng thái máy hiện tại trong hệ thống"
                                      >
                                        📦 {item.currentMachineStateText}
                                      </span>
                                    </div>
                                  )}
                                </td>
                                <td className="py-3 text-end pe-3" onClick={(e) => e.stopPropagation()}>
                                  {!item.isInStock ? (
                                    <div className="d-inline-flex align-items-center gap-1 justify-content-end flex-nowrap">
                                      {item.isShipping && !item.isDelivered && (
                                        <button
                                          type="button"
                                          className="btn btn-sm btn-success py-1 px-2 fw-medium d-inline-flex align-items-center gap-1 text-white shadow-sm text-nowrap"
                                          onClick={() => handleOpenConfirmDelivery(item)}
                                          title={canManageShip ? 'Xác nhận khách đã nhận hàng & Kích hoạt bảo hành' : 'Yêu cầu quyền: Quản lý đơn ship'}
                                        >
                                          <Truck size={13} />
                                          <span>Đã nhận</span>
                                          {!canManageShip && <Lock size={11} className="text-warning" />}
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        className="btn btn-sm btn-outline-primary py-1 px-2 fw-medium d-inline-flex align-items-center gap-1 text-nowrap"
                                        onClick={() => handleOpenEditMachineOrder(item)}
                                        title={canEditOrder ? 'Chỉnh sửa thông tin đơn máy này' : 'Yêu cầu quyền: Sửa thông tin đơn bán'}
                                      >
                                        <Edit3 size={13} />
                                        <span>Sửa</span>
                                        {!canEditOrder && <Lock size={11} className="text-warning" />}
                                      </button>
                                    </div>
                                  ) : (
                                    <span className="badge bg-light text-secondary border">Trong kho</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="p-5 text-center text-muted">Không có máy tính nào mua tại shop khớp với từ khóa tìm kiếm.</div>
                  )
                )}

                {/* TAB 2: PHỤ KIỆN ĐÃ MUA */}
                {activeTab === 'ACCESSORIES' && (
                  filteredAccessories.length > 0 ? (
                    <div className="table-responsive">
                      <table className="table table-hover align-middle mb-0 bg-white">
                        <thead className="table-light text-secondary small text-uppercase fw-semibold">
                          <tr>
                            <th className="ps-3 py-3" style={{ width: '14%' }}>Mã đơn & Ngày bán</th>
                            <th className="py-3" style={{ width: '18%' }}>Khách hàng & SĐT</th>
                            <th className="py-3" style={{ width: '32%' }}>Danh sách phụ kiện</th>
                            <th className="py-3 text-end" style={{ width: '12%' }}>Tổng thanh toán</th>
                            <th className="py-3 text-center" style={{ width: '11%' }}>Trạng thái BH</th>
                            <th className="py-3 text-end pe-3" style={{ width: '13%' }}>Thao tác</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredAccessories.map((ord, idx) => {
                            const saleDateText = formatDate(ord.saleDate);
                            const now = new Date();
                            const hasValidWarranty = ord.items?.some(it => {
                              if (!it.warrantyExpiry) return false;
                              const end = new Date(it.warrantyExpiry);
                              end.setHours(23, 59, 59, 999);
                              return end >= now;
                            });
                            const hasAnyWarranty = ord.items?.some(it =>
                              it.warrantyMonths > 0 || it.warrantyExpiry || (it.warrantyPeriod && !String(it.warrantyPeriod).toLowerCase().includes('không') && !String(it.warrantyPeriod).toLowerCase().includes('từ chối'))
                            );
                            const isOrderReturned = (ord.status || '').toUpperCase() === 'RETURNED';
                            const isOrderCancelled = (ord.status || '').toUpperCase() === 'CANCELLED';
                            const isPendingShip = (ord.status || '').toUpperCase() === 'PENDING_SHIPPING' || (ord.isShipping && !ord.isDelivered);

                            return (
                              <tr
                                key={ord.id || idx}
                                style={{ cursor: 'pointer' }}
                                onClick={() => setSelectedAccessoryOrder(ord)}
                                title="Nhấp để xem chi tiết đầy đủ đơn bán phụ kiện"
                              >
                                <td className="ps-3 py-3">
                                  <span className="badge bg-primary-subtle text-primary border border-primary-subtle fw-bold px-2 py-1">
                                    {ord.orderCode || 'Lẻ'}
                                  </span>
                                  <div className="small text-muted mt-1">{saleDateText}</div>
                                </td>
                                <td className="py-3">
                                  <div className="fw-semibold text-dark">{ord.customerName || 'Khách vãng lai'}</div>
                                  <div className="small text-secondary">{ord.customerPhone || '—'}</div>
                                </td>
                                <td className="py-3">
                                  <div className="d-flex flex-wrap gap-1">
                                    {ord.items && ord.items.length > 0 ? (
                                      ord.items.map((it, iIdx) => (
                                        <span key={iIdx} className="badge bg-light text-dark border p-1 px-2 fw-normal">
                                          <strong className="text-primary">{it.accessoryName}</strong>
                                          {it.quantity > 1 && ` (x${it.quantity})`}
                                          {it.warrantyPeriod ? (
                                            <span className="ms-1 text-success fw-bold">[{it.warrantyPeriod}]</span>
                                          ) : it.warrantyMonths > 0 ? (
                                            <span className="ms-1 text-success fw-bold">[{it.warrantyMonths}T]</span>
                                          ) : (
                                            <span className="ms-1 text-muted">[0T]</span>
                                          )}
                                        </span>
                                      ))
                                    ) : (
                                      <span className="text-muted small">Không có sản phẩm</span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-3 text-end">
                                  <span className="fw-bold text-primary">
                                    {formatCurrency(ord.finalAmount ?? ord.totalAmount ?? 0)} đ
                                  </span>
                                </td>
                                <td className="py-3 text-center">
                                  {isOrderReturned ? (
                                    <span className="badge bg-danger-subtle text-danger border border-danger-subtle rounded-pill px-2 py-1">
                                      Đã hoàn trả (Hủy BH)
                                    </span>
                                  ) : isOrderCancelled ? (
                                    <span className="badge bg-secondary-subtle text-secondary rounded-pill px-2 py-1">
                                      Đã hủy đơn
                                    </span>
                                  ) : isPendingShip && !hasValidWarranty && hasAnyWarranty ? (
                                    <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle rounded-pill px-2 py-1">
                                      <Clock size={12} className="me-1 mb-1 d-inline" /> Chờ giao (Chưa tính BH)
                                    </span>
                                  ) : hasValidWarranty ? (
                                    <span className="badge bg-success bg-opacity-10 text-success border border-success border-opacity-25 rounded-pill px-2 py-1">
                                      <ShieldCheck size={12} className="me-1 mb-1 d-inline" /> Còn hạn BH
                                    </span>
                                  ) : hasAnyWarranty ? (
                                    <span className="badge bg-danger bg-opacity-10 text-danger border border-danger border-opacity-25 rounded-pill px-2 py-1">
                                      <AlertCircle size={12} className="me-1 mb-1 d-inline" /> Hết hạn BH
                                    </span>
                                  ) : (
                                    <span className="badge bg-secondary bg-opacity-10 text-secondary rounded-pill px-2 py-1">
                                      Không bảo hành
                                    </span>
                                  )}
                                </td>
                                <td className="py-3 text-end pe-3" onClick={(e) => e.stopPropagation()}>
                                  <div className="d-inline-flex justify-content-end gap-1 flex-nowrap">
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-outline-primary py-1 px-2 fw-medium d-inline-flex align-items-center gap-1 text-nowrap"
                                      onClick={() => handleOpenEditAccessoryOrder(ord)}
                                      title={canEditOrder ? 'Chỉnh sửa hóa đơn phụ kiện này' : 'Yêu cầu quyền: Sửa thông tin đơn bán'}
                                    >
                                      <Edit3 size={13} />
                                      <span>Sửa</span>
                                      {!canEditOrder && <Lock size={11} className="text-warning" />}
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-light border py-1 px-2 fw-medium text-nowrap"
                                      onClick={() => setSelectedAccessoryOrder(ord)}
                                    >
                                      Chi tiết
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="p-5 text-center text-muted">Không có phụ kiện nào khớp với từ khóa tìm kiếm.</div>
                  )
                )}


                {/* TAB 3: DỊCH VỤ SỬA CHỮA */}
                {activeTab === 'REPAIRS' && (
                  filteredRepairs.length > 0 ? (
                    <div className="table-responsive">
                      <table className="table table-hover align-middle mb-0 bg-white">
                        <thead className="table-light text-secondary small text-uppercase fw-semibold">
                          <tr>
                            <th className="ps-3 py-3" style={{ width: '14%' }}>Mã phiếu & Ngày làm</th>
                            <th className="py-3" style={{ width: '18%' }}>Thiết bị & Khách hàng</th>
                            <th className="py-3" style={{ width: '32%' }}>Các dịch vụ & Linh kiện</th>
                            <th className="py-3 text-end" style={{ width: '12%' }}>Tổng hóa đơn</th>
                            <th className="py-3 text-center" style={{ width: '11%' }}>Trạng thái BH</th>
                            <th className="py-3 text-end pe-3" style={{ width: '13%' }}>Thao tác</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredRepairs.map((ord, idx) => {
                            const createdDateText = formatDate(ord.createdDate);
                            const now = new Date();
                            const hasValidWarranty = ord.items?.some(it => {
                              if (!it.warrantyExpiry) return false;
                              const end = new Date(it.warrantyExpiry);
                              end.setHours(23, 59, 59, 999);
                              return end >= now;
                            });
                            const hasAnyWarranty = ord.items?.some(it =>
                              it.warrantyMonths > 0 || it.warrantyExpiry || (it.warrantyPeriod && !String(it.warrantyPeriod).toLowerCase().includes('không') && !String(it.warrantyPeriod).toLowerCase().includes('từ chối'))
                            );
                            const isOrderCompleted = (ord.status || '').toUpperCase() === 'COMPLETED';
                            const isOrderCancelled = (ord.status || '').toUpperCase() === 'CANCELLED';

                            return (
                              <tr
                                key={ord.id || idx}
                                style={{ cursor: 'pointer' }}
                                onClick={() => setSelectedRepairOrder(ord)}
                                title="Nhấp để xem chi tiết đầy đủ của phiếu sửa chữa"
                              >
                                <td className="ps-3 py-3">
                                  <span className="badge bg-warning bg-opacity-20 text-warning-emphasis fw-bold px-2 py-1">
                                    {ord.orderCode}
                                  </span>
                                  <div className="small text-muted mt-1">{createdDateText}</div>
                                </td>
                                <td className="py-3">
                                  <div className="fw-bold text-dark">{ord.deviceModel}</div>
                                  <div className="small text-secondary">
                                    {ord.customerName} {ord.customerPhone && `• ${ord.customerPhone}`}
                                  </div>
                                  {(() => {
                                    const rMeta = getIntakeWarrantyMeta(ord.intakeWarrantyType, ord.items, ord.machineWarrantyExpiry, ord.createdDate);
                                    return (
                                      <div className="mt-1 d-flex flex-wrap align-items-center gap-1">
                                        <span className={`badge rounded-pill px-2 py-0.5 ${rMeta.badgeClass}`} style={{ fontSize: '0.68rem' }}>
                                          {rMeta.label}
                                        </span>
                                      </div>
                                    );
                                  })()}
                                </td>
                                <td className="py-3">
                                  <div className="d-flex flex-wrap gap-1">
                                    {ord.items && ord.items.length > 0 ? (
                                      ord.items.map((it, iIdx) => (
                                        <span key={iIdx} className="badge bg-light text-dark border p-1 px-2 fw-normal">
                                          <strong className="text-primary">{it.serviceName}</strong>
                                          {it.quantity > 1 && ` (x${it.quantity})`}
                                          {it.warrantyPeriod ? (
                                            <span className="ms-1 text-success fw-bold">[{it.warrantyPeriod}]</span>
                                          ) : it.warrantyMonths > 0 ? (
                                            <span className="ms-1 text-success fw-bold">[{it.warrantyMonths}T]</span>
                                          ) : (
                                            <span className="ms-1 text-muted">[KBH]</span>
                                          )}

                                        </span>
                                      ))
                                    ) : (
                                      <span className="text-muted small fst-italic">Chưa nhập dịch vụ</span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-3 text-end">
                                  <span className="fw-bold text-danger">
                                    {formatCurrency(ord.totalAmount)} đ
                                  </span>
                                </td>
                                <td className="py-3 text-center">
                                  {isOrderCancelled ? (
                                    <span className="badge bg-secondary-subtle text-secondary rounded-pill px-2 py-1">
                                      Đã hủy phiếu
                                    </span>
                                  ) : !isOrderCompleted ? (
                                    <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle rounded-pill px-2 py-1">
                                      Chờ hoàn tất (TT 3)
                                    </span>
                                  ) : hasValidWarranty ? (
                                    <span className="badge bg-success bg-opacity-10 text-success border border-success border-opacity-25 rounded-pill px-2 py-1">
                                      <ShieldCheck size={12} className="me-1 mb-1 d-inline" /> Còn hạn BH
                                    </span>
                                  ) : hasAnyWarranty ? (
                                    <span className="badge bg-danger bg-opacity-10 text-danger border border-danger border-opacity-25 rounded-pill px-2 py-1">
                                      <AlertCircle size={12} className="me-1 mb-1 d-inline" /> Hết hạn BH
                                    </span>
                                  ) : (
                                    <span className="badge bg-secondary bg-opacity-10 text-secondary rounded-pill px-2 py-1">
                                      Không bảo hành
                                    </span>
                                  )}
                                </td>
                                <td className="py-3 text-end pe-3" onClick={(e) => e.stopPropagation()}>
                                  <div className="d-inline-flex justify-content-end gap-1 flex-nowrap">
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-outline-primary py-1 px-2 fw-medium d-inline-flex align-items-center gap-1 text-nowrap"
                                      onClick={() => handleOpenEditRepairOrder(ord)}
                                      title={canEditRepairOrder ? 'Chỉnh sửa phiếu dịch vụ này' : 'Yêu cầu quyền: Sửa đơn (ORDER_EDIT) hoặc Sửa chữa (SERVICE_REPAIR)'}
                                    >
                                      <Edit3 size={13} />
                                      <span>Sửa</span>
                                      {!canEditRepairOrder && <Lock size={11} className="text-warning" />}
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-light border py-1 px-2 fw-medium text-nowrap"
                                      onClick={() => setSelectedRepairOrder(ord)}
                                    >
                                      Chi tiết
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="p-5 text-center text-muted">Không có dịch vụ sửa chữa nào khớp với từ khóa tìm kiếm.</div>
                  )
                )}
                {/* TAB 4: LINH KIỆN BÁN LẺ */}
                {activeTab === 'PARTS' && (
                  filteredParts.length > 0 ? (
                    <div className="table-responsive">
                      <table className="table table-hover align-middle mb-0 bg-white">
                        <thead className="table-light text-secondary small text-uppercase fw-semibold">
                          <tr>
                            <th className="ps-3 py-3">Mã đơn &amp; Ngày bán</th>
                            <th className="py-3">Khách hàng</th>
                            <th className="py-3">Linh kiện &amp; Bảo hành</th>
                            <th className="py-3 text-end">Thực thu</th>
                            <th className="py-3 text-center">Trạng thái</th>
                            <th className="py-3 text-end pe-3">Thao tác</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredParts.map((ord, idx) => {
                            const isReturned = (ord.status || '').toUpperCase() === 'RETURNED';
                            const isPendingShip = (ord.status || '').toUpperCase() === 'PENDING_SHIPPING' || (ord.isShipping && !ord.isDelivered);
                            return (
                              <tr key={ord.id || idx}>
                                <td className="ps-3 py-3">
                                  <div className="fw-bold text-primary">#{ord.orderCode}</div>
                                  <div className="small text-muted">{formatDate(ord.saleDate)}</div>
                                </td>
                                <td className="py-3">
                                  <div className="fw-semibold text-dark">{ord.customerName}</div>
                                  <div className="small text-muted">{ord.customerPhone}</div>
                                  {ord.targetDevice && <div className="small text-info-emphasis">Máy: {ord.targetDevice}</div>}
                                </td>
                                <td className="py-3">
                                  <div className="d-flex flex-column gap-1">
                                    {(ord.items || []).map((it, iIdx) => {
                                      const expInfo = it.warrantyExpiry ? getItemExpiryStatus(it.warrantyExpiry) : null;
                                      return (
                                        <div key={iIdx} className="small">
                                          <strong className="text-dark">{it.partName}</strong>{' '}
                                          <span className="text-muted">(x{it.quantity})</span>
                                          {it.serialNumber && (
                                            <span className="badge bg-info-subtle text-info-emphasis ms-1">SN: {it.serialNumber}</span>
                                          )}
                                          <span className="ms-2 badge bg-light text-dark border">
                                            {it.warrantyPeriod || 'Không BH'}
                                            {it.warrantyExpiry ? ` • Hết: ${formatDate(it.warrantyExpiry)}` : ''}
                                          </span>
                                          {expInfo && (
                                            <span className={`ms-1 badge ${expInfo.isExpired ? 'bg-danger-subtle text-danger' : 'bg-success-subtle text-success'}`}>
                                              {expInfo.isExpired ? 'Hết hạn' : 'Còn BH'}
                                            </span>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                </td>
                                <td className="py-3 text-end fw-bold text-danger">
                                  {formatCurrency(ord.finalAmount ?? ord.totalAmount ?? 0)} đ
                                </td>
                                <td className="py-3 text-center">
                                  {isReturned ? (
                                    <span className="badge bg-danger-subtle text-danger rounded-pill px-2 py-1">Đã hoàn trả</span>
                                  ) : isPendingShip ? (
                                    <span className="badge bg-warning-subtle text-warning-emphasis rounded-pill px-2 py-1">Chờ giao (Ship)</span>
                                  ) : (
                                    <span className="badge bg-success-subtle text-success rounded-pill px-2 py-1">Hoàn tất</span>
                                  )}
                                </td>
                                <td className="py-3 text-end pe-3">
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-outline-primary d-inline-flex align-items-center gap-1"
                                    onClick={() => inPhieuBanLinhKien(ord)}
                                  >
                                    <Printer size={14} /> In phiếu
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="p-5 text-center text-muted">Không có đơn bán linh kiện nào khớp với từ khóa tìm kiếm.</div>
                  )
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Modal Chi Tiết Đơn Hàng Máy */}
      {selectedOrder && (
        <ModalChiTietDonHang
          order={selectedOrder}
          statusInfo={getWarrantyStatus(
            selectedOrder.saleDate,
            selectedOrder.warrantyPeriod,
            selectedOrder.isVoided,
            selectedOrder.warrantyExpiry,
            selectedOrder.isInStock,
            selectedOrder.isShipping,
            selectedOrder.isDelivered,
            selectedOrder.deliveryDate,
            selectedOrder.closeType,
            selectedOrder.warrantyCancelled
          )}
          onConfirmDelivery={handleOpenConfirmDelivery}
          onReturnOrder={handleOpenReturnOrder}
          onClose={() => setSelectedOrder(null)}
        />
      )}

      {/* Modal Xác Nhận Hoàn Hàng / Thu Hồi Máy Về Kho */}
      {returningOrder && (
        <ModalHoanTraMay
          order={returningOrder}
          returnReason={returnReason}
          setReturnReason={setReturnReason}
          returnState={returnState}
          setReturnState={setReturnState}
          restoreCharger={restoreCharger}
          setRestoreCharger={setRestoreCharger}
          restoreAccessories={restoreAccessories}
          setRestoreAccessories={setRestoreAccessories}
          restoreUpgradeParts={restoreUpgradeParts}
          setRestoreUpgradeParts={setRestoreUpgradeParts}
          returnSalePrice={returnSalePrice}
          setReturnSalePrice={setReturnSalePrice}
          isSubmitting={isSubmittingReturn}
          idPrefix="returnBh"
          onSubmit={handleReturnSubmit}
          onClose={() => setReturningOrder(null)}
        />
      )}

      {/* Modal Xác Nhận Giao Hàng & Kích Hoạt Bảo Hành */}
      {confirmingDeliveryOrder && (
        <ModalXacNhanGiaoHang
          order={confirmingDeliveryOrder}
          confirmDeliveryDate={confirmDeliveryDate}
          setConfirmDeliveryDate={setConfirmDeliveryDate}
          isConfirmingDelivery={isConfirmingDelivery}
          onSubmit={handleConfirmDeliverySubmit}
          onClose={() => setConfirmingDeliveryOrder(null)}
        />
      )}

      {/* Modal Chi Tiết Hóa Đơn Dịch Vụ Sửa Chữa */}
      {selectedRepairOrder && (
        <ModalChiTietSuaChua
          order={selectedRepairOrder}
          canEditOrder={canEditRepairOrder}
          onEdit={handleOpenEditRepairOrder}
          onClose={() => setSelectedRepairOrder(null)}
        />
      )}

      {/* Modal Chi Tiết Hóa Đơn Bán Phụ Kiện */}
      {selectedAccessoryOrder && (
        <ModalChiTietPhuKien
          order={selectedAccessoryOrder}
          canEditOrder={canEditOrder}
          onEdit={handleOpenEditAccessoryOrder}
          onClose={() => setSelectedAccessoryOrder(null)}
        />
      )}

      {/* Modal Chỉnh Sửa Đơn Máy */}
      {editingMachineOrder && (
        <ModalSuaDonMay
          order={editingMachineOrder}
          onClose={() => setEditingMachineOrder(null)}
          onSuccess={() => handleSearch()}
        />
      )}

      {/* Modal Chỉnh Sửa Đơn Phụ Kiện */}
      {editingAccessoryOrder && (
        <ModalSuaDonPhuKien
          order={editingAccessoryOrder}
          onClose={() => setEditingAccessoryOrder(null)}
          onSuccess={() => handleSearch()}
        />
      )}

      {/* Modal Chỉnh Sửa Phiếu Sửa Chữa */}
      {editingRepairOrder && (
        <ModalSuaDonSuaChua
          order={editingRepairOrder}
          onClose={() => setEditingRepairOrder(null)}
          onSuccess={() => handleSearch()}
        />
      )}
    </div>
  );
}
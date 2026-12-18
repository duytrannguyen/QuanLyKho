import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Truck, Clock, CheckCircle2, Search, RotateCcw, Edit3,
  ShieldCheck, AlertCircle, FileText, RefreshCw, Lock, Laptop, Cpu
} from 'lucide-react';
import { apiBaoHanh, apiLinhKien } from '../../api';
import { useToast } from '../../contexts/notification/NguCanhThongBao';
import { useAuth } from '../../contexts/NguCanhXacThuc';
import ModalChiTietDonHang from '../KiemTraBaoHanh/ModalChiTietDonHang';
import ModalSuaDonMay from '../KiemTraBaoHanh/ModalSuaDonMay';
import ModalXacNhanGiaoHang from '../KiemTraBaoHanh/ModalXacNhanGiaoHang';
import ModalHoanTraMay from '../KiemTraBaoHanh/ModalHoanTraMay';
import PhanTrang from '../../components/common/PhanTrang';
import BoLocNgayVaSapXep, { filterAndSortByDate } from '../../components/common/BoLocNgayVaSapXep';
import { formatCurrency, formatDate, getCleanWarrantyType, getTodayDateString, parseCurrency } from '../../utils/dinh_dang';

export default function TrangDonShip() {
  const { showToast } = useToast();
  const { hasPermission, requirePermission } = useAuth();
  const canConfirmShip = hasPermission('SHIP_MANAGE');
  const canEditOrder = hasPermission('ORDER_EDIT');
  const canReturnOrder = hasPermission('ORDER_RETURN');

  // Active Tab: 'PENDING' (Chờ giao) | 'DELIVERED' (Đã hoàn thành)
  const [activeTab, setActiveTab] = useState('PENDING');
  // Bộ lọc loại đơn ship: 'ALL' | 'MACHINE' | 'PART'
  const [orderTypeFilter, setOrderTypeFilter] = useState('ALL');

  // Dữ liệu danh sách đơn & Thống kê
  const [orders, setOrders] = useState([]);
  const [summary, setSummary] = useState({
    total: 0,
    pending: 0,
    delivered: 0,
    machineTotal: 0,
    machinePending: 0,
    machineDelivered: 0,
    partTotal: 0,
    partPending: 0,
    partDelivered: 0
  });
  const [isLoading, setIsLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sortOrder, setSortOrder] = useState('DESC');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Phân trang
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Modals state
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [editingOrder, setEditingOrder] = useState(null);
  const [confirmingOrder, setConfirmingOrder] = useState(null);
  const [confirmDeliveryDate, setConfirmDeliveryDate] = useState(getTodayDateString());
  const [isSubmittingDelivery, setIsSubmittingDelivery] = useState(false);

  // Return modal state
  const [returningOrder, setReturningOrder] = useState(null);
  const [returnReason, setReturnReason] = useState('Khách từ chối nhận hàng / Hoàn hàng về kho');
  const [returnState, setReturnState] = useState('READY');
  const [restoreCharger, setRestoreCharger] = useState(true);
  const [restoreAccessories, setRestoreAccessories] = useState(true);
  const [restoreUpgradeParts, setRestoreUpgradeParts] = useState(true);
  const [returnSalePrice, setReturnSalePrice] = useState('');
  const [forfeitDeposit, setForfeitDeposit] = useState(false);
  const [retainedDepositAmount, setRetainedDepositAmount] = useState('');
  const [isSubmittingReturn, setIsSubmittingReturn] = useState(false);

  // Tải danh sách đơn ship (Tập trung Máy móc & Linh kiện)
  const fetchOrders = useCallback(async () => {
    setIsLoading(true);
    try {
      const statusParam = activeTab === 'PENDING' ? 'pending' : 'delivered';
      const res = await apiBaoHanh.getShippingOrders({
        status: statusParam,
        orderType: orderTypeFilter,
        keyword: debouncedSearchTerm.trim() || undefined
      });
      const data = res.data?.data || res.data || {};
      setOrders(data.orders || []);
      setSummary({
        total: Number(data.total) || 0,
        pending: Number(data.pending) || 0,
        delivered: Number(data.delivered) || 0,
        machineTotal: Number(data.machineTotal) || 0,
        machinePending: Number(data.machinePending) || 0,
        machineDelivered: Number(data.machineDelivered) || 0,
        partTotal: Number(data.partTotal) || 0,
        partPending: Number(data.partPending) || 0,
        partDelivered: Number(data.partDelivered) || 0,
      });
    } catch (err) {
      showToast(err.userMessage || err.message || 'Lỗi khi tải danh sách đơn ship', 'danger');
      setOrders([]);
    } finally {
      setIsLoading(false);
    }
  }, [activeTab, orderTypeFilter, debouncedSearchTerm, showToast]);

  useEffect(() => {
    fetchOrders();
    setCurrentPage(1); // Reset về trang 1 khi đổi tab hoặc tìm kiếm
  }, [fetchOrders]);

  // Lọc theo ngày, sắp xếp & phân trang dữ liệu ở phía client
  const filteredOrders = useMemo(() => {
    return filterAndSortByDate(orders, (o) => o.saleDate || o.deliveryDate || o.createdAt, fromDate, toDate, sortOrder);
  }, [orders, fromDate, toDate, sortOrder]);

  useEffect(() => {
    setCurrentPage(1);
  }, [fromDate, toDate, sortOrder]);

  const paginatedOrders = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredOrders.slice(start, start + pageSize);
  }, [filteredOrders, currentPage, pageSize]);

  const totalPages = Math.ceil(filteredOrders.length / pageSize) || 1;

  // Xử lý xác nhận khách đã nhận hàng
  const handleOpenConfirm = (order) => {
    if (!requirePermission('SHIP_MANAGE', showToast, 'Xác nhận giao đơn ship thành công')) return;
    setConfirmingOrder(order);
    setConfirmDeliveryDate(getTodayDateString());
  };

  const handleConfirmSubmit = async (e) => {
    e?.preventDefault();
    if (!confirmingOrder || !confirmDeliveryDate) return;

    const saleDateStr = confirmingOrder.saleDate ? String(confirmingOrder.saleDate).slice(0, 10) : '';
    if (saleDateStr && confirmDeliveryDate < saleDateStr) {
      showToast(`Ngày khách nhận hàng không được nhỏ hơn ngày bán (${saleDateStr})`, 'danger');
      return;
    }

    setIsSubmittingDelivery(true);
    try {
      if (confirmingOrder.orderType === 'PART') {
        await apiLinhKien.confirmDelivery(confirmingOrder.partOrderId || confirmingOrder.id, {
          deliveryDate: confirmDeliveryDate
        });
        showToast(`Đã xác nhận khách nhận đơn linh kiện ${confirmingOrder.orderCode}! Bảo hành đã được kích hoạt.`, 'success');
      } else {
        await apiBaoHanh.confirmDelivery(confirmingOrder.cycleId, {
          deliveryDate: confirmDeliveryDate
        });
        showToast(`Đã xác nhận khách nhận máy ${confirmingOrder.serialKey}! Bảo hành đã được kích hoạt.`, 'success');
      }
      setConfirmingOrder(null);
      if (selectedOrder && selectedOrder.cycleId === confirmingOrder.cycleId) {
        setSelectedOrder(null);
      }
      fetchOrders();
    } catch (err) {
      showToast(err.userMessage || err.message || 'Lỗi khi xác nhận giao hàng', 'danger');
    } finally {
      setIsSubmittingDelivery(false);
    }
  };

  // Xử lý hoàn hàng / hủy giao
  const handleOpenReturn = (order) => {
    if (!requirePermission('ORDER_RETURN', showToast, 'Đổi trả & Hoàn đơn hàng ship về kho')) return;
    setReturningOrder(order);
    setReturnReason('Khách từ chối nhận hàng / Hoàn hàng về kho');
    setReturnState('READY');
    setRestoreCharger(true);
    setRestoreAccessories(true);
    setRestoreUpgradeParts(true);
    setForfeitDeposit(false);
    setRetainedDepositAmount(Number(order.depositAmount) > 0 ? String(Number(order.depositAmount)) : '');

    // Tự động xác định giá gốc niêm yết của máy (ưu tiên grossRevenue lúc xuất bán, fallback defaultSalePrice)
    const origPrice = Number(order.grossRevenue) > 0
      ? Number(order.grossRevenue)
      : (Number(order.defaultSalePrice) > 0 ? Number(order.defaultSalePrice) : Number(order.salePrice));
    setReturnSalePrice(origPrice > 0 ? String(origPrice) : '');
  };

  const handleReturnSubmit = async (e) => {
    e?.preventDefault();
    if (!returningOrder) return;

    const maxDeposit = Number(returningOrder.depositAmount) || 0;
    const parsedRetained = forfeitDeposit ? (Number(parseCurrency(retainedDepositAmount)) || 0) : 0;
    if (forfeitDeposit && parsedRetained > maxDeposit) {
      showToast('Số tiền giữ cọc không được vượt quá tiền đặt cọc của đơn hàng', 'danger');
      return;
    }

    setIsSubmittingReturn(true);
    try {
      if (returningOrder.orderType === 'PART') {
        await apiLinhKien.returnOrder(returningOrder.partOrderId || returningOrder.id, {
          reason: returnReason,
          forfeitDeposit,
          retainedDepositAmount: parsedRetained
        });
        showToast(`Đã hoàn đơn linh kiện ${returningOrder.orderCode} và cộng lại tồn kho thành công!`, 'success');
      } else {
        const parsedPrice = parseCurrency(returnSalePrice);
        await apiBaoHanh.returnShippingOrder(returningOrder.cycleId, {
          reason: returnReason,
          returnState,
          restoreCharger,
          restoreAccessories,
          restoreUpgradeParts,
          salePrice: parsedPrice > 0 ? parsedPrice : null,
          forfeitDeposit,
          retainedDepositAmount: parsedRetained
        });
        showToast(`Đã hoàn đơn hàng ${returningOrder.orderCode || returningOrder.cycleId}! Máy đã được nhập lại kho với giá gốc niêm yết.`, 'success');
      }
      setReturningOrder(null);
      if (selectedOrder && selectedOrder.cycleId === returningOrder.cycleId) {
        setSelectedOrder(null);
      }
      fetchOrders();
    } catch (err) {
      showToast(err.userMessage || err.message || 'Lỗi khi hoàn đơn hàng', 'danger');
    } finally {
      setIsSubmittingReturn(false);
    }
  };

  // Helper tính trạng thái bảo hành đơn máy
  const computeWarrantyInfo = (order) => {
    if (!order.isDelivered) {
      return {
        status: 'PENDING',
        text: 'Chờ khách nhận hàng',
        badge: 'bg-warning bg-opacity-10 text-warning border border-warning border-opacity-25',
        icon: Clock,
        endDate: null
      };
    }

    if (order.warrantyExpiry) {
      const now = new Date();
      const end = new Date(order.warrantyExpiry);
      end.setHours(23, 59, 59, 999);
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
      }
      return {
        status: 'VALID',
        text: 'Còn hạn bảo hành',
        badge: 'bg-success bg-opacity-10 text-success border border-success border-opacity-25',
        icon: ShieldCheck,
        endDate: end,
        diffDays
      };
    }

    return {
      status: 'CUSTOM',
      text: 'Theo thỏa thuận',
      badge: 'bg-info bg-opacity-10 text-info border border-info border-opacity-25',
      icon: FileText,
      endDate: null
    };
  };

  return (
    <div className="container-fluid py-3 position-relative bg-light">

      {/* 1. Header Trang */}
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4 bg-white p-4 rounded-4 shadow-sm border">
        <div>
          <h4 className="fw-bold text-dark m-0 d-flex align-items-center gap-2">
            <div className="p-2 bg-primary bg-opacity-10 text-primary rounded-3">
              <Truck size={24} />
            </div>
            Quản Lý Đơn Ship & Giao Hàng
          </h4>
          <div className="text-muted small mt-1">
            Theo dõi tiến độ giao hàng từ xa, kiểm soát đơn chờ và tự động kích hoạt bảo hành từ ngày khách nhận.
          </div>
        </div>

        <button
          type="button"
          className="btn btn-outline-primary rounded-pill px-3 py-2 d-flex align-items-center gap-2 shadow-sm fw-medium"
          onClick={fetchOrders}
          disabled={isLoading}
        >
          <RefreshCw size={16} className={isLoading ? 'spinner-border spinner-border-sm border-0' : ''} />
          <span>Làm mới dữ liệu</span>
        </button>
      </div>

      {/* 2. KPI Cards Thống Kê Nhanh */}
      <div className="row g-3 mb-4">
        <div className="col-12 col-md-4">
          <div
            className={`card border-0 shadow-sm rounded-4 p-3 transition-all ${activeTab === 'PENDING' ? 'border-start border-4 border-warning bg-warning bg-opacity-10 shadow' : 'bg-white'}`}
            style={{ cursor: 'pointer' }}
            onClick={() => setActiveTab('PENDING')}
          >
            <div className="d-flex justify-content-between align-items-center">
              <div>
                <span className="text-muted small text-uppercase fw-bold">Đơn chờ khách nhận</span>
                <h3 className="fw-bold text-warning mb-0 mt-1">{summary.pending}</h3>
              </div>
              <div className="p-3 bg-warning bg-opacity-25 text-warning rounded-4">
                <Clock size={24} />
              </div>
            </div>
            <div className="small text-muted mt-2">
              Chưa kích hoạt bảo hành (Đang vận chuyển)
            </div>
          </div>
        </div>

        <div className="col-12 col-md-4">
          <div
            className={`card border-0 shadow-sm rounded-4 p-3 transition-all ${activeTab === 'DELIVERED' ? 'border-start border-4 border-success bg-success bg-opacity-10 shadow' : 'bg-white'}`}
            style={{ cursor: 'pointer' }}
            onClick={() => setActiveTab('DELIVERED')}
          >
            <div className="d-flex justify-content-between align-items-center">
              <div>
                <span className="text-muted small text-uppercase fw-bold">Đơn đã giao thành công</span>
                <h3 className="fw-bold text-success mb-0 mt-1">{summary.delivered}</h3>
              </div>
              <div className="p-3 bg-success bg-opacity-25 text-success rounded-4">
                <CheckCircle2 size={24} />
              </div>
            </div>
            <div className="small text-muted mt-2">
              Đã nhận hàng & Đang chạy bảo hành
            </div>
          </div>
        </div>

        <div className="col-12 col-md-4">
          <div className="card border-0 shadow-sm rounded-4 p-3 bg-white">
            <div className="d-flex justify-content-between align-items-center">
              <div>
                <span className="text-muted small text-uppercase fw-bold">Tổng đơn ship xa</span>
                <h3 className="fw-bold text-primary mb-0 mt-1">{summary.total}</h3>
              </div>
              <div className="p-3 bg-primary bg-opacity-10 text-primary rounded-4">
                <Truck size={24} />
              </div>
            </div>
            <div className="small text-muted mt-2">
              Tất cả các đơn gửi xa trên toàn hệ thống
            </div>
          </div>
        </div>
      </div>

      {/* 3. Khối Nội Dung & Tabs */}
      <div className="card border-0 shadow-sm rounded-4 overflow-hidden bg-white mb-4">

        {/* Tab Header & Search */}
        <div className="card-header bg-white border-bottom p-3">
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-3">

            {/* Tabs Selector */}
            <ul className="nav nav-pills gap-2">
              <li className="nav-item">
                <button
                  type="button"
                  className={`nav-link rounded-pill px-4 py-2 fw-bold d-flex align-items-center gap-2 shadow-sm ${activeTab === 'PENDING' ? 'active bg-warning text-dark' : 'text-secondary bg-light'
                    }`}
                  onClick={() => setActiveTab('PENDING')}
                >
                  <Clock size={16} />
                  <span>Đơn chờ nhận hàng</span>
                  <span className="badge rounded-pill bg-white text-dark ms-1">{summary.pending}</span>
                </button>
              </li>
              <li className="nav-item">
                <button
                  type="button"
                  className={`nav-link rounded-pill px-4 py-2 fw-bold d-flex align-items-center gap-2 shadow-sm ${activeTab === 'DELIVERED' ? 'active bg-success text-white' : 'text-secondary bg-light'
                    }`}
                  onClick={() => setActiveTab('DELIVERED')}
                >
                  <CheckCircle2 size={16} />
                  <span>Đơn đã hoàn thành</span>
                  <span className="badge rounded-pill bg-white text-dark ms-1">{summary.delivered}</span>
                </button>
              </li>
            </ul>

            {/* Thanh Tìm Kiếm */}
            <div className="d-flex align-items-center gap-2 flex-grow-1 flex-md-grow-0" style={{ minWidth: '240px', maxWidth: '360px' }}>
              <div className="input-group shadow-sm rounded-pill overflow-hidden border">
                <span className="input-group-text bg-white border-0 ps-3">
                  <Search size={16} className="text-muted" />
                </span>
                <input
                  type="text"
                  className="form-control border-0 bg-white shadow-none ps-2"
                  placeholder="Tìm Serial, Khách, SĐT, Mã đơn..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
                {searchTerm && (
                  <button
                    type="button"
                    className="btn btn-white border-0 text-secondary"
                    onClick={() => setSearchTerm('')}
                    title="Xóa tìm kiếm"
                  >
                    ×
                  </button>
                )}
              </div>
            </div>

          </div>
          <div className="pt-3 mt-3 border-top d-flex flex-wrap justify-content-between align-items-center gap-3">
            <div className="d-flex flex-wrap align-items-center gap-2">
              <span className="text-secondary small fw-semibold me-1">Phân loại đơn:</span>
              <button
                type="button"
                className={`btn btn-sm rounded-pill px-3 py-1 fw-semibold ${orderTypeFilter === 'ALL' ? 'btn-primary text-white shadow-sm' : 'btn-light border text-secondary'}`}
                onClick={() => setOrderTypeFilter('ALL')}
              >
                Tất cả ({activeTab === 'PENDING' ? summary.machinePending + summary.partPending : summary.machineDelivered + summary.partDelivered})
              </button>
              <button
                type="button"
                className={`btn btn-sm rounded-pill px-3 py-1 fw-semibold d-inline-flex align-items-center gap-1 ${orderTypeFilter === 'MACHINE' ? 'btn-primary text-white shadow-sm' : 'btn-light border text-secondary'}`}
                onClick={() => setOrderTypeFilter('MACHINE')}
              >
                <Laptop size={13} />
                Máy móc ({activeTab === 'PENDING' ? summary.machinePending : summary.machineDelivered})
              </button>
              <button
                type="button"
                className={`btn btn-sm rounded-pill px-3 py-1 fw-semibold d-inline-flex align-items-center gap-1 ${orderTypeFilter === 'PART' ? 'btn-success text-white shadow-sm' : 'btn-light border text-secondary'}`}
                onClick={() => setOrderTypeFilter('PART')}
              >
                <Cpu size={13} />
                Linh kiện ({activeTab === 'PENDING' ? summary.partPending : summary.partDelivered})
              </button>
            </div>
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

        {/* 4. Danh Sách Đơn Hàng */}
        <div className="card-body p-0">
          {isLoading ? (
            <div className="text-center py-5 my-5">
              <div className="spinner-border text-primary mb-3" role="status"></div>
              <h6 className="text-muted fw-semibold">Đang tải danh sách đơn ship...</h6>
            </div>
          ) : orders.length === 0 ? (
            <div className="text-center py-5 my-5">
              <div className="bg-light rounded-circle d-inline-flex p-4 mb-3 shadow-sm text-secondary opacity-50">
                <Truck size={48} />
              </div>
              <h5 className="fw-bold text-dark">
                {activeTab === 'PENDING' ? 'Hiện không có đơn nào đang chờ giao' : 'Chưa có đơn ship nào hoàn thành'}
              </h5>
              <p className="text-muted mb-0">
                {searchTerm ? `Không có kết quả khớp với từ khóa "${searchTerm}"` : 'Tất cả các đơn ship sẽ xuất hiện tại đây khi được tạo từ trang bán hàng.'}
              </p>
            </div>
          ) : (
            <>
              <div className="table-responsive">
                <table className="table table-hover align-middle mb-0">
                  <thead className="table-light text-secondary small text-uppercase fw-bold">
                    <tr>
                      <th className="ps-3 py-3 text-center" style={{ width: '4%' }}>STT</th>
                      <th className="py-3" style={{ width: '21%' }}>Máy & Cấu hình</th>
                      <th className="py-3" style={{ width: '11%' }}>Số Serial</th>
                      <th className="py-3" style={{ width: '16%' }}>Khách hàng & SĐT</th>
                      <th className="py-3" style={{ width: '10%' }}>Ngày gửi đơn</th>
                      <th className="py-3" style={{ width: '10%' }}>Gói bảo hành</th>
                      <th className="py-3 text-center" style={{ width: '12%' }}>
                        {activeTab === 'PENDING' ? 'Trạng thái giao' : 'Ngày nhận & Hạn BH'}
                      </th>
                      <th className="py-3 text-end pe-3" style={{ width: '16%' }}>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedOrders.map((order, idx) => {
                      const absoluteIndex = (currentPage - 1) * pageSize + idx + 1;
                      const warrantyInfo = computeWarrantyInfo(order);

                      return (
                        <tr
                          key={order.cycleId || idx}
                          onClick={() => setSelectedOrder(order)}
                          style={{ cursor: 'pointer' }}
                          title="Bấm để xem chi tiết đơn hàng"
                        >
                          {/* STT */}
                          <td className="ps-3 py-3 text-center text-muted fw-semibold font-monospace">
                            {absoluteIndex}
                          </td>

                          {/* Sản phẩm & Cấu hình */}
                          <td className="py-3">
                            <div className="d-flex align-items-center gap-1.5 flex-wrap mb-1">
                              {order.orderType === 'PART' ? (
                                <span className="badge bg-success bg-opacity-10 text-success border border-success-subtle d-inline-flex align-items-center gap-1">
                                  <Cpu size={11} /> Linh kiện
                                </span>
                              ) : (
                                <span className="badge bg-primary bg-opacity-10 text-primary border border-primary-subtle d-inline-flex align-items-center gap-1">
                                  <Laptop size={11} /> Máy móc
                                </span>
                              )}
                              {(order.orderCode || order.sourceReference) && (
                                <span className="badge bg-light text-secondary border font-monospace">
                                  #{order.orderCode || order.sourceReference}
                                </span>
                              )}
                            </div>
                            <div className="fw-bold text-dark">{order.sourceModelText || 'Không rõ sản phẩm'}</div>
                            {order.configInfo && (
                              <div className="small text-muted line-clamp-2 mt-1" title={order.configInfo}>
                                {order.configInfo}
                              </div>
                            )}
                          </td>

                          {/* Số Serial / SKU */}
                          <td className="py-3">
                            <span className="font-monospace fw-semibold bg-light px-2 py-1 rounded border text-dark">
                              {order.serialKey}
                            </span>
                          </td>

                          {/* Khách hàng & SĐT & Vận đơn */}
                          <td className="py-3">
                            <div className="fw-semibold text-dark">{order.customerName || 'Khách lẻ'}</div>
                            <div className="small text-muted">{order.customerPhone || '—'}</div>
                            {(order.shippingCarrier || order.trackingCode) && (
                              <div className="small text-primary mt-1 font-monospace" style={{ fontSize: '11px' }}>
                                🚚 {order.shippingCarrier || 'Vận chuyển'} {order.trackingCode ? `[${order.trackingCode}]` : ''}
                              </div>
                            )}
                            {Number(order.depositAmount) > 0 && (
                              <div className="small text-success fw-semibold" style={{ fontSize: '11px' }}>
                                Đã cọc: {formatCurrency(order.depositAmount)}đ
                              </div>
                            )}
                            {Number(order.codAmount) > 0 && (
                              <div className="small text-danger fw-semibold" style={{ fontSize: '11px' }}>
                                COD: {formatCurrency(order.codAmount)}đ
                              </div>
                            )}
                          </td>

                          {/* Ngày gửi / Ngày bán */}
                          <td className="py-3">
                            <div className="fw-medium text-dark">{formatDate(order.saleDate)}</div>
                            <div className="small text-primary fw-semibold mt-1">
                              {order.salePrice ? formatCurrency(order.salePrice) + ' đ' : '—'}
                            </div>
                          </td>

                          {/* Gói bảo hành */}
                          <td className="py-3">
                            <span className="badge bg-light text-dark border px-2 py-1 fw-semibold">
                              {getCleanWarrantyType(order.warrantyPeriod)}
                            </span>
                          </td>

                          {/* Trạng thái / Ngày nhận */}
                          <td className="py-3 text-center">
                            {activeTab === 'PENDING' ? (
                              <div>
                                <span className="badge rounded-pill px-2.5 py-1 small fw-semibold bg-warning bg-opacity-10 text-warning border border-warning border-opacity-25">
                                  <Clock size={13} className="me-1 d-inline" />
                                  Chờ khách nhận
                                </span>
                                <div className="small text-muted mt-1" style={{ fontSize: '11px' }}>
                                  Chưa kích hoạt bảo hành
                                </div>
                              </div>
                            ) : (
                              <div>
                                <span className="badge rounded-pill px-2.5 py-1 small fw-semibold bg-success bg-opacity-10 text-success border border-success border-opacity-25">
                                  <CheckCircle2 size={13} className="me-1 d-inline" />
                                  Đã nhận: {formatDate(order.deliveryDate)}
                                </span>
                                {order.warrantyExpiry && (
                                  <div className="small text-muted mt-1" style={{ fontSize: '11px' }}>
                                    Hạn BH: <strong>{formatDate(order.warrantyExpiry)}</strong>
                                    {warrantyInfo.diffDays !== undefined && (
                                      <span className={`ms-1 fw-medium ${warrantyInfo.status === 'EXPIRED' ? 'text-danger' : 'text-success'}`}>
                                        ({warrantyInfo.status === 'EXPIRED' ? `Hết ${warrantyInfo.diffDays} ngày` : `Còn ${warrantyInfo.diffDays} ngày`})
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </td>

                          {/* Nút Thao tác */}
                          <td className="py-3 text-end pe-3" onClick={(e) => e.stopPropagation()}>
                            <div className="d-inline-flex align-items-center gap-1 justify-content-end flex-nowrap">
                              {activeTab === 'PENDING' && (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-success py-1 px-2 fw-medium d-inline-flex align-items-center gap-1 text-white shadow-sm rounded-pill text-nowrap"
                                    onClick={() => handleOpenConfirm(order)}
                                    title="Xác nhận khách đã nhận hàng & Kích hoạt bảo hành"
                                  >
                                    <Truck size={13} />
                                    <span>Đã nhận</span>
                                  </button>
                                  <button
                                    type="button"
                                    className={`btn btn-sm py-1 px-2 fw-medium d-inline-flex align-items-center gap-1 rounded-pill text-nowrap ${canReturnOrder ? 'btn-outline-danger' : 'btn-light text-muted border'}`}
                                    onClick={() => handleOpenReturn(order)}
                                    title={canReturnOrder ? 'Khách từ chối nhận hàng / Hủy giao / Hoàn hàng về kho' : 'Cần quyền: Đổi trả & Hoàn đơn hàng về kho (ORDER_RETURN)'}
                                  >
                                    {canReturnOrder ? <RotateCcw size={13} /> : <Lock size={12} />}
                                    <span>Hoàn hàng</span>
                                  </button>
                                </>
                              )}

                              <button
                                type="button"
                                className={`btn btn-sm py-1 px-2 fw-medium d-inline-flex align-items-center gap-1 rounded-pill text-nowrap ${canEditOrder ? 'btn-outline-primary' : 'btn-light text-muted border'}`}
                                onClick={() => {
                                  if (!requirePermission('ORDER_EDIT', showToast, 'Sửa hóa đơn & đơn hàng đã xuất')) return;
                                  setEditingOrder(order);
                                }}
                                title={canEditOrder ? 'Sửa thông tin đơn máy' : 'Cần quyền: Sửa hóa đơn & Đơn hàng đã xuất (ORDER_EDIT)'}
                              >
                                {canEditOrder ? <Edit3 size={13} /> : <Lock size={12} />}
                                <span>Sửa</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* 5. Phân Trang (Pagination Footer) */}
              <div className="card-footer bg-white border-top py-3 px-4">
                <PhanTrang
                  page={currentPage}
                  totalPages={totalPages}
                  totalItems={filteredOrders.length}
                  itemsPerPage={pageSize}
                  onPageChange={setCurrentPage}
                  onPageSizeChange={(newSize) => {
                    setPageSize(newSize);
                    setCurrentPage(1);
                  }}
                  pageSizeOptions={[10, 20, 50]}
                  itemName="đơn ship"
                  showPageNumbers={false}
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* 6. Modal Chi Tiết Đơn Hàng */}
      {selectedOrder && (
        <ModalChiTietDonHang
          order={selectedOrder}
          statusInfo={computeWarrantyInfo(selectedOrder)}
          onConfirmDelivery={handleOpenConfirm}
          onReturnOrder={handleOpenReturn}
          onClose={() => setSelectedOrder(null)}
        />
      )}

      {/* 7. Modal Chỉnh Sửa Đơn Máy */}
      {editingOrder && (
        <ModalSuaDonMay
          order={editingOrder}
          onClose={() => setEditingOrder(null)}
          onSuccess={() => {
            fetchOrders();
            setEditingOrder(null);
          }}
        />
      )}

      {/* 8. Modal Xác Nhận Giao Hàng & Kích Hoạt Bảo Hành */}
      {confirmingOrder && (
        <ModalXacNhanGiaoHang
          order={confirmingOrder}
          confirmDeliveryDate={confirmDeliveryDate}
          setConfirmDeliveryDate={setConfirmDeliveryDate}
          isConfirmingDelivery={isSubmittingDelivery}
          onSubmit={handleConfirmSubmit}
          onClose={() => setConfirmingOrder(null)}
        />
      )}

      {/* Modal Hoàn hàng / Hủy giao */}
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
          forfeitDeposit={forfeitDeposit}
          setForfeitDeposit={setForfeitDeposit}
          retainedDepositAmount={retainedDepositAmount}
          setRetainedDepositAmount={setRetainedDepositAmount}
          isSubmitting={isSubmittingReturn}
          title="Xác Nhận Hoàn Hàng / Giao Thất Bại"
          alertText="Thao tác này sẽ hủy giao đơn hàng, chuyển trạng thái chu kỳ sang CUSTOMER_RETURN và tự động đưa máy trở lại kho hoạt động."
          reasonLabel="Lý do hoàn hàng"
          reasonPlaceholder="VD: Khách đổi ý, bom hàng, không liên lạc được..."
          idPrefix="returnShip"
          onSubmit={handleReturnSubmit}
          onClose={() => setReturningOrder(null)}
        />
      )}

    </div>
  );
}
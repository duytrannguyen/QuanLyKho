import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  History, Search, Cpu, Printer, Eye, RotateCcw, CheckCircle2,
  Truck, XCircle, Plus, Calendar, User, Phone, ShieldCheck
} from 'lucide-react';
import { useToast } from '../../contexts/notification/NguCanhThongBao';
import { useAuth } from '../../contexts/NguCanhXacThuc';
import { apiLinhKien } from '../../api';
import { formatCurrency, formatDate } from '../../utils/dinh_dang';
import { inPhieuBanLinhKien } from '../BanLinhKien/utils/inPhieuBanLinhKien';
import PhanTrang from '../../components/common/PhanTrang';
import BangLoading from '../../components/common/BangLoading';
import BoLocNgayVaSapXep, { filterAndSortByDate } from '../../components/common/BoLocNgayVaSapXep';

function renderStatusBadge(order) {
  const st = (order.status || 'COMPLETED').toUpperCase();
  if (st === 'RETURNED') {
    return <span className="badge bg-danger-subtle text-danger border border-danger border-opacity-25">Đã hoàn trả</span>;
  }
  if (st === 'CANCELLED') {
    return <span className="badge bg-secondary-subtle text-secondary">Đã hủy</span>;
  }
  if (st === 'PENDING_SHIPPING' || (order.isShipping && !order.isDelivered)) {
    return <span className="badge bg-warning-subtle text-warning-emphasis border border-warning border-opacity-50">Chờ giao (Ship)</span>;
  }
  return <span className="badge bg-success-subtle text-success border border-success border-opacity-25">Hoàn tất</span>;
}

export default function TrangLichSuBanLinhKien() {
  const navigate = useNavigate();
  const { showToast, confirm } = useToast();
  const { hasPermission } = useAuth();
  const canSalePart = hasPermission('SALE_PART');
  const canReturnOrder = hasPermission('ORDER_RETURN');
  const canConfirmShip = hasPermission('SHIP_MANAGE') || canSalePart;

  const [orders, setOrders] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sortOrder, setSortOrder] = useState('DESC');
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  const [selectedOrder, setSelectedOrder] = useState(null);
  const [isActionLoading, setIsActionLoading] = useState(false);

  const fetchOrders = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await apiLinhKien.getOrders();
      setOrders(res.data?.data || res.data || []);
    } catch (err) {
      console.error('Lỗi lấy lịch sử bán linh kiện:', err);
      showToast(err.userMessage || err.message || 'Không thể tải lịch sử đơn bán linh kiện', 'danger');
    } finally {
      setIsLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  const kpis = useMemo(() => {
    const totalOrders = orders.length;
    const completed = orders.filter((o) => (o.status || '').toUpperCase() === 'COMPLETED');
    const pendingShip = orders.filter((o) => (o.status || '').toUpperCase() === 'PENDING_SHIPPING');
    const revenue = completed.reduce((sum, o) => sum + Number(o.finalAmount || 0), 0);
    return { totalOrders, completedCount: completed.length, pendingShipCount: pendingShip.length, revenue };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const matched = orders.filter((o) => {
      const matchStatus =
        statusFilter === 'ALL' || (o.status || 'COMPLETED').toUpperCase() === statusFilter;
      const itemsText = (o.items || [])
        .map((it) => `${it.partName || ''} ${it.sku || ''} ${it.serialNumber || ''}`)
        .join(' ')
        .toLowerCase();
      const matchQuery =
        !q ||
        (o.orderCode || '').toLowerCase().includes(q) ||
        (o.customerName || '').toLowerCase().includes(q) ||
        (o.customerPhone || '').toLowerCase().includes(q) ||
        (o.targetDevice || '').toLowerCase().includes(q) ||
        itemsText.includes(q);
      return matchStatus && matchQuery;
    });
    return filterAndSortByDate(matched, (o) => o.saleDate || o.createdAt, fromDate, toDate, sortOrder);
  }, [orders, searchTerm, statusFilter, fromDate, toDate, sortOrder]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, statusFilter, fromDate, toDate, sortOrder, itemsPerPage]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / itemsPerPage));
  const currentOrders = filteredOrders.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  const handleConfirmDelivery = async (order) => {
    const ok = await confirm(`Xác nhận khách đã nhận đơn linh kiện #${order.orderCode} và kích hoạt bảo hành từ hôm nay?`);
    if (!ok) return;
    setIsActionLoading(true);
    try {
      const res = await apiLinhKien.confirmDelivery(order.id, {});
      const updated = res.data?.data || res.data;
      showToast(`Đã xác nhận giao thành công đơn #${order.orderCode}`, 'success');
      if (selectedOrder?.id === order.id) setSelectedOrder(updated);
      fetchOrders();
    } catch (err) {
      showToast(err.userMessage || err.message || 'Lỗi xác nhận giao hàng', 'danger');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleReturnOrder = async (order) => {
    const ok = await confirm(
      `Xác nhận HOÀN TRẢ đơn linh kiện #${order.orderCode}? Toàn bộ linh kiện trong đơn sẽ được cộng lại tồn kho và hủy hiệu lực bảo hành.`
    );
    if (!ok) return;
    setIsActionLoading(true);
    try {
      const res = await apiLinhKien.returnOrder(order.id, {
        reason: 'Khách hoàn trả linh kiện về kho',
      });
      const updated = res.data?.data || res.data;
      showToast(`Đã hoàn trả đơn #${order.orderCode} và cộng lại tồn kho`, 'success');
      if (selectedOrder?.id === order.id) setSelectedOrder(updated);
      fetchOrders();
    } catch (err) {
      showToast(err.userMessage || err.message || 'Lỗi hoàn trả đơn linh kiện', 'danger');
    } finally {
      setIsActionLoading(false);
    }
  };

  return (
    <div className="container-fluid py-4 bg-light min-vh-100">
      {/* HEADER */}
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4">
        <div className="d-flex align-items-center">
          <div className="bg-primary bg-opacity-10 text-primary p-2 rounded-3 me-3 d-flex align-items-center justify-content-center">
            <History size={28} />
          </div>
          <div>
            <h2 className="m-0 fw-bold text-dark">Lịch Sử Bán Linh Kiện</h2>
            <div className="text-secondary small mt-1">
              Theo dõi đơn xuất bán linh kiện, in lại phiếu bảo hành và xử lý giao hàng / hoàn trả
            </div>
          </div>
        </div>

        <div className="d-flex gap-2">
          <button
            type="button"
            className="btn btn-outline-secondary bg-white fw-semibold d-flex align-items-center gap-2 shadow-sm"
            onClick={fetchOrders}
          >
            <RotateCcw size={16} /> Làm mới
          </button>
          {canSalePart && (
            <button
              type="button"
              className="btn btn-primary fw-semibold d-flex align-items-center gap-2 shadow-sm"
              onClick={() => navigate('/ban-linh-kien')}
            >
              <Plus size={18} /> Tạo đơn bán linh kiện
            </button>
          )}
        </div>
      </div>

      {/* KPI CARDS */}
      <div className="row g-3 mb-4">
        <div className="col-6 col-md-3">
          <div className="card border-0 shadow-sm h-100">
            <div className="card-body">
              <div className="text-muted small fw-semibold">Tổng đơn linh kiện</div>
              <div className="fs-4 fw-bold text-dark mt-1">{kpis.totalOrders}</div>
            </div>
          </div>
        </div>
        <div className="col-6 col-md-3">
          <div className="card border-0 shadow-sm h-100">
            <div className="card-body">
              <div className="text-muted small fw-semibold">Đơn hoàn tất</div>
              <div className="fs-4 fw-bold text-success mt-1">{kpis.completedCount}</div>
            </div>
          </div>
        </div>
        <div className="col-6 col-md-3">
          <div className="card border-0 shadow-sm h-100">
            <div className="card-body">
              <div className="text-muted small fw-semibold">Đang chờ giao (Ship)</div>
              <div className="fs-4 fw-bold text-warning mt-1">{kpis.pendingShipCount}</div>
            </div>
          </div>
        </div>
        <div className="col-6 col-md-3">
          <div className="card border-0 shadow-sm h-100">
            <div className="card-body">
              <div className="text-muted small fw-semibold">Doanh thu thực thu</div>
              <div className="fs-4 fw-bold text-primary mt-1">{formatCurrency(kpis.revenue)} đ</div>
            </div>
          </div>
        </div>
      </div>

      {/* BỘ LỌC & BẢNG */}
      <div className="card shadow-sm border-0">
        <div className="card-body p-3 p-md-4">
          <div className="row g-3 mb-3 align-items-center">
            <div className="col-12 col-md-7">
              <div className="input-group shadow-sm">
                <span className="input-group-text bg-white border-end-0 text-muted">
                  <Search size={18} />
                </span>
                <input
                  type="text"
                  className="form-control border-start-0 ps-0"
                  placeholder="Tìm mã đơn LK..., tên/SĐT khách, tên linh kiện, SKU, Serial tem..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>
            </div>
            <div className="col-12 col-md-5 d-flex justify-content-md-end flex-wrap gap-2">
              {[
                { key: 'ALL', label: 'Tất cả' },
                { key: 'COMPLETED', label: 'Hoàn tất' },
                { key: 'PENDING_SHIPPING', label: 'Chờ giao' },
                { key: 'RETURNED', label: 'Hoàn trả' },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  className={`btn btn-sm rounded-pill px-3 fw-medium ${
                    statusFilter === tab.key ? 'btn-primary shadow-sm' : 'btn-light border text-secondary'
                  }`}
                  onClick={() => setStatusFilter(tab.key)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="col-12 pt-2 border-top">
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

          {isLoading ? (
            <BangLoading rows={6} cols={6} />
          ) : currentOrders.length === 0 ? (
            <div className="text-center py-5 text-muted">
              <Cpu size={40} className="opacity-50 mb-2" />
              <div className="fw-semibold">Chưa có đơn bán linh kiện nào khớp điều kiện lọc.</div>
            </div>
          ) : (
            <div className="table-responsive border rounded-3">
              <table className="table table-hover align-middle mb-0">
                <thead className="table-light small text-secondary text-uppercase">
                  <tr>
                    <th className="ps-3 py-3">Mã đơn &amp; Ngày</th>
                    <th className="py-3">Khách hàng</th>
                    <th className="py-3">Linh kiện đã bán</th>
                    <th className="py-3 text-end">Thực thu</th>
                    <th className="py-3 text-center">Trạng thái</th>
                    <th className="py-3 text-end pe-3">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {currentOrders.map((order) => {
                    const isPendingShip =
                      (order.status || '').toUpperCase() === 'PENDING_SHIPPING' ||
                      (order.isShipping && !order.isDelivered);
                    const isReturned = (order.status || '').toUpperCase() === 'RETURNED';

                    return (
                      <tr key={order.id}>
                        <td className="ps-3">
                          <div className="fw-bold text-primary">#{order.orderCode}</div>
                          <div className="small text-muted">{formatDate(order.saleDate)}</div>
                        </td>
                        <td>
                          <div className="fw-semibold text-dark">{order.customerName}</div>
                          <div className="small text-muted">{order.customerPhone}</div>
                          {order.targetDevice && (
                            <div className="small text-info-emphasis">Máy: {order.targetDevice}</div>
                          )}
                        </td>
                        <td>
                          {(order.items || []).slice(0, 2).map((it, idx) => (
                            <div key={idx} className="small">
                              <span className="fw-medium text-dark">{it.partName}</span>{' '}
                              <span className="text-muted">x{it.quantity}</span>
                              {it.warrantyPeriod && (
                                <span className="badge bg-light text-secondary border ms-1" style={{ fontSize: '10.5px' }}>
                                  {it.warrantyPeriod}
                                </span>
                              )}
                            </div>
                          ))}
                          {(order.items || []).length > 2 && (
                            <div className="small text-primary">+{order.items.length - 2} linh kiện khác...</div>
                          )}
                        </td>
                        <td className="text-end">
                          <div className="fw-bold text-danger">
                            {formatCurrency(order.finalAmount ?? order.totalAmount ?? 0)} đ
                          </div>
                          {Number(order.discount) > 0 && (
                            <div className="small text-success">Giảm {formatCurrency(order.discount)}đ</div>
                          )}
                        </td>
                        <td className="text-center">{renderStatusBadge(order)}</td>
                        <td className="text-end pe-3">
                          <div className="d-inline-flex gap-1">
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-primary"
                              title="Xem chi tiết"
                              onClick={() => setSelectedOrder(order)}
                            >
                              <Eye size={15} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-secondary"
                              title="In phiếu bán & bảo hành"
                              onClick={() => inPhieuBanLinhKien(order)}
                            >
                              <Printer size={15} />
                            </button>
                            {isPendingShip && canConfirmShip && (
                              <button
                                type="button"
                                className="btn btn-sm btn-success"
                                title="Xác nhận khách đã nhận hàng"
                                disabled={isActionLoading}
                                onClick={() => handleConfirmDelivery(order)}
                              >
                                <CheckCircle2 size={15} />
                              </button>
                            )}
                            {!isReturned && canReturnOrder && (
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-danger"
                                title="Hoàn trả đơn về kho"
                                disabled={isActionLoading}
                                onClick={() => handleReturnOrder(order)}
                              >
                                <XCircle size={15} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {filteredOrders.length > 0 && (
            <div className="mt-3">
              <PhanTrang
                currentPage={currentPage}
                totalPages={totalPages}
                onPageChange={setCurrentPage}
                itemsPerPage={itemsPerPage}
                onItemsPerPageChange={setItemsPerPage}
                totalItems={filteredOrders.length}
              />
            </div>
          )}
        </div>
      </div>

      {/* MODAL CHI TIẾT ĐƠN LINH KIỆN */}
      {selectedOrder && (
        <div
          className="modal show d-block"
          tabIndex="-1"
          style={{ backgroundColor: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(2px)', zIndex: 1060 }}
        >
          <div className="modal-dialog modal-dialog-centered modal-lg">
            <div className="modal-content border-0 shadow-lg">
              <div className="modal-header bg-primary text-white py-3">
                <h5 className="modal-title fw-bold d-flex align-items-center gap-2">
                  <Cpu size={20} /> Chi Tiết Đơn Linh Kiện #{selectedOrder.orderCode}
                </h5>
                <button type="button" className="btn-close btn-close-white" onClick={() => setSelectedOrder(null)} />
              </div>

              <div className="modal-body p-4">
                <div className="row g-3 p-3 bg-light rounded-3 border mb-4 small">
                  <div className="col-sm-6">
                    <div className="text-muted"><User size={13} className="me-1" />Khách hàng</div>
                    <div className="fw-bold fs-6">{selectedOrder.customerName}</div>
                  </div>
                  <div className="col-sm-6">
                    <div className="text-muted"><Phone size={13} className="me-1" />Số điện thoại</div>
                    <div className="fw-bold fs-6">{selectedOrder.customerPhone}</div>
                  </div>
                  <div className="col-sm-6">
                    <div className="text-muted"><Calendar size={13} className="me-1" />Ngày bán</div>
                    <div className="fw-medium">{formatDate(selectedOrder.saleDate)}</div>
                  </div>
                  <div className="col-sm-6">
                    <div className="text-muted">Trạng thái</div>
                    <div className="mt-1">{renderStatusBadge(selectedOrder)}</div>
                  </div>
                  {selectedOrder.targetDevice && (
                    <div className="col-sm-6">
                      <div className="text-muted">Máy lắp đặt</div>
                      <div className="fw-medium">{selectedOrder.targetDevice}</div>
                    </div>
                  )}
                  {selectedOrder.salesperson && (
                    <div className="col-sm-6">
                      <div className="text-muted">Nhân viên bán</div>
                      <div className="fw-medium">{selectedOrder.salesperson}</div>
                    </div>
                  )}
                  {selectedOrder.isShipping && (
                    <div className="col-12 border-top pt-2 mt-2">
                      <div className="fw-semibold text-warning-emphasis d-flex align-items-center gap-1 mb-1">
                        <Truck size={14} /> Thông tin giao hàng (Ship COD)
                      </div>
                      <div>
                        {selectedOrder.shippingCarrier ? `ĐVVC: ${selectedOrder.shippingCarrier} • ` : ''}
                        {selectedOrder.trackingCode ? `Mã vận đơn: ${selectedOrder.trackingCode} • ` : ''}
                        Cọc: <strong>{formatCurrency(selectedOrder.depositAmount || 0)}đ</strong> • COD:{' '}
                        <strong className="text-danger">{formatCurrency(selectedOrder.codAmount || 0)}đ</strong>
                      </div>
                      {selectedOrder.shippingAddress && <div className="text-muted">Địa chỉ: {selectedOrder.shippingAddress}</div>}
                    </div>
                  )}
                  {selectedOrder.saleNote && (
                    <div className="col-12 border-top pt-2">
                      <div className="text-muted">Ghi chú</div>
                      <div style={{ whiteSpace: 'pre-line' }}>{selectedOrder.saleNote}</div>
                    </div>
                  )}
                </div>

                <h6 className="fw-bold mb-2 d-flex align-items-center gap-2">
                  <ShieldCheck size={18} className="text-primary" /> Danh sách linh kiện &amp; Bảo hành
                </h6>
                <div className="table-responsive border rounded-3 mb-3">
                  <table className="table table-sm table-hover align-middle mb-0">
                    <thead className="table-light small">
                      <tr>
                        <th className="ps-3 py-2">Linh kiện</th>
                        <th className="text-center py-2">SL</th>
                        <th className="text-end py-2">Đơn giá</th>
                        <th className="text-center py-2">Bảo hành</th>
                        <th className="text-center py-2">Hạn BH</th>
                        <th className="text-end pe-3 py-2">Thành tiền</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(selectedOrder.items || []).map((it, idx) => (
                        <tr key={idx}>
                          <td className="ps-3 py-2">
                            <div className="d-flex align-items-center gap-2 flex-wrap">
                              <span className="fw-semibold text-dark">{it.partName}</span>
                              {(it.partId == null || it.sku === 'NGOAI-KHO') && (
                                <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle" style={{ fontSize: '10.5px' }}>
                                  Ngoài kho
                                </span>
                              )}
                            </div>
                            <div className="small text-muted">
                              {it.sku !== 'NGOAI-KHO' ? it.sku : 'Linh kiện ngoài kho'}
                              {it.serialNumber ? ` • Tem/SN: ${it.serialNumber}` : ''}
                              {it.note ? ` • ${it.note}` : ''}
                            </div>
                          </td>
                          <td className="text-center fw-semibold">{it.quantity}</td>
                          <td className="text-end">{formatCurrency(it.unitPrice || 0)} đ</td>
                          <td className="text-center">{it.warrantyPeriod || 'Không BH'}</td>
                          <td className="text-center text-primary fw-semibold">
                            {it.warrantyExpiry ? formatDate(it.warrantyExpiry) : '---'}
                          </td>
                          <td className="text-end pe-3 fw-bold">
                            {formatCurrency((Number(it.unitPrice) || 0) * (Number(it.quantity) || 1))} đ
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="d-flex justify-content-end">
                  <div style={{ minWidth: '250px' }}>
                    <div className="d-flex justify-content-between small text-muted">
                      <span>Tổng tiền hàng:</span>
                      <span>{formatCurrency(selectedOrder.totalAmount || 0)} đ</span>
                    </div>
                    {Number(selectedOrder.discount) > 0 && (
                      <div className="d-flex justify-content-between small text-success">
                        <span>Giảm giá:</span>
                        <span>- {formatCurrency(selectedOrder.discount)} đ</span>
                      </div>
                    )}
                    <div className="d-flex justify-content-between fw-bold fs-5 text-danger border-top pt-2 mt-1">
                      <span>Thực thu:</span>
                      <span>{formatCurrency(selectedOrder.finalAmount ?? selectedOrder.totalAmount ?? 0)} đ</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="modal-footer bg-light">
                <button
                  type="button"
                  className="btn btn-outline-primary d-flex align-items-center gap-2"
                  onClick={() => inPhieuBanLinhKien(selectedOrder)}
                >
                  <Printer size={16} /> In phiếu
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => setSelectedOrder(null)}>
                  Đóng
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
